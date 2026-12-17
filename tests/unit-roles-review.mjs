// Roles review (30 Nov 2026): the new switches, how a role saved before then reads them, who approves, and the cloud's
// check on cost and price changes (src/access.ts, src/stockcontrol.ts, worker/policy.ts).
//   node unit-roles-review.mjs
import assert from 'node:assert/strict';
import { DEFAULT_ROLES, ALL_PERMISSIONS, NEW_PERMISSIONS, PERMS_VERSION, upgradeRole, permissionsOf, rolesOf, canApprove } from '../src/access.ts';
import { isApprover, needsApproval } from '../src/stockcontrol.ts';
import { priceChangeNeed, explainedBy } from '../worker/policy.ts';
import { homeFor } from '../src/landing.ts';
import { retailAt, withBranchPrice, branchPriceOf } from '../src/branchrules.ts';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const role = (id) => DEFAULT_ROLES.find((r) => r.id === id);
const has = (id, p) => role(id).permissions.includes(p);
const canOf = (perms) => (p) => perms.includes(p);

await ok('every new switch exists and every role can be given it', () => NEW_PERMISSIONS.forEach((k) => assert.ok(ALL_PERMISSIONS.includes(k), k)));
await ok('dispensers and cashiers: no Dashboard sales or money, no expected cash, no list of all sales', () => ['dispenser', 'cashier'].forEach((r) => ['dashboard.sales', 'shifts.expected', 'sales.view'].forEach((p) => assert.ok(!has(r, p), `${r} ${p}`))));
await ok('dispensers see the Dashboard without sales; managers and pharmacists with them', () => {
  assert.ok(has('dispenser', 'dashboard') && !has('cashier', 'dashboard'));
  assert.ok(['manager', 'pharmacist'].every((r) => has(r, 'dashboard') && has(r, 'dashboard.sales')));
});
await ok('version 3: whoever saw the Dashboard keeps its figures; the saved default dispenser gets the Dashboard only', () => {
  const own = upgradeRole({ id: 'front-desk', permissions: ['pos.sell', 'dashboard'], permsVersion: 2 });
  assert.ok(own.permissions.includes('dashboard.sales') && !own.legacyPerms);
  assert.ok(!upgradeRole({ id: 'till', permissions: ['pos.sell'], permsVersion: 2 }).permissions.includes('dashboard.sales'));
  const mgr = upgradeRole({ id: 'manager', permissions: ['pos.sell', 'dashboard'], permsVersion: 2 });
  assert.ok(mgr.permissions.includes('dashboard.sales'));
  const disp = upgradeRole({ id: 'dispenser', permissions: role('dispenser').permissions.filter((p) => p !== 'dashboard'), permsVersion: 2 });
  assert.ok(disp.permissions.includes('dashboard') && !disp.permissions.includes('dashboard.sales'));
  const cashier = upgradeRole({ id: 'cashier', permissions: ['pos.sell', 'dashboard'], permsVersion: 2 });
  assert.ok(!cashier.permissions.includes('dashboard.sales'), 'a built-in role keeps its default for the new switch');
});
await ok('pharmacists count but do not post, and change no costs or past sales/purchases', () => {
  assert.ok(has('pharmacist', 'stock.count') && has('pharmacist', 'prices.edit') && has('pharmacist', 'dashboard'));
  ['stock.adjust', 'costs.edit', 'sales.edit', 'purchases.edit', 'shifts.expected', 'approve'].forEach((p) => assert.ok(!has('pharmacist', p), p));
});
await ok('managers have every switch but settings and restore defaults, approving included', () => {
  assert.ok(['approve', 'costs.edit', 'prices.edit', 'dashboard', 'shifts.expected', 'stock.adjust'].every((p) => has('manager', p)));
  assert.ok(!has('manager', 'settings.manage') && !has('manager', 'data.reset'));
});

