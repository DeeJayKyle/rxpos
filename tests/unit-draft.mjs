// Unit test: 1.42 review item 21, a change copies only the tables it uses (src/draft.ts, src/storage.ts diff)
import { draftOf, sealDraft } from '../src/draft.ts';
import { diff } from '../src/storage.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };

const parts = ['sales', 'products', 'movements', 'settings', '_tomb'];
const tables = ['sales', 'products', 'movements'];
const db = { sales: [{ id: 's1', updatedAt: 'a' }], products: Array.from({ length: 5000 }, (_, i) => ({ id: 'p' + i, updatedAt: 'a' })), movements: [], settings: { name: 'X', updatedAt: 'a' }, _tomb: [], other: 1 };
const d = draftOf(db, parts);
d.sales.unshift({ id: 's2', updatedAt: 'b' });
d.movements.push({ id: 'm1', updatedAt: 'b' });
sealDraft(d, db, parts);
check('untouched tables stay the same object', d.products === db.products && d.settings === db.settings && d._tomb === db._tomb);
check('touched tables are copies; the old ones unchanged', d.sales !== db.sales && db.sales.length === 1 && db.movements.length === 0 && d.sales.length === 2);
check('other fields carried over', d.other === 1);
check('no accessors left after sealing', parts.every((k) => !Object.getOwnPropertyDescriptor(d, k).get));
const c = diff(db, d, { tables, local: true });
check('the save writes only the new sale and movement', c.puts.length === 2 && c.ops.length === 2 && !c.settings && !c.tomb, JSON.stringify(c.puts.map((p) => p.rec.id)));
const e = draftOf(db, parts);
e.products = e.products.filter((p) => p.id !== 'p3');
e.settings.name = 'Y';
sealDraft(e, db, parts);
const c2 = diff(db, e, { tables, local: true });
check('a replaced table and changed settings are still saved', c2.dels.length === 1 && c2.settings?.name === 'Y' && db.settings.name === 'X');
// speed: a sale on a pharmacy with 5,000 medicines no longer walks them
let t0 = performance.now();
for (let i = 0; i < 200; i++) { const x = draftOf(db, parts); x.sales.unshift({ id: 'z' + i }); sealDraft(x, db, parts); diff(db, x, { tables, local: true }); }
check('200 sales take well under a second', performance.now() - t0 < 1000, Math.round(performance.now() - t0) + ' ms');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
