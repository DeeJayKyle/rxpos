// The engine on SQLite's WebAssembly build (what the apps run, src/data/wasm-sqlite.ts) and on Node's built-in SQLite
// (the tests' adapter) gives the same pharmacy, outbox and counts: the engine's checks in Node hold for the apps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { openWasmSqlite } from '../src/data/wasm-sqlite.ts';
import { makeCodec, useCodec } from '../src/data/seal.ts';
import { engine, migrateEngine } from '../engine/core.ts';
import type { Sql } from '../src/data/sql.ts';

const run = (db: Sql) => {
  const key = new Uint8Array(32).fill(7);
  migrateEngine(db); useCodec(db, makeCodec(key));
  const e = engine(db);
  e.commit({ puts: [{ t: 'products', rec: { id: 'p1', name: 'Paracetamol', price: 100 } }, { t: 'sales', rec: { id: 's1', total: 300 } }], dels: [], version: 2, settings: { name: 'P' }, ops: [{ op: 'a', txn: 't', t: 'sales', id: 's1' }, { op: 'b', txn: 't', t: 'products', id: 'p1' }] });
  e.commit({ puts: [], dels: [{ t: 'products', id: 'p1' }], ops: [{ op: 'c', txn: 'u', t: 'products', id: 'p1', deleted: true }] });
  e.ack([e.outbox()[0]!.key]);
  return { load: e.load(), outbox: e.outbox(), count: e.count(), records: e.recordCount() };
};

test('the WebAssembly SQLite the apps run and Node\'s SQLite give the same results', async () => {
  const { db, durable } = await openWasmSqlite('/adapters.sqlite3');
  assert.equal(durable, false, 'outside a worker with OPFS it says it keeps nothing');
  assert.deepEqual(run(db), run(openNodeSqlite()));
});
