// Adapter: Node's built-in SQLite (node:sqlite). Used by the tests and by tools; the Windows app's main process uses
// the same contract (sql.ts) over its own driver.
import { DatabaseSync } from 'node:sqlite';
import type { Sql, SqlValue } from './sql.ts';

export function openNodeSqlite(path = ':memory:'): Sql {
  const db = new DatabaseSync(path);
  // durability: a committed sale survives a power cut (WAL + full sync on commit)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, ...p: SqlValue[]) => ({ changes: Number(db.prepare(sql).run(...p).changes) }),
    get: <T>(sql: string, ...p: SqlValue[]) => db.prepare(sql).get(...p) as T | undefined,
    all: <T>(sql: string, ...p: SqlValue[]) => db.prepare(sql).all(...p) as T[],
    close: () => db.close(),
  };
}
