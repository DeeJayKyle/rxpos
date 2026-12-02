// The data worker (brief §4: the screen never waits on storage). It owns the device database (SQLite in WebAssembly,
// durable on OPFS), runs every query and command next to it, and tells the screens when data changed. One worker,
// one connection: commands run one after another, each in its own transaction.
/// <reference lib="webworker" />
import { openWasmSqlite } from '../data/wasm-sqlite.ts';
import { migrate } from '../data/schema.ts';
import { browserGuard, deviceKey, type KeyGuard } from '../data/devicekey.ts';
import { makeCodec, useCodec } from '../data/seal.ts';
import type { Sql } from '../data/sql.ts';
import { api, COMMANDS, type Env, type Method } from './api.ts';
import { DEMO_NOW, DEMO_TODAY, DEMO_STAFF, isDemo, seedDemo } from './demo.ts';
import type { GuardAnswer, Request, Reply } from './protocol.ts';
import { connect, linkOf, signInPerson, syncWith } from './cloud.ts';
import { fetchTransport } from '../sync/client.ts';
import { localDate } from '../rules/dates.js';

// the platform's key guard: Windows protects the key through the screen's side (DPAPI); elsewhere a browser key
let platform = '';
let gseq = 0;
const asks = new Map<number, { ok: (v: string) => void; fail: (e: Error) => void }>();
const ask = (guard: 'protect' | 'unprotect', value: string) => new Promise<string>((ok, fail) => {
  const gid = ++gseq;
  asks.set(gid, { ok, fail });
  (self as unknown as Worker).postMessage({ guard, gid, value } satisfies Reply);
});
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const shellGuard: KeyGuard = {
  name: 'windows-dpapi',
  wrap: (raw) => ask('protect', b64(raw)),
  unwrap: async (w) => Uint8Array.from(atob(await ask('unprotect', w)), (c) => c.charCodeAt(0)),
};
const guard = async () => (platform === 'windows' ? shellGuard : browserGuard());

let db: Sql | undefined;
let durable = false;
let env: Env | undefined;
let drop: (() => void) | undefined;

let training = false;
/** where this device works when not training: the fictional demo, or a pharmacy connected to a (test) cloud */
export type Place = 'demo' | 'pharmacy';
let place: Place = 'demo';

async function boot(mode: Place | 'training'): Promise<{ durable: boolean; demo: boolean; training: boolean; place: Place; linked: boolean }> {
  if (!db) {
    // the demo, training and pharmacy databases each have their own file: the demo and practice data can never mix
    // with a pharmacy's, and only the pharmacy's file ever talks to a cloud
    const file = mode === 'training' ? '/rxpos-training.sqlite3' : mode === 'pharmacy' ? '/rxpos-pharmacy.sqlite3' : '/rxpos-demo.sqlite3';
    let opened = await openWasmSqlite(file);
    // training always starts from a fresh practice pharmacy, and nothing done in it is kept
    if (mode === 'training') { opened.drop(); opened = await openWasmSqlite(file); }
    db = opened.db; durable = opened.durable; drop = opened.drop; training = mode === 'training';
    if (mode !== 'training') place = mode;
    migrate(db);
    // every record is sealed with this device's key before anything is read or written
    useCodec(db, makeCodec(await deviceKey(db, await guard())));
    if (mode === 'pharmacy') {
      // a real pharmacy runs on the real clock and the device's own day, as the live app does
      env = { db, now: () => new Date().toISOString(), today: () => localDate(), uid: () => crypto.randomUUID() };
    } else {
      if (!isDemo(db)) seedDemo(db);
      // the demo runs on its own fixed day; time moves on a second per action so the order of events is kept
      let tick = 0;
      const now = () => new Date(Date.parse(DEMO_NOW) + (tick++) * 1000).toISOString();
      env = { db, now, today: () => DEMO_TODAY, uid: () => crypto.randomUUID() };
    }
  }
  return { durable, demo: place === 'demo' || training, training, place, linked: !!(place === 'pharmacy' && !training && linkOf(db)) };
}

/** Close this database and open the other place's (the demo or the pharmacy); nobody stays signed in */
async function usePlace(p: Place) {
  stopSync();
  if (training) drop?.(); else db?.close();
  db = undefined; env = undefined; drop = undefined;
  return boot(p);
}

/** Switch between the pharmacy and the practice database, keeping who is signed in */
async function setTraining(on: boolean) {
  const session = env?.session;
  if (training === on && env) return api.session(env);
  stopSync();
  if (training) drop?.(); else db?.close();
  db = undefined; env = undefined; drop = undefined;
  await boot(on ? 'training' : place);
  if (session && env) (env as Env).session = { ...session, training: on };
  if (!on && session) startSync();
  return api.session(env!);
}

function signIn(userId: string, branchId = 'main') {
  if (!env) throw new Error('The database is not open yet.');
  if (place !== 'demo' || training) throw new Error('Sign in with your email and password.');
  if (!DEMO_STAFF.some((s) => s.id === userId)) throw new Error('Unknown staff member.');
  env.session = { userId, branchId, till: 1, demo: true, training };
  return api.session(env);
}

