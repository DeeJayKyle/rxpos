// The data worker (brief §4: the screen never waits on storage). It owns the device database (SQLite in WebAssembly,
// durable on OPFS), runs every query and command next to it, and tells the screens when data changed. One worker,
// one connection: commands run one after another, each in its own transaction.
/// <reference lib="webworker" />
import { openWasmSqlite } from '../data/wasm-sqlite.ts';
import { migrate } from '../data/schema.ts';
import { browserGuard, deviceKey } from '../data/devicekey.ts';
import { makeCodec, useCodec } from '../data/seal.ts';
import type { Sql } from '../data/sql.ts';
import { api, COMMANDS, type Env, type Method } from './api.ts';
import { DEMO_NOW, DEMO_TODAY, DEMO_STAFF, isDemo, seedDemo } from './demo.ts';
import type { Request, Reply } from './protocol.ts';

let db: Sql | undefined;
let durable = false;
let env: Env | undefined;
let drop: (() => void) | undefined;

let training = false;

async function boot(mode: 'demo' | 'training'): Promise<{ durable: boolean; demo: boolean; training: boolean }> {
  if (db) return { durable, demo: true, training };
  // the demo and training pharmacies each have their own file: they can never touch a real pharmacy's database
  const file = mode === 'training' ? '/rxpos-training.sqlite3' : '/rxpos-demo.sqlite3';
  let opened = await openWasmSqlite(file);
  // training always starts from a fresh practice pharmacy, and nothing done in it is kept
  if (mode === 'training') { opened.drop(); opened = await openWasmSqlite(file); }
  db = opened.db; durable = opened.durable; drop = opened.drop; training = mode === 'training';
  migrate(db);
  // every record is sealed with this device's key before anything is read or written
  useCodec(db, makeCodec(await deviceKey(db, await browserGuard())));
  if (!isDemo(db)) seedDemo(db);
  // the demo runs on its own fixed day; time moves on a second per action so the order of events is kept
  let tick = 0;
  const now = () => new Date(Date.parse(DEMO_NOW) + (tick++) * 1000).toISOString();
  env = { db, now, today: () => DEMO_TODAY, uid: () => crypto.randomUUID() };
  return { durable, demo: true, training };
}

/** Switch between the pharmacy and the practice database, keeping who is signed in */
async function setTraining(on: boolean) {
  const session = env?.session;
  if (training === on && env) return api.session(env);
  if (training) drop?.(); else db?.close();
  db = undefined; env = undefined; drop = undefined;
  await boot(on ? 'training' : 'demo');
  if (session && env) (env as Env).session = { ...session, training: on };
  return api.session(env!);
}

function signIn(userId: string, branchId = 'main') {
  if (!env) throw new Error('The database is not open yet.');
  if (!DEMO_STAFF.some((s) => s.id === userId)) throw new Error('Unknown staff member.');
  env.session = { userId, branchId, till: 1, demo: true, training };
  return api.session(env);
}

function reset() {
  // the demo file is deleted; the next boot makes a fresh demo pharmacy
  drop?.();
  db = undefined; env = undefined; drop = undefined;
}

self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, method, args } = e.data;
  const reply = (r: Reply) => (self as unknown as Worker).postMessage(r);
  try {
    let result: unknown;
    if (method === 'boot') result = await boot((args[0] as 'demo' | 'training') ?? 'demo');
    else if (method === 'signIn') result = signIn(String(args[0]), args[1] as string | undefined);
    else if (method === 'signOut') { if (env) delete env.session; result = true; }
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
    if ((COMMANDS as readonly string[]).includes(method) || ['signIn', 'switchBranch', 'resetDemo', 'setTraining'].includes(method)) reply({ id: 0, changed: true });
  } catch (err) {
    const x = err instanceof Error ? err : new Error(String(err));
    reply({ id, ok: false, error: { name: x.name, message: x.message } });
  }
};
