// Versioned device schema (brief §4). Each migration runs once, inside a transaction, and raises PRAGMA user_version.
// A database newer than this app knows is refused rather than guessed at.
//
// Records keep the cloud's wire format (ADR-0001 §3: same tables, ids and fields), stored as JSON per table, so the
// existing cloud and the old app read them unchanged. Hot paths get typed projections maintained in the same
// transaction (stock movements, for stock per batch). Append-only tables are enforced by triggers, not by habit.

import { transaction, type Sql } from './sql.ts';

export const APPEND_ONLY = ['movements', 'audit', 'controlled'] as const;
const appendOnlyList = APPEND_ONLY.map((t) => `'${t}'`).join(', ');

const MIGRATIONS: readonly string[] = [
  // 1: records, outbox, tombstones, kv, the stock ledger projection
  `
  CREATE TABLE records (
    t TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL CHECK (json_valid(data)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (t, id)
  ) WITHOUT ROWID;

  CREATE TABLE tombstones (t TEXT NOT NULL, id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (t, id)) WITHOUT ROWID;

  -- changes waiting for the cloud, in the order they were made (sync protocol 2: op, txn, t, id, deleted, at)
  CREATE TABLE outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    op TEXT NOT NULL UNIQUE,
    txn TEXT NOT NULL,
    t TEXT NOT NULL,
    id TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    at TEXT NOT NULL
  );
  CREATE INDEX outbox_txn ON outbox (txn);

  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

  -- stock = SUM(qty_micro) of movements; never a stored balance
  CREATE TABLE stock_ledger (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    batch_id TEXT,
    branch_id TEXT NOT NULL,
    qty_micro INTEGER NOT NULL CHECK (qty_micro <> 0),
    type TEXT NOT NULL,
    at TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT ''
  ) WITHOUT ROWID;
  CREATE INDEX stock_ledger_product ON stock_ledger (product_id, branch_id, batch_id);

  CREATE TRIGGER stock_ledger_no_update BEFORE UPDATE ON stock_ledger BEGIN SELECT RAISE(ABORT, 'stock movements are append-only'); END;
  CREATE TRIGGER stock_ledger_no_delete BEFORE DELETE ON stock_ledger BEGIN SELECT RAISE(ABORT, 'stock movements are append-only'); END;
  CREATE TRIGGER records_append_only_update BEFORE UPDATE ON records WHEN old.t IN (${appendOnlyList})
    BEGIN SELECT RAISE(ABORT, 'append-only table'); END;
  CREATE TRIGGER records_append_only_delete BEFORE DELETE ON records WHEN old.t IN (${appendOnlyList})
    BEGIN SELECT RAISE(ABORT, 'append-only table'); END;
  `,
  // 2: changes the cloud refused (kept for a person to review, never dropped: sync protocol 2 refusedKeys)
  `
  CREATE TABLE sync_rejected (
    op TEXT PRIMARY KEY,
    txn TEXT NOT NULL,
    t TEXT NOT NULL,
    id TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    data TEXT,
    at TEXT NOT NULL,
    refused_at TEXT NOT NULL
  ) WITHOUT ROWID;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export class SchemaError extends Error {
  override name = 'SchemaError';
}

/** Bring the database up to SCHEMA_VERSION. Returns the version it found. */
export function migrate(db: Sql): number {
  const found = db.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  if (found > SCHEMA_VERSION) throw new SchemaError(`This database is from a newer RxPOS (schema ${found}, this app knows ${SCHEMA_VERSION}). Nothing was changed.`);
  for (let v = found; v < SCHEMA_VERSION; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v] ?? '');
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return found;
}
