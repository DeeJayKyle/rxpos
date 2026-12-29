// A delivery that reaches the cloud without its stock lines (Pharmcare, 11 Dec 2026), on the local cloud with a
// fictional pharmacy: the cloud keeps the delivery and flags it for the owner at once (a finding next to the sale
// checks), a complete delivery is not flagged, and the evening summary
// says which delivery and how much.   node v101-delivery-no-stock.mjs <base> <ownerKey>
import assert from 'node:assert/strict';
import { summaryText, summarise } from '../worker/summary.ts';
const [base, ownerKey] = process.argv.slice(2);
let passed = 0;
const ok = (n) => { passed++; console.log('PASS ', n); };
const req = async (path, { body, token } = {}) => { const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; };
const owner = (p, body) => req('/api/owner' + p, { body, token: ownerKey });

for (const x of (await owner('/tenants')).json.tenants || []) if (x.name === 'Delivery Check Sample Pharmacy') await owner('/tenants/' + x.id + '/delete', { confirm: x.slug });
const T = (await owner('/tenants', { name: 'Delivery Check Sample Pharmacy', admin: { name: 'Dee Admin', email: 'dee@dns.rx', password: 'dee-pass-1234' } })).json;
const id = T.tenant.id;
const token = (await req('/api/login', { body: { email: 'dee@dns.rx', password: 'dee-pass-1234', tenant: id } })).json.token;
const at = new Date().toISOString(), today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const ch = (t, rec) => ({ t, id: rec.id, rec, at, op: crypto.randomUUID() });
const push = (changes) => req('/api/sync', { token, body: { deviceId: 'till-1', since: 0, v: 2, changes } });
const findings = async () => ((await push([])).json.changes || []).filter((c) => c.t === 'anomalies' && !c.deleted).map((c) => c.rec);
const grn = (n, items) => ({ id: 'dns-g' + n, number: 'GRN-T-00' + n, invoice: '', supplierName: 'Sample Supplier', date: today, receivedBy: 'Dee Admin', branchId: 'main', total: items.reduce((a, i) => a + i.qty * i.cost, 0), paid: 0, items });

let r = await push([ch('products', { id: 'dns-p1', name: 'Sample Tabs', cost: 100, price: 250 }), ch('products', { id: 'dns-p2', name: 'Sample Gel', cost: 2000, price: 4000 })]);
assert.equal(r.json.refused, 0);

// a delivery whose stock lines did not come with it
r = await push([ch('purchases', grn(1, [{ productId: 'dns-p1', name: 'Sample Tabs', qty: 100, cost: 110, batch: 'A1', expiry: '2029-04-30' }, { productId: 'dns-p2', name: 'Sample Gel', qty: 5, cost: 2600, batch: 'G1', expiry: '2029-03-30' }]))]);
assert.equal(r.json.refused, 0); ok('the delivery is kept (refusing it would only park it on the till)');
let f = (await findings()).filter((x) => x.kind === 'delivery-no-stock');
assert.equal(f.length, 1); assert.equal(f[0].saleNumber, 'GRN-T-001'); assert.equal(f[0].amount, 24000); assert.match(f[0].detail, /2 of its 2 lines \(Sample Tabs, Sample Gel\)/);
ok('it is flagged for the owner at once, with the missing value');

// a complete delivery, as receiving sends it: not flagged
r = await push([ch('batches', { id: 'dns-b2', productId: 'dns-p1', batch: 'A2', expiry: '2029-04-30', cost: 110 }),
  ch('movements', { id: 'dns-m2', productId: 'dns-p1', batchId: 'dns-b2', qty: 50, type: 'Purchase', ref: 'GRN-T-002', date: at, branchId: 'main' }),
  ch('purchases', grn(2, [{ productId: 'dns-p1', name: 'Sample Tabs', qty: 50, cost: 110, batch: 'A2', expiry: '2029-04-30', batchId: 'dns-b2' }]))]);
assert.equal(r.json.refused, 0);
f = (await findings()).filter((x) => x.kind === 'delivery-no-stock');
assert.deepEqual(f.map((x) => x.saleNumber), ['GRN-T-001']); ok('a complete delivery is not flagged');

// the stock lines arrive in a later request (a very large delivery is sent in parts, the delivery first): the finding
// closes by itself once ALL of them are in, not before
const line = (n, qty) => ch('movements', { id: 'dns-late' + n, productId: 'dns-p' + n, qty, type: 'Purchase', ref: 'GRN-T-001', date: at, branchId: 'main' });
const one = async () => (await findings()).find((x) => x.id === 'nostock:dns-g1');
await push([line(1, 100)]);
assert.equal((await one()).reviewed, false); ok('part of the stock arriving later does not close the finding');
await push([line(2, 5)]);
assert.equal((await one()).reviewed, true); assert.match((await one()).detail, /Its stock is in now/); ok('the finding closes by itself once all of the stock is in');
// two tills putting the same stock back send the same record: it counts once
await push([ch('movements', { id: 'stockback-x-0-5', productId: 'dns-p2', qty: 5, type: 'Purchase', ref: 'X', date: at, branchId: 'main' })]);
await push([ch('movements', { id: 'stockback-x-0-5', productId: 'dns-p2', qty: 5, type: 'Purchase', ref: 'X', date: at, branchId: 'main' })]);
const other = (await req('/api/sync', { token, body: { deviceId: 'till-2', since: 0, v: 2, changes: [] } })).json.changes; // a device is not sent its own changes back
assert.equal(other.filter((c) => c.t === 'movements' && c.id === 'stockback-x-0-5').length, 1); ok('the same restored line from two devices is kept once');

// the evening summary lists the delivery whose stock is still not in, and stops once it is put back
const noStock = [{ number: 'GRN-T-001', supplier: 'Sample Supplier', date: today, lines: 2, value: 24000 }];
const text = summaryText('Sample Pharmacy', today, { ...summarise({ sales: [], refunds: [], expenses: [] }), noStock }, (x) => 'UGX ' + x.toLocaleString('en-US'));
assert.match(text, /Deliveries whose stock never went in: 1/); assert.match(text, /GRN-T-001 from Sample Supplier on .*: 2 lines, UGX 24,000/);
ok('the evening summary says which delivery and how much');

console.log(`\n${passed} passed, 0 failed`);
