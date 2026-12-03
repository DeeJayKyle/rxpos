// The roles list and reset (tools/roles-reset.mjs): what a reset changes, and that the pharmacy's own roles stay.
import assert from 'node:assert/strict';
import { planRolesReset, formatPlan } from '../tools/roles-reset.mjs';
import { DEFAULT_ROLES, PERMS_VERSION } from '../src/access.ts';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };
const row = (t, id, rec, deleted = 0) => ({ t, id, rec: JSON.stringify(rec), deleted });
const rows = [
  row('roles', 'dispenser', { id: 'dispenser', name: 'Counter', permissions: ['pos.sell', 'sales.view', 'shifts'], maxDiscount: 5 }),
  row('roles', 'cashier', { id: 'cashier', name: 'Cashier', permissions: DEFAULT_ROLES.find((r) => r.id === 'cashier').permissions, permsVersion: PERMS_VERSION }),
  row('roles', 'store', { id: 'store', name: 'Store keeper', permissions: ['inventory.view'] }),
  row('users', 'u1', { name: 'Dee', role: 'dispenser' }), row('users', 'u2', { name: 'Old', role: 'dispenser', disabled: true }), row('users', 'u3', { name: 'Sam', role: 'store' }),
];
const plan = planRolesReset(rows);
const b = (id) => plan.builtIn.find((x) => x.id === id);
ok('a saved built-in role that differs is reset: name, switches, discount limit', () => {
  assert.ok(b('dispenser').write && b('dispenser').renamed && b('dispenser').limit === 5);
  assert.ok(b('dispenser').lose.includes('sales.view'));
  assert.deepEqual(b('dispenser').staff, ['Dee'], 'disabled staff are not counted');
  const rec = plan.records.find((r) => r.id === 'dispenser').rec;
  assert.equal(rec.name, 'Dispenser'); assert.equal(rec.maxDiscount, null); assert.equal(rec.permsVersion, PERMS_VERSION);
});
ok('a saved role already at the default, and one never saved, are not written', () => {
  assert.ok(!b('cashier').write && !b('manager').saved && !b('manager').write);
  assert.deepEqual(plan.records.map((r) => r.id), ['dispenser']);
});
ok('the pharmacy\'s own roles are listed, never written', () => {
  assert.equal(plan.own.length, 1); assert.equal(plan.own[0].name, 'Store keeper'); assert.deepEqual(plan.own[0].staff, ['Sam']);
  assert.ok(!plan.records.some((r) => r.id === 'store'));
});
ok('the administrator role is never touched', () => assert.ok(!plan.builtIn.some((x) => x.id === 'admin')));
ok('the list says what changes', () => { const s = formatPlan('Test', plan, false); assert.match(s, /Counter → Dispenser: RESET/); assert.match(s, /loses: .*sales\.view/); assert.match(s, /dry run/); });
console.log(`\n${passed} passed, 0 failed`);
