// The cashier desk's rules (src/cashierdesk.ts): when it is on, tokens, reserved stock, what is left to do, the cloud's checks.
import assert from 'node:assert/strict';
import { deskOn, withDesk, soldBy, deskSales, deskLists, reservedUnits, lessReserved, nextToken, lastToken, asToken, deskRecord, oldTokens, tokenChangeOk, matchesToken, deskFindings } from '../src/cashierdesk.ts';
import { upgradeRole, DEFAULT_ROLES, DEFAULT_FEATURES, featureOn } from '../src/access.ts';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };
const user = { id: 'u1', name: 'Dan' }, at = new Date().toISOString();
const rec = (id, token, o = {}) => ({ ...deskRecord({ id, cart: [{ id: 'p1', qty: 4, price: 100 }], discount: 10 }, { user, branchId: 'main', mode: 'retail', token, till: 't1', total: 390, hours: 2, at }), ...o });
const sale = (o = {}) => ({ id: 's1', date: at, total: 390, discount: 10, cashier: 'Cate', branchId: 'main', items: [{ id: 'p1', qty: 4, price: 100 }], desk: { id: 'a', token: 'A1', till: 't1', by: 'Dan', byId: 'u1', sentAt: at }, ...o });

ok('off unless the feature AND the branch are on', () => {
  const s = withDesk({}, 'main', true);
  assert.equal(DEFAULT_FEATURES.cashierDesk, false); assert.equal(featureOn('ai', undefined), true); assert.equal(featureOn('cashierDesk', undefined), false);
  assert.ok(deskOn({ cashierDesk: true }, s, 'main')); assert.ok(!deskOn({}, s, 'main')); assert.ok(!deskOn({ cashierDesk: true }, s, 'b2'));
  assert.ok(!deskOn({ cashierDesk: true }, withDesk(s, 'main', false), 'main'));
});
ok('who may accept payments: cashier, manager, admin; an own role that sells keeps it', () => {
  const has = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.id, r.permissions.includes('pos.pay')]));
  assert.deepEqual([has.cashier, has.manager, has.dispenser, has.pharmacist], [true, true, false, false]);
  const old = (id, permissions) => upgradeRole({ id, permissions, permsVersion: 4 }).permissions.includes('pos.pay');
  assert.ok(old('own', ['pos.sell'])); assert.ok(!old('own', ['inventory.view'])); assert.ok(!old('dispenser', ['pos.sell'])); assert.ok(old('cashier', ['pos.sell']));
  assert.ok(!upgradeRole({ id: 'own', permissions: ['pos.sell'], permsVersion: 5 }).permissions.includes('pos.pay'), 'unticked stays unticked');
});
ok('tokens: a letter per till, numbers never reused in a day', () => {
  const db = { drafts: [], sales: [] };
  const first = nextToken(db, { branchId: 'main', till: 't1', at });
  assert.match(first, /^[A-HJ-NP-Z]1$/);
  assert.equal(nextToken(db, { branchId: 'main', till: 't1', at, last: lastToken(first, at) }), first[0] + '2', 'a cancelled number is not given again');
  db.drafts.push(rec('a', first));
  assert.equal(nextToken(db, { branchId: 'main', till: 't1', at }), first[0] + '2');
  assert.notEqual(nextToken(db, { branchId: 'main', till: 't2', at })[0], first[0]);
  assert.equal(asToken(' a 012 '), 'A12'); assert.equal(asToken('Zedoxil'), '');
});
ok('waiting, expired, paid, handed over', () => {
  const later = Date.parse(at) + 3 * 36e5;
  const db = { drafts: [rec('a', 'A1'), rec('b', 'A2'), rec('c', 'A3', { status: 'returned' })], sales: [sale()] };
  let l = deskLists(db, 'main', deskSales(db.sales));
  assert.deepEqual([l.waiting.length, l.paid.length, l.returned.length, l.expired.length], [1, 1, 1, 0]);
  assert.equal(deskLists(db, 'main', deskSales(db.sales), later).expired[0].id, 'b');
  assert.equal(deskLists({ drafts: [] }, 'main', deskSales(db.sales)).paid.length, 1, 'paid although its token was deleted');
  db.drafts[0].status = 'handed'; assert.equal(deskLists(db, 'main', deskSales(db.sales)).paid.length, 0);
  assert.equal(deskLists({ drafts: [rec('a', 'A1')] }, 'main', deskSales([sale({ status: 'refunded' })])).paid.length, 0);
  assert.equal(oldTokens({ drafts: [rec('a', 'A1', { status: 'paid' })] }, later + 30 * 864e5).length, 0, 'a paid token is never tidied away');
});
ok('reserved stock: kits by their medicines, the token being paid left out, earliest batch first', () => {
  const kit = rec('k', 'A9', { data: { cart: [{ id: 'kit1', qty: 2, kit: { components: [{ productId: 'p1', qty: 3 }] } }] } });
  assert.equal(reservedUnits([rec('a', 'A1'), kit]).get('p1'), 10);
  assert.equal(reservedUnits([rec('a', 'A1'), kit], 'a').get('p1'), 6);
  assert.deepEqual(lessReserved([{ id: 1, qty: 3 }, { id: 2, qty: 9 }], 5).map((b) => b.qty), [0, 7]);
});
ok('the cloud: a token is made in one\'s own name and its sale never changes', () => {
  const t = rec('a', 'A1');
  assert.ok(tokenChangeOk(null, t, 'u1')); assert.ok(!tokenChangeOk(null, t, 'u2'));
  assert.ok(tokenChangeOk(t, { ...t, status: 'paid' }, 'u2'));
  assert.ok(!tokenChangeOk(t, { ...t, data: { ...t.data, discount: 300 } }, 'u2')); assert.ok(!tokenChangeOk(t, { ...t, kind: 'sale' }, 'u2'));
  assert.ok(tokenChangeOk(null, { kind: 'sale' }, 'u2'));
});
ok('the cloud: what the owner is told', () => {
  const since = '2020-01-01', token = rec('a', 'A1');
  assert.equal(deskFindings(sale(), { since, mayPay: true, token }).length, 0);
  assert.equal(deskFindings(sale({ desk: undefined }), { since, mayPay: false }).length, 1);
  assert.equal(deskFindings(sale({ desk: undefined }), { since, mayPay: false, approved: true }).length, 0);
  assert.equal(deskFindings(sale({ date: '2019-01-01' }), { since, mayPay: false }).length, 0, 'before it was on');
  assert.ok(!matchesToken(sale({ discount: 200 }), token));
  assert.equal(deskFindings(sale({ discount: 200 }), { since, mayPay: true, token }).length, 1);
  assert.equal(deskFindings(sale(), { since, mayPay: true, token: { ...token, status: 'paid', saleId: 'other' } }).length, 1, 'paid twice');
});
ok('the dispenser is credited with the sale', () => { assert.equal(soldBy(sale()), 'Dan'); assert.equal(soldBy({ cashier: 'Cate' }), 'Cate'); });
console.log(`${passed} passed, 0 failed`); // a failed check stops the file before this line
