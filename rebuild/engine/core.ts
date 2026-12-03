// The live app's storage contract (src/storage.ts: load, commit, outbox, count, recordCount, ack, reject, rejected,
// clearRejected), kept in SQLite instead of IndexedDB. The live screens, store and sync run unchanged on top of it
// (owner's decision, 2 Dec 2026: the rebuild is the live app exactly, with the new engine underneath).
//
// One SQLite transaction per commit: records, deletions, settings, tombstones, device kv and the outbox entries that
// send the change, all or nothing (the guarantee src/storage.ts gives with one IndexedDB transaction). Every value is
// sealed with the device key (src/data/seal.ts) before it is written.

import { transaction, type Sql } from '../src/data/sql.ts';
import { openText, sealText } from '../src/data/seal.ts';

export const STORAGE_VERSION = 2; // src/storage.ts
const KV_SETTINGS = 's2:settings';
const KV_TOMB = 's2:_tomb';
const KV_REJECTED = 'sync-rejected';
const KV_VERSION = 'storage-version';

type Rec = { id: string | number } & Record<string, unknown>;
export interface OutboxEntry { op: string; txn: string; t: string; id: string; deleted?: boolean; at: string; key?: number; [k: string]: unknown }
export interface Commit {
  puts?: { t: string; rec: Rec }[];
  dels?: { t: string; id: string }[];
  ops?: OutboxEntry[];
  settings?: Record<string, unknown>;
  tomb?: unknown[];
  reset?: boolean;
  clearOutbox?: boolean;
  version?: number;
  kv?: Record<string, unknown>;
}

export function migrateEngine(db: Sql): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS live_records (t TEXT NOT NULL, id TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (t, id)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS live_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS live_outbox (key INTEGER PRIMARY KEY AUTOINCREMENT, v TEXT NOT NULL);
  `);
}

const put = (db: Sql, v: unknown) => sealText(db, JSON.stringify(v));
const open = <T>(db: Sql, v: string): T => JSON.parse(openText(db, v)) as T;
const kvGet = <T>(db: Sql, k: string): T | undefined => { const r = db.get<{ v: string }>('SELECT v FROM live_kv WHERE k = ?', k); return r ? open<T>(db, r.v) : undefined; };
const kvSet = (db: Sql, k: string, v: unknown) => db.run('INSERT INTO live_kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, put(db, v));
const kvDel = (db: Sql, k: string) => db.run('DELETE FROM live_kv WHERE k = ?', k);

export function engine(db: Sql) {
  migrateEngine(db);
  return {
    kind: 'sqlite',
    load() {
      if (kvGet<number>(db, KV_VERSION) !== STORAGE_VERSION) return null;
      const tables: Record<string, Rec[]> = {};
      for (const r of db.all<{ t: string; v: string }>('SELECT t, v FROM live_records')) (tables[r.t] ??= []).push(open<Rec>(db, r.v));
      return { tables, settings: kvGet<Record<string, unknown>>(db, KV_SETTINGS), tomb: kvGet<unknown[]>(db, KV_TOMB) ?? [] };
    },
    commit(c: Commit) {
      transaction(db, () => {
        if (c.reset) db.run('DELETE FROM live_records');
        for (const { t, rec } of c.puts ?? []) db.run('INSERT INTO live_records (t, id, v) VALUES (?, ?, ?) ON CONFLICT (t, id) DO UPDATE SET v = excluded.v', t, String(rec.id), put(db, rec));
        for (const { t, id } of c.dels ?? []) db.run('DELETE FROM live_records WHERE t = ? AND id = ?', t, String(id));
        if (c.settings) kvSet(db, KV_SETTINGS, c.settings);
        if (c.tomb) kvSet(db, KV_TOMB, c.tomb);
        if (c.version) kvSet(db, KV_VERSION, c.version);
        for (const [k, v] of Object.entries(c.kv ?? {})) if (v === undefined) kvDel(db, k); else kvSet(db, k, v);
        if (c.clearOutbox) db.run('DELETE FROM live_outbox');
        for (const op of c.ops ?? []) db.run('INSERT INTO live_outbox (v) VALUES (?)', put(db, op));
      });
    },
    outbox(): OutboxEntry[] {
      return db.all<{ key: number; v: string }>('SELECT key, v FROM live_outbox ORDER BY key').map((r) => ({ ...open<OutboxEntry>(db, r.v), key: r.key }));
    },
    count: () => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM live_outbox')?.n ?? 0,
    recordCount: () => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM live_records')?.n ?? 0,
    ack(keys: number[]) {
      if (!keys.length) return;
      transaction(db, () => { for (const k of keys) db.run('DELETE FROM live_outbox WHERE key = ?', k); });
    },
    reject(entries: OutboxEntry[], reason = '') {
      if (!entries.length) return;
      transaction(db, () => {
        const list = kvGet<unknown[]>(db, KV_REJECTED) ?? [];
        kvSet(db, KV_REJECTED, [...list, ...entries.map((e) => ({ ...e, reason, at: new Date().toISOString() }))].slice(-500));
        for (const e of entries) if (e.key != null) db.run('DELETE FROM live_outbox WHERE key = ?', e.key);
      });
    },
    rejected: () => kvGet<unknown[]>(db, KV_REJECTED) ?? [],
    clearRejected: () => { kvDel(db, KV_REJECTED); },
    /** One of the storage's own values (storage-version, migrated-v1-counts, s2:settings …), opened: for checks */
    kvValue: (k: string) => kvGet<unknown>(db, k) ?? null,
    /** What is stored, exactly as stored (sealed): for checks that nothing is kept in the clear */
    raw: () => ({
      records: db.all<{ t: string; id: string; v: string }>('SELECT t, id, v FROM live_records'),
      kv: db.all<{ k: string; v: string }>('SELECT k, v FROM live_kv'),
      outbox: db.all<{ key: number; v: string }>('SELECT key, v FROM live_outbox'),
    }),
  };
}
export type Engine = ReturnType<typeof engine>;
