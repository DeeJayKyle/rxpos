// Branch rules (1.46, src/branchrules.ts): stock alert levels and opening hours for each branch.
//   node unit-branch-rules.mjs
import assert from 'node:assert/strict';
import { reorderAt, branchReorderOf, withBranchReorder, setReorderHere, hoursOf, openNow, withBranchHours } from '../src/branchrules.ts';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };
const med = { id: 'm1', name: 'Amox', reorder: 10 };

ok('a branch with its own alert level uses it; other branches use the usual one', () => {
  const p = withBranchReorder(med, 'b2', '4');
  assert.deepEqual(p.branchReorder, { b2: 4 });
  assert.equal(reorderAt(p, 'b2'), 4);
  assert.equal(reorderAt(p, 'main'), 10);
  assert.equal(reorderAt(withBranchReorder(med, 'b2', 0), 'b2'), 0, '0 is a real level (never alert)');
  assert.equal(reorderAt({ reorder: undefined }, 'b2'), 0);
});
ok('clearing a branch level goes back to the usual one; bad numbers are no level', () => {
  const p = withBranchReorder(withBranchReorder(med, 'b2', 4), 'b2', '');
  assert.equal(p.branchReorder, undefined);
  assert.equal(reorderAt(p, 'b2'), 10);
  assert.equal(branchReorderOf(withBranchReorder(med, 'b2', -1), 'b2'), null);
  assert.equal(branchReorderOf({ branchReorder: { b2: 'x' } }, 'b2'), null);
});
ok('a level typed at a branch changes that branch\'s own level when it has one, else the usual level', () => {
  const own = withBranchReorder(med, 'b2', 4);
  const a = setReorderHere(own, 'b2', 7);
  assert.equal(a.reorder, 10, 'the usual level is kept');
  assert.equal(a.branchReorder.b2, 7);
  const b = setReorderHere(own, 'main', 12);
  assert.equal(b.reorder, 12);
  assert.equal(b.branchReorder.b2, 4, 'the other branch keeps its own');
});
ok('opening hours: the branch\'s own, else the pharmacy\'s closing time', () => {
  const s = withBranchHours({ closingTime: '20:00' }, 'b2', '08:00', '18:30');
  assert.deepEqual(hoursOf(s, 'b2'), { open: '08:00', close: '18:30' });
  assert.deepEqual(hoursOf(s, 'main'), { open: '', close: '20:00' });
  assert.deepEqual(hoursOf({}, 'main'), { open: '', close: '' });
  const cleared = withBranchHours(s, 'b2', '', '');
  assert.equal(cleared.branchHours.b2, undefined);
  assert.deepEqual(hoursOf(withBranchHours({}, 'b2', '8am', '25:00'), 'b2'), { open: '', close: '' }, 'only HH:MM');
});
ok('open now: inside the hours, outside them, past midnight, and unknown', () => {
  const at = (hm) => { const [h, m] = hm.split(':').map(Number); const d = new Date(2026, 11, 16, h, m); return d; };
  const day = { open: '08:00', close: '21:00' };
  assert.equal(openNow(day, at('08:00')), true);
  assert.equal(openNow(day, at('20:59')), true);
  assert.equal(openNow(day, at('21:00')), false);
  assert.equal(openNow(day, at('07:59')), false);
  const night = { open: '18:00', close: '02:00' };
  assert.equal(openNow(night, at('23:30')), true);
  assert.equal(openNow(night, at('01:59')), true);
  assert.equal(openNow(night, at('12:00')), false);
  assert.equal(openNow({ open: '', close: '21:00' }, at('23:00')), null, 'no opening time: not known');
  assert.equal(openNow({ open: '09:00', close: '09:00' }, at('10:00')), null);
});
console.log(`\n${passed} passed, 0 failed`);