await ok('a built-in role saved before the review gets the new defaults for the new switches only', () => {
  const saved = { id: 'dispenser', permissions: ['pos.sell', 'sales.view', 'shifts', 'customers'] };
  const up = upgradeRole(saved);
  assert.ok(up.permissions.includes('sales.view'), 'a saved switch stays as the pharmacy set it');
  assert.ok(up.permissions.includes('dashboard') && !up.permissions.includes('dashboard.sales') && !up.permissions.includes('shifts.expected'));
  assert.equal(up.legacyPerms, true);
  const pharm = upgradeRole({ id: 'pharmacist', permissions: ['pos.sell', 'medicines.manage'] });
  assert.ok(pharm.permissions.includes('dashboard') && pharm.permissions.includes('prices.edit') && !pharm.permissions.includes('costs.edit'));
  const mgr = upgradeRole({ id: 'manager', permissions: ['pos.sell'] });
  assert.ok(mgr.permissions.includes('approve'));
});
await ok('a pharmacy\'s own role saved before the review keeps what it could do', () => {
  const up = upgradeRole({ id: 'front-desk', permissions: ['pos.sell', 'medicines.manage'] });
  ['dashboard', 'shifts.expected', 'prices.edit', 'costs.edit'].forEach((p) => assert.ok(up.permissions.includes(p), p));
  assert.ok(!up.permissions.includes('approve'));
  assert.ok(!upgradeRole({ id: 'till', permissions: ['pos.sell'] }).permissions.includes('costs.edit'));
});
await ok('a role saved from the editor now is read exactly as ticked', () => {
  const rec = { id: 'front-desk', permissions: ['pos.sell'], permsVersion: PERMS_VERSION };
  assert.equal(upgradeRole(rec), rec);
  assert.deepEqual([...permissionsOf({ roles: [rec] }, 'front-desk')], ['pos.sell']);
});
await ok('built-in roles can be renamed', () => assert.equal(rolesOf({ roles: [{ id: 'dispenser', name: 'Counter staff', permissions: ['pos.sell'], permsVersion: 2 }] }).find((r) => r.id === 'dispenser').name, 'Counter staff'));

await ok('approving follows the switch, not the role name', () => {
  const db = { roles: [{ id: 'supervisor', name: 'Supervisor', permissions: ['approve'], permsVersion: 2 }, { id: 'manager', permissions: ['pos.sell'], permsVersion: 2 }] };
  assert.ok(isApprover({ role: 'supervisor' }, db) && canApprove(db, { role: 'supervisor' }));
  assert.ok(!isApprover({ role: 'manager' }, db), 'a manager whose switch is off does not approve');
  assert.ok(isApprover({ role: 'admin' }, db) && isApprover({ role: 'manager' }, { roles: [] }));
  assert.equal(needsApproval(60000, {}, { role: 'supervisor' }, db), false);
  assert.equal(needsApproval(60000, {}, { role: 'manager' }, db), true);
});
await ok('landing: dispensers and roles without the Dashboard → the till', () => {
  assert.equal(homeFor('front-desk', canOf(['pos.sell'])), '/pos');
  assert.equal(homeFor('dispenser', canOf(role('dispenser').permissions)), '/pos');
  assert.equal(homeFor('manager', canOf(role('manager').permissions)), '/');
  assert.equal(homeFor('supervisor', canOf(['pos.sell', 'dashboard', 'approve'])), '/');
});

