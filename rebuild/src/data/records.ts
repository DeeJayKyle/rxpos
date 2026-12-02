// Reading and writing records in the cloud's wire format. Every write also queues its outbox op; callers group the
// writes of one business action under one txn inside one transaction (sql.ts), so the cloud receives them together.

import type { Sql } from './sql.ts';
import type { Micro } from '../domain/money.ts';
import { APPEND_ONLY } from './schema.ts';
import { openText, sealText } from './seal.ts';

export type Rec = { id: string; updatedAt?: string } & Record<string, unknown>;

export interface WriteCtx {
  txn: string;
  at: string;
  uid: () => string;
}

export function getRecord<T extends Rec = Rec>(db: Sql, t: string, id: string): T | undefined {
  const row = db.get<{ data: string }>('SELECT data FROM records WHERE t = ? AND id = ?', t, id);
  return row ? (JSON.parse(openText(db, row.data)) as T) : undefined;
}

export function listRecords<T extends Rec = Rec>(db: Sql, t: string): T[] {
  return db.all<{ data: string }>('SELECT data FROM records WHERE t = ?', t).map((r) => JSON.parse(openText(db, r.data)) as T);
}

/** Insert or replace a record and queue it for the cloud */
export function putRecord(db: Sql, w: WriteCtx, t: string, rec: Rec): Rec {
  const stored = { ...rec, updatedAt: w.at };
  const data = sealText(db, JSON.stringify(stored));
  if ((APPEND_ONLY as readonly string[]).includes(t)) {
    db.run('INSERT INTO records (t, id, data, updated_at) VALUES (?, ?, ?, ?)', t, rec.id, data, w.at);
  } else {
    db.run(
      'INSERT INTO records (t, id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (t, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      t, rec.id, data, w.at,
    );
  }
  db.run('INSERT INTO outbox (op, txn, t, id, deleted, at) VALUES (?, ?, ?, ?, 0, ?)', w.uid(), w.txn, t, rec.id, w.at);
  return stored;
}

/** A stock movement: the wire record (major-unit qty, as the cloud and the old app expect) plus the ledger row */
export interface MovementInput {
  productId: string;
  batchId: string | null;
  branchId: string;
  qty: Micro;
  type: string;
  ref: string;
  user: string;
  note?: string;
  reason?: string;
}

export function putMovement(db: Sql, w: WriteCtx, m: MovementInput): Rec {
  const id = w.uid();
  const rec: Rec = {
    id, productId: m.productId, qty: m.qty / 1_000_000, type: m.type, ref: m.ref, note: m.note ?? '', user: m.user,
    batchId: m.batchId, branchId: m.branchId, date: w.at, ...(m.reason ? { reason: m.reason } : {}),
  };
  db.run(
    'INSERT INTO stock_ledger (id, product_id, batch_id, branch_id, qty_micro, type, at, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, m.productId, m.batchId, m.branchId, m.qty, m.type, w.at, m.ref,
  );
  return putRecord(db, w, 'movements', rec);
}

/** Stock per batch of one product at one branch, from the ledger (key '' = stock recorded without a batch) */
export function stockByBatch(db: Sql, productId: string, branchId: string): Map<string, Micro> {
  const rows = db.all<{ batch_id: string | null; qty: number }>(
    'SELECT batch_id, SUM(qty_micro) AS qty FROM stock_ledger WHERE product_id = ? AND branch_id = ? GROUP BY batch_id',
    productId, branchId,
  );
  return new Map(rows.map((r) => [r.batch_id ?? '', Number(r.qty) as Micro]));
}

export const pendingOps = (db: Sql) => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')?.n ?? 0;

/** Delete a record and queue the deletion for the cloud (store.jsx del: a tombstone, sync protocol 2 `deleted`) */
export function deleteRecord(db: Sql, w: WriteCtx, t: string, id: string): void {
  if ((APPEND_ONLY as readonly string[]).includes(t)) throw new Error(`${t} records are never deleted.`);
  db.run('DELETE FROM records WHERE t = ? AND id = ?', t, id);
  db.run('INSERT INTO tombstones (t, id, at) VALUES (?, ?, ?) ON CONFLICT (t, id) DO UPDATE SET at = excluded.at', t, id, w.at);
  db.run('INSERT INTO outbox (op, txn, t, id, deleted, at) VALUES (?, ?, ?, ?, 1, ?)', w.uid(), w.txn, t, id, w.at);
}
