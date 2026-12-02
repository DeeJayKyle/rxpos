// Adapter: the official SQLite build for WebAssembly (@sqlite.org/sqlite-wasm), used by the app on every platform:
// the browser, the Windows app (Electron's Chromium) and the Android app (WebView). In the app it runs in a Web Worker
// on the Origin Private File System ("opfs-sahpool", durable, private to the app, no special headers needed), so the
// screen never waits on the database. ADR-0002 records why this replaced the native drivers named in ADR-0001.
import type { Sql, SqlValue } from './sql.ts';
// imported with the module, not on first use: a worker then carries SQLite in its own script and fetches nothing
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

/** The part of sqlite-wasm's oo1.DB this adapter uses */
export interface Oo1Db {
  exec(sql: string | { sql: string; bind?: SqlValue[] }): unknown;
  changes(): number | bigint;
  selectObject(sql: string, bind?: SqlValue[]): Record<string, unknown> | undefined;
  selectObjects(sql: string, bind?: SqlValue[]): Record<string, unknown>[];
  close(): void;
}

export function wrapOo1(db: Oo1Db): Sql {
  db.exec('PRAGMA foreign_keys = ON;');
  return {
    exec: (sql) => { db.exec(sql); },
    run: (sql, ...p) => { db.exec(p.length ? { sql, bind: p } : { sql }); return { changes: Number(db.changes()) }; },
    get: <T>(sql: string, ...p: SqlValue[]) => { const r = p.length ? db.selectObject(sql, p) : db.selectObject(sql); return (r ? { ...r } : undefined) as T | undefined; },
    all: <T>(sql: string, ...p: SqlValue[]) => (p.length ? db.selectObjects(sql, p) : db.selectObjects(sql)).map((r) => ({ ...r })) as T[],
    close: () => db.close(),
  };
}

type Sqlite3 = {
  oo1: { DB: new (name: string) => Oo1Db };
  installOpfsSAHPoolVfs?: (o: { name?: string }) => Promise<{ OpfsSAHPoolDb: new (name: string) => Oo1Db; unlink(name: string): boolean }>;
};

/**
 * Open the pharmacy database. In a worker with OPFS: a durable file. Otherwise (tests, a browser without OPFS): in
 * memory, and `durable` says so, so the app can tell the person that nothing will be kept.
 */
/** `drop` closes the database and deletes its file (the demo and training pharmacies only). */
type Pool = { OpfsSAHPoolDb: new (name: string) => Oo1Db; unlink(name: string): boolean };
// one SQLite runtime and one storage pool per worker: the pool holds the OPFS files open, so a second install would
// fight the first for them
let runtime: Promise<{ sqlite3: Sqlite3; pool: Pool | null }> | undefined;
function load(wasmBinary?: ArrayBuffer) {
  runtime ??= (async () => {
    // the WebAssembly can be handed in already fetched (the engine's page fetches it), else SQLite fetches it itself
    const sqlite3 = await (sqlite3InitModule as unknown as (o?: { wasmBinary?: ArrayBuffer }) => Promise<Sqlite3>)(wasmBinary ? { wasmBinary } : undefined);
    const inWorker = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined';
    let pool: Pool | null = null;
    if (inWorker && sqlite3.installOpfsSAHPoolVfs && 'storage' in navigator) {
      // a window closed a moment ago may still hold the pool's files: try again for a few seconds before giving up
      for (let i = 0; i < 8 && !pool; i++) {
        try { pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'rxpos' }); } catch { await new Promise((r) => setTimeout(r, 250 * (i + 1))); }
      }
      // still none: no OPFS here, memory only (the caller is told: `durable` false)
    }
    return { sqlite3, pool };
  })();
  return runtime;
}

/** `drop` closes the database and deletes its file (the demo and training pharmacies only). */
export async function openWasmSqlite(name = '/rxpos.sqlite3', wasmBinary?: ArrayBuffer): Promise<{ db: Sql; durable: boolean; drop: () => void }> {
  const { sqlite3, pool } = await load(wasmBinary);
  if (pool) {
    const db = wrapOo1(new pool.OpfsSAHPoolDb(name));
    return { db, durable: true, drop: () => { db.close(); pool.unlink(name); } };
  }
  const db = wrapOo1(new sqlite3.oo1.DB(':memory:'));
  return { db, durable: false, drop: () => db.close() };
}