const med = { id: 'm1', name: 'Amox', cost: 500, price: 1000, wholesale: 900, packs: [{ name: 'Box', size: 10, price: 9000 }] };
const need = (perms, before, after, explained, t = 'products') => priceChangeNeed(t, before, after, canOf(perms), explained);
await ok('a cost change needs "Change cost prices"', async () => {
  assert.equal(await need(['medicines.manage', 'prices.edit', 'stock.receive'], med, { ...med, cost: 400 }), 'costs.edit');
  assert.equal(await need(['costs.edit'], med, { ...med, cost: 400 }), null);
  assert.equal(await need(['stock.adjust'], { id: 'b1', cost: 500 }, { id: 'b1', cost: 1 }, new Set(), 'batches'), 'costs.edit');
});
await ok('a selling price change (retail, wholesale, pack) needs "Change selling prices"', async () => {
  for (const after of [{ ...med, price: 1 }, { ...med, wholesale: 1 }, { ...med, packs: [{ name: 'Box', size: 10, price: 1 }] }]) {
    assert.equal(await need(['medicines.manage', 'costs.edit'], med, after), 'prices.edit');
    assert.equal(await need(['prices.edit'], med, after), null);
  }
});
await ok('a branch price set, changed or cleared needs "Change selling prices" (1.46)', async () => {
  const at = { ...med, branchPrice: { b2: 1200 } };
  for (const [before, after] of [[med, at], [at, { ...med, branchPrice: { b2: 1300 } }], [at, med], [at, { ...med, branchPrice: {} }]]) {
    assert.equal(await need(['medicines.manage', 'costs.edit'], before, after), 'prices.edit');
    assert.equal(await need(['prices.edit'], before, after), null);
  }
  assert.equal(await need(['medicines.manage'], at, { ...at, branchPrice: { b2: '1200' }, name: 'Amoxil' }), null, 'same price written as text is no change');
  assert.equal(await need(['medicines.manage'], med, { ...med, branchPrice: { b2: 0 } }), null, 'an empty price is no price');
});
await ok('the till charges a branch price only with the setting on, retail only, and falls back to the usual price', async () => {
  const at = withBranchPrice(med, 'b2', '1200');
  assert.deepEqual(at.branchPrice, { b2: 1200 });
  assert.equal(retailAt(at, 'b2', { branchPrices: true }), 1200);
  assert.equal(retailAt(at, 'main', { branchPrices: true }), 1000, 'another branch keeps the usual price');
  assert.equal(retailAt(at, 'b2', {}), 1000, 'off by default');
  assert.equal(retailAt(at, 'b2', { branchPrices: false }), 1000);
  assert.equal(branchPriceOf(at, 'b2'), 1200, 'turning it off keeps the price typed in');
  const cleared = withBranchPrice(at, 'b2', '');
  assert.equal(cleared.branchPrice, undefined);
  assert.equal(retailAt(cleared, 'b2', { branchPrices: true }), 1000);
  assert.equal(retailAt(withBranchPrice(med, 'b2', -5), 'b2', { branchPrices: true }), 1000, 'no negative price');
  assert.equal(retailAt({ ...med, branchPrice: { b2: 'abc' } }, 'b2', { branchPrices: true }), 1000);
});
await ok('other fields change freely (name, shelf, reorder)', async () => assert.equal(await need(['medicines.manage'], med, { ...med, name: 'Amoxil', shelf: 'B2', reorder: 5 }), null));
await ok('a delivery in the same push explains cost and price for whoever receives stock', async () => {
  const push = [{ t: 'movements', id: 'mv', rec: { type: 'Purchase', productId: 'm1', qty: 10 } }];
  assert.equal(await need(['stock.receive'], med, { ...med, cost: 450, price: 1100 }, explainedBy(push)), null);
  assert.equal(await need(['pos.sell'], med, { ...med, cost: 450 }, explainedBy(push)), 'costs.edit', 'not for someone who cannot receive');
  assert.equal(await need(['stock.receive'], med, { ...med, cost: 450 }, explainedBy([{ t: 'audit', id: 'a', rec: {} }])), 'costs.edit', 'Quick Edit alone is no delivery');
  assert.equal(await need(['purchases.edit'], med, { ...med, cost: 450 }, explainedBy([{ t: 'purchases', id: 'p', rec: {} }])), null);
});
await ok('a unit change explains new cost and prices for whoever may adjust stock', async () => {
  const push = [{ t: 'movements', id: 'mv', rec: { type: 'Unit change', productId: 'm1', qty: 90 } }];
  assert.equal(await need(['stock.adjust'], med, { ...med, cost: 50, price: 100, wholesale: 90 }, explainedBy(push)), null);
});
await ok('a kit\'s cost follows its contents for whoever builds kits; its price still needs the switch', async () => {
  const kit = { id: 'k1', form: 'Kit', cost: 2000, price: 3000 };
  assert.equal(await need(['medicines.manage'], kit, { ...kit, cost: 2100 }), null);
  assert.equal(await need(['medicines.manage'], kit, { ...kit, price: 3500 }), 'prices.edit');
});
console.log(`\n${passed} passed, 0 failed`);