// ------------------------------------------------------------ the pharmacy's cloud (pharmacy place only)
const net = () => { const l = env && linkOf(env.db); if (!l) throw new Error('This device is not connected to a pharmacy yet.'); return fetchTransport(l.url); };
const pharmacyOnly = () => { if (!env || place !== 'pharmacy' || training) throw new Error('Open the pharmacy first.'); return env; };

function startSession(e: Env, userId: string) {
  const l = linkOf(e.db)!;
  const user = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM records WHERE t = 'users' AND id = ?", userId)?.n;
  if (!user) throw new Error('Your account has not reached this device yet. Connect to the internet and try again.');
  e.session = { userId, branchId: 'main', till: l.till, demo: false };
  startSync();
  return api.session(e);
}

async function connectDevice(url: string, tenant: string, email: string, password: string) {
  const e = pharmacyOnly();
  const r = await connect(e.db, fetchTransport(url.trim().replace(/\/+$/, '')), { url, tenant, email, password, deviceId: 'dev-' + crypto.randomUUID(), now: e.now });
  return startSession(e, r.userId);
}

async function signInWithPassword(email: string, password: string) {
  const e = pharmacyOnly();
  const r = await signInPerson(e.db, net(), email, password, Date.now());
  return startSession(e, r.userId);
}

// Sync runs on its own: soon after each change, and every 30 seconds while someone is signed in. One at a time.
let timer: ReturnType<typeof setInterval> | undefined;
let soon: ReturnType<typeof setTimeout> | undefined;
let running: Promise<unknown> | undefined;
const changed = () => (self as unknown as Worker).postMessage({ id: 0, changed: true } satisfies Reply);
function stopSync() { clearInterval(timer); clearTimeout(soon); timer = undefined; soon = undefined; }
function startSync() { stopSync(); if (place === 'pharmacy' && !training) { timer = setInterval(() => void runSync(), 30_000); syncSoon(); } }
function syncSoon() { if (!timer) return; clearTimeout(soon); soon = setTimeout(() => void runSync(), 1_500); }
async function runSync() {
  if (running || !env?.session || place !== 'pharmacy' || training) return running;
  const e = env;
  running = syncWith(e.db, net(), e.now).catch(() => undefined).finally(() => { running = undefined; if (env === e) changed(); });
  return running;
}

function reset() {
  // the demo file is deleted; the next boot makes a fresh demo pharmacy. Only ever the demo's file.
  if (place !== 'demo' && !training) throw new Error('Only the demo pharmacy can be reset.');
  drop?.();
  db = undefined; env = undefined; drop = undefined;
}

self.onmessage = async (e: MessageEvent<Request | GuardAnswer>) => {
  if ('gid' in e.data) {
    const a = asks.get(e.data.gid);
    asks.delete(e.data.gid);
    if (a) { if (e.data.ok) a.ok(e.data.value); else a.fail(new Error(e.data.value)); }
    return;
  }
  const { id, method, args } = e.data;
  const reply = (r: Reply) => (self as unknown as Worker).postMessage(r);
  try {
    let result: unknown;
    if (method === 'boot') { platform = String(args[1] ?? ''); result = await boot((args[0] as Place) ?? 'demo'); }
    else if (method === 'usePlace') result = await usePlace(args[0] === 'pharmacy' ? 'pharmacy' : 'demo');
    else if (method === 'connect') result = await connectDevice(String(args[0]), String(args[1] ?? ''), String(args[2]), String(args[3]));
    else if (method === 'signInPassword') result = await signInWithPassword(String(args[0]), String(args[1]));
    else if (method === 'syncNow') { pharmacyOnly(); await runSync(); result = true; }
    else if (method === 'signIn') result = signIn(String(args[0]), args[1] as string | undefined);
    else if (method === 'signOut') { if (env) delete env.session; stopSync(); result = true; }
    else if (method === 'switchBranch') { if (env?.session) env.session.branchId = String(args[0]); result = env ? api.session(env) : null; }
    else if (method === 'resetDemo') { reset(); result = true; }
    else if (method === 'setTraining') result = await setTraining(!!args[0]);
    else {
      if (!env) throw new Error('The database is not open yet.');
      const fn = api[method as Method] as (env: Env, ...a: unknown[]) => unknown;
      if (typeof fn !== 'function') throw new Error(`Unknown request: ${method}`);
      result = await fn(env, ...args);
    }
    reply({ id, ok: true, result });
    if ((COMMANDS as readonly string[]).includes(method)) syncSoon();
    if ((COMMANDS as readonly string[]).includes(method) || ['signIn', 'switchBranch', 'resetDemo', 'setTraining', 'connect', 'signInPassword'].includes(method)) reply({ id: 0, changed: true });
  } catch (err) {
    const x = err instanceof Error ? err : new Error(String(err));
    const needs = (x as { needs?: unknown }).needs;
    reply({ id, ok: false, error: { name: x.name, message: x.message, ...(typeof needs === 'string' ? { needs } : {}) } });
  }
};
