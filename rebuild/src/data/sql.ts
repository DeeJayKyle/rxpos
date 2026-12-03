// The one database contract every platform adapter implements (ADR-0001 §3): Node's built-in SQLite for tests and
// tools, and SQLite in WebAssembly in the app on every platform (ADR-0002). Synchronous on purpose:
// a business action runs as one uninterrupted transaction, with no other code between BEGIN and COMMIT.

export type SqlValue = string | number | bigint | null;

export interface Sql {
  exec(sql: string): void;
  run(sql: string, ...params: SqlValue[]): { changes: number };
  get<T>(sql: string, ...params: SqlValue[]): T | undefined;
  all<T>(sql: string, ...params: SqlValue[]): T[];
  close(): void;
}

const depth = new WeakMap<Sql, number>();

/**
 * Run `fn` as one transaction: all of its writes are stored, or none (a throw rolls everything back and is passed on).
 * BEGIN IMMEDIATE takes the write lock at once, so two actions can never interleave their writes. Called inside
 * another transaction it becomes a savepoint: its own writes are undone on a throw, and the outer one decides the rest.
 */
export function transaction<T>(db: Sql, fn: () => T): T {
  const n = depth.get(db) ?? 0;
  const sp = `sp${n}`;
  db.exec(n ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
  depth.set(db, n + 1);
  try {
    const out = fn();
    db.exec(n ? `RELEASE ${sp}` : 'COMMIT');
    return out;
  } catch (e) {
    try { db.exec(n ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK'); } catch { /* the connection already rolled back */ }
    throw e;
  } finally {
    depth.set(db, n);
  }
}
