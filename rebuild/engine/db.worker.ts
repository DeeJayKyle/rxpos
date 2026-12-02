// The engine's data worker: SQLite in WebAssembly (durable on OPFS), sealed with the device key, serving the live
// storage contract (engine/core.ts) to the live app's store. One connection, one request at a time.
/// <reference lib="webworker" />
import { openWasmSqlite } from '../src/data/wasm-sqlite.ts';
import { browserGuard, deviceKey, type KeyGuard } from '../src/data/devicekey.ts';
import { makeCodec, useCodec } from '../src/data/seal.ts';
import { engine, migrateEngine, type Engine } from './core.ts';
import { dailyCopy } from './dailycopy.ts';

// The key's guard, as in the live app (src/vault.js): on Windows the key is kept with Windows' protection (DPAPI, the
// live shell's rxposShell.protect, reached through the page: a worker cannot see it); where that is not available
// (protect answers null) or elsewhere, the browser's own non-extractable key store.
let shell = false;
let wasm: ArrayBuffer | undefined; // SQLite's WebAssembly, fetched by the page (engine/storage.js)
let started: () => void = () => {};
const init = new Promise<void>((ok) => { started = ok; }); // the page's first message: opening waits for it
let gseq = 0;
const asks = new Map<number, { ok: (v: string | null) => void; fail: (e: Error) => void }>();
const ask = (guard: 'protect' | 'unprotect', value: string) => new Promise<string | null>((ok, fail) => {
  const gid = ++gseq;
  asks.set(gid, { ok, fail });
  (self as unknown as Worker).postMessage({ guard, gid, value });
});
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function guard(): Promise<KeyGuard> {
  const browser = await browserGuard();
  if (!shell) return browser;
  return {
    name: 'windows-dpapi',
    async wrap(raw) { const w = await ask('protect', b64(raw)); return w ? 'dpapi:' + w : 'browser:' + (await browser.wrap(raw)); },
    async unwrap(w) {
      if (w.startsWith('dpapi:')) return unb64((await ask('unprotect', w.slice(6))) ?? '');
      return browser.unwrap(w.startsWith('browser:') ? w.slice(8) : w);
    },
  };
}

let ready: Promise<Engine> | undefined;
const open = () => (ready ??= (async () => {
  await init;
  const { db, durable } = await openWasmSqlite('/rxpos-app.sqlite3', wasm);
  // never keep the pharmacy where it would be lost at the next start: the live store then opens without saving or
  // syncing and says the device's storage could not be read (store.jsx), as for any storage failure
  if (!durable) throw new Error('This device\'s storage could not be opened (is RxPOS open in another window?). Nothing was changed.');
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)'); // the device key's home (devicekey.ts)
  migrateEngine(db);
  // a sealed database whose key is missing is refused, never started over (devicekey.ts)
  useCodec(db, makeCodec(await deviceKey(db, await guard(), 'SELECT v AS data FROM live_records LIMIT 1')));
  return engine(db);
})());

let queue: Promise<unknown> = Promise.resolve();
type In = { id: number; method: keyof Engine | 'dailyCopy'; args: unknown[] } | { init: { shell: boolean; wasm?: ArrayBuffer } } | { gid: number; ok: boolean; value: string | null };
self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data;
  // start opening at once (SQLite's WebAssembly, the pool, the key), while the page is still starting the app
  if ('init' in m) { shell = m.init.shell; wasm = m.init.wasm; started(); open().catch(() => { /* reported to the first call */ }); return; }
  if ('gid' in m) { const a = asks.get(m.gid); asks.delete(m.gid); if (a) { if (m.ok) a.ok(m.value); else a.fail(new Error(String(m.value))); } return; }
  const { id, method, args } = m;
  queue = queue.then(async () => {
    try {
      const eng = await open();
      if (method === 'dailyCopy') { // the daily undo copy (engine/dailycopy.ts), in turn with the commits
        const [key, vaultKey] = args as [string, CryptoKey];
        (self as unknown as Worker).postMessage({ id, ok: true, result: await dailyCopy(eng, key, vaultKey) });
        return;
      }
      const fn = eng[method] as (...a: unknown[]) => unknown;
      if (typeof fn !== 'function') throw new Error('Unknown storage call: ' + String(method));
      (self as unknown as Worker).postMessage({ id, ok: true, result: fn(...args) });
    } catch (err) {
      const x = err as Error;
      (self as unknown as Worker).postMessage({ id, ok: false, error: { name: x?.name, message: x?.message ?? String(err) } });
    }
  });
};
