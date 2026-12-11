// Shift reports and locked closed shifts (11 Dec 2026, src/shiftreport.ts, src/access.ts, worker/policy.ts): a closed
// shift's report is made from the record alone; only "Edit closed shifts" (admin, manager, pharmacist) changes it.
//   node unit-shift-reports.mjs
import assert from 'node:assert/strict';
import { DEFAULT_ROLES, upgradeRole, permissionsOf, PERMS_VERSION } from '../src/access.ts';
import { countedOf, canEditShift, shiftReportRows, editLines, editedShift } from '../src/shiftreport.ts';
import { decide } from '../worker/policy.ts';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const fmt = (n) => 'UGX ' + Number(n).toLocaleString('en');
const has = (id, p) => DEFAULT_ROLES.find((r) => r.id === id).permissions.includes(p);
const canOf = (role) => (p) => permissionsOf({ roles: [] }, role).has(p);

const shift = {
  id: 's1', user: 'Dee Dispenser', userId: 'u1', branchId: 'main', openedAt: '2026-12-10T08:00:00.000Z', closedAt: '2026-12-10T17:00:00.000Z',
  float: 20000, counts: { 10000: 5, coins: 500 }, counted: 50500, expected: 52000, variance: -1500, note: '',
  summary: { count: 4, total: 40000, byMethod: { Cash: 32000, 'Mobile Money': 8000 }, discounts: 0, refunds: 0, refundTotal: 0, expectedCash: 52000, credit: 0, cash: { float: 20000, sales: 32000, refunds: 0, returns: 0, debts: 0, paidIn: 0, paidOut: 0, spent: 0, expected: 52000 } },
};

await ok('admins, managers and pharmacists may edit closed shifts; dispensers and cashiers may not', () => {
  assert.ok(has('manager', 'shifts.edit') && has('pharmacist', 'shifts.edit'));
  assert.ok(!has('dispenser', 'shifts.edit') && !has('cashier', 'shifts.edit'));
  assert.ok(canEditShift(canOf('admin'), shift) && canEditShift(canOf('pharmacist'), shift));
  assert.ok(!canEditShift(canOf('dispenser'), shift) && !canEditShift(canOf('cashier'), shift));
  assert.ok(!canEditShift(canOf('admin'), { ...shift, closedAt: null }), 'an open shift is closed, not edited');
  assert.ok(!canEditShift(canOf('admin'), { ...shift, rebuilt: true }), 'a shift rebuilt from sales has no count to edit');
});
await ok('a role saved before 11 Dec: built-in pharmacists get the switch, dispensers do not, own roles only with everyone\'s shifts', () => {
  assert.ok(upgradeRole({ id: 'pharmacist', permissions: ['pos.sell', 'shifts'], permsVersion: 3 }).permissions.includes('shifts.edit'));
  assert.ok(!upgradeRole({ id: 'dispenser', permissions: ['pos.sell', 'shifts'], permsVersion: 3 }).permissions.includes('shifts.edit'));
  assert.ok(upgradeRole({ id: 'supervisor', permissions: ['shifts', 'shifts.all'], permsVersion: 3 }).permissions.includes('shifts.edit'));
  assert.ok(!upgradeRole({ id: 'till', permissions: ['shifts'], permsVersion: 3 }).permissions.includes('shifts.edit'));
  const mine = { id: 'pharmacist', permissions: ['pos.sell', 'shifts'], permsVersion: PERMS_VERSION };
  assert.equal(upgradeRole(mine), mine, 'a role saved now reads exactly as ticked');
  assert.ok(!upgradeRole({ id: 'manager', permissions: ['dashboard'], permsVersion: 3 }).permissions.includes('dashboard.sales'), 'a version 3 role keeps its Dashboard switches');
});
await ok('the report: everything for whoever sees the expected cash; only the count without it', () => {
  const full = shiftReportRows(shift, fmt, true).map(([k, v]) => `${k}=${v}`);
  assert.ok(full.includes('Sales (4)=UGX 40,000') && full.includes('  Mobile Money=UGX 8,000') && full.includes('Expected cash=UGX 52,000') && full.includes('SHORT=UGX 1,500'), full.join('|'));
  const blind = shiftReportRows(shift, fmt, false).map(([k, v]) => `${k}=${v}`);
  assert.deepEqual(blind, ['Sales=4', 'Opening float=UGX 20,000', 'Counted cash=UGX 50,500']);
  assert.ok(!blind.join('|').includes('52,000') && !blind.join('|').includes('40,000'));
});
await ok('an edit recounts the cash, keeps the sales and expected cash, and remembers what was there', () => {
  assert.equal(countedOf({ 10000: 5, 1000: 1, coins: 500 }), 51500);
  const e = editedShift(shift, { counts: { 10000: 5, 1000: 1, coins: 500 }, note: 'found 1,000 under the till', reason: 'recount with the pharmacist' }, 'Pat Pharmacist', '2026-12-11T09:00:00.000Z');
  assert.equal(e.counted, 51500); assert.equal(e.variance, -500); assert.equal(e.expected, 52000); assert.deepEqual(e.summary, shift.summary);
  assert.equal(e.edits.length, 1); assert.equal(e.edits[0].counted, 50500); assert.equal(e.edits[0].by, 'Pat Pharmacist');
  assert.match(editLines(e, fmt, true)[0], /Edited by Pat Pharmacist on 2026-12-11 09:00: recount with the pharmacist \(count was UGX 50,500\)/);
  assert.doesNotMatch(editLines(e, fmt, false)[0], /50,500/);
  assert.throws(() => editedShift(shift, { counts: {}, note: '', reason: ' ' }, 'x', 'y'));
  assert.throws(() => editedShift({ ...shift, closedAt: null }, { counts: {}, note: '', reason: 'r' }, 'x', 'y'));
});
await ok('the cloud: a dispenser cannot change their closed shift; a pharmacist or admin can; a re-send is fine', async () => {
  const edited = { ...shift, counted: 99999, variance: 47999 };
  const disp = canOf('dispenser'), pharm = canOf('pharmacist'), admin = () => true;
  assert.deepEqual(await decide({ t: 'shifts', rec: edited }, shift, 'dispenser', disp), { ok: false, need: 'shifts.edit' });
  assert.deepEqual(await decide({ t: 'shifts', rec: { ...shift, closedAt: null } }, shift, 'dispenser', disp), { ok: false, need: 'shifts.edit' }, 'reopening is a change too');
  assert.ok((await decide({ t: 'shifts', rec: edited }, shift, 'pharmacist', pharm)).ok);
  assert.ok((await decide({ t: 'shifts', rec: edited }, shift, 'admin', admin)).ok);
  assert.ok((await decide({ t: 'shifts', rec: JSON.parse(JSON.stringify(shift)) }, shift, 'dispenser', disp)).ok, 'the same record sent again');
  assert.ok((await decide({ t: 'shifts', rec: { ...shift, closedAt: null } }, null, 'dispenser', disp)).ok, 'opening a shift');
  const open = { ...shift, closedAt: null };
  assert.ok((await decide({ t: 'shifts', rec: shift }, open, 'dispenser', disp)).ok, 'closing their own open shift');
  assert.equal((await decide({ t: 'shifts', id: 's1', deleted: true }, shift, 'pharmacist', pharm)).ok, false, 'removing a closed shift needs everyone\'s shifts too');
  assert.ok((await decide({ t: 'shifts', id: 's1', deleted: true }, shift, 'manager', canOf('manager'))).ok);
});
console.log(`\n${passed} passed, 0 failed`);
