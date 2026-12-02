// The engine's data worker: SQLite in WebAssembly (durable on OPFS), sealed with the device key, serving the live
// storage contract (engine/core.ts) to the live app's store. One connection, one request at a time.
/// <reference lib="webworker" />
import { openWasmSqlite } from '../src/data/wasm-sqlite.ts';
import { browserGuard, deviceKey } from '../src/data/devicekey.ts';
import { makeCodec, useCodec } from '../src/data/seal.ts';
import { engine, migrateEngine, type Engine } from './core.ts';

let ready: Promise<Engine> | undefined;
const open = () => (ready ??= (async () => {
  const { db } = await openWasmSqlite('/rxpos-app.sqlite3');
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)'); // the device key's home (devicekey.ts)
  migrateEngine(db);
  // a sealed database whose key is missing is refused, never started over (devicekey.ts)
  useCodec(db, makeCodec(await deviceKey(db, await browserGuard(), 'SELECT v AS data FROM live_records LIMIT 1')));
  return engine(db);
})());

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<{ id: number; method: keyof Engine; args: unknown[] }>) => {
  const { id, method, args } = e.data;
  queue = queue.then(async () => {
    try {
      const eng = await open();
      const fn = eng[method] as (...a: unknown[]) => unknown;
      if (typeof fn !== 'function') throw new Error('Unknown storage call: ' + String(method));
      (self as unknown as Worker).postMessage({ id, ok: true, result: fn(...args) });
    } catch (err) {
      const x = err as Error;
      (self as unknown as Worker).postMessage({ id, ok: false, error: { name: x?.name, message: x?.message ?? String(err) } });
    }
  });
};
