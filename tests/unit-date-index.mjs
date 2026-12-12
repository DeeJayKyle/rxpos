// 1.42 item 25: the cloud's by-date reads (reports, daily sheet, day summary) must use the date indexes, not walk
// every row of that kind. Builds the indexes exactly as worker/index.ts creates them, then asks SQLite for each plan.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const src = f => readFileSync(new URL('../worker/' + f, import.meta.url), 'utf8');

const index = src('index.ts');
const ddl = [...index.matchAll(/"(CREATE INDEX records_(?:date|refunded) [^"]+)"/g)].map(m => m[1]);
ok(ddl.length === 2, 'both date indexes are created in ensureSchema');

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE records (tenant TEXT NOT NULL, k TEXT NOT NULL, t TEXT NOT NULL, id TEXT NOT NULL, rec TEXT,
  deleted INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, seq INTEGER NOT NULL, origin TEXT, PRIMARY KEY (tenant, k));
  CREATE INDEX records_t ON records(tenant, t);`);
for (const d of ddl) db.exec(d);
// Some rows so the planner has a reason to prefer the narrow index.
const ins = db.prepare('INSERT INTO records VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL)');
for (let i = 0; i < 400; i++) ins.run('p1', 'sales/' + i, 'sales', String(i), JSON.stringify({ date: `2026-0${1 + (i % 9)}-1${i % 10}T10:00:00Z` }), 'x', i);
db.exec('ANALYZE');

const plan = sql => db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...Array((sql.match(/\?\d/g) ? Math.max(...sql.match(/\?(\d)/g).map(s => +s[1])) : 0)).fill('2026-03-01')).map(r => r.detail).join(' | ');
const sqls = [
  [src('reports.ts'), /"(SELECT rec FROM records WHERE tenant = \?1 AND t = 'sales'[^"]+)"/, 'report sales'],
  [src('reports.ts'), /"(SELECT rec FROM records WHERE tenant = \?1 AND t = 'expenses'[^"]+)"/, 'report expenses'],
  [src('summary.ts'), /"(SELECT rec FROM records WHERE tenant = \?1 AND t = 'expenses'[^"]+)"/, 'summary expenses'],
  [src('summary.ts'), /"(SELECT rec FROM records WHERE tenant = \?1 AND t = 'movements'[^"]+)"/, 'summary movements'],
  [src('dailystock.ts'), /"(SELECT rec FROM records WHERE tenant = \?1 AND t = 'sales'[^"]+)"/, 'daily sheet sales'],
];
for (const [text, re, name] of sqls) {
  const m = text.match(re);
  ok(m, name + ' query found');
  if (!m) continue;
  const p = plan(m[1]);
  ok(/records_date|records_refunded/.test(p), `${name} uses a date index (${p})`);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
