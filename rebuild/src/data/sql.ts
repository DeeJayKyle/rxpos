// The one database contract every platform adapter implements (ADR-0001 §3): Node's built-in SQLite for tests and
// tools, better-sqlite3 in the Electron main process, @capacitor-community/sqlite on Android. Synchronous on purpose:
// a business action runs as one uninterrupted transaction, with no other code between BEGIN and COMMIT.

export type SqlValue = string | number | bigint | null;

export interface Sql {
  exec(sql: string): void;
  run(sql: string, ...params: SqlValue[]): { changes: number };
  get<T>(sql: string, ...params: SqlValue[]): T | undefined;
  all<T>(sql: string, ...params: SqlValue[]): T[];
  close(): void;
}

/**
 * Run `fn` as one transaction: all of its writes are stored, or none (a throw rolls everything back and is passed on).
 * BEGIN IMMEDIATE takes the write lock at once, so two actions can never interleave their writes.
 */
export function transaction<T>(db: Sql, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* the connection already rolled back */ }
    throw e;
  }
}
