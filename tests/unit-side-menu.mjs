// The side menu's rules (src/sidemenu.ts, 30 Dec 2026). Fictional data only.
import assert from 'node:assert/strict';
import { officeMenu, countText, isUrgent, firstPages, TAB_SETS, barBadges } from '../src/sidemenu.ts';
import { HUBS } from '../src/hubs.ts';
import { shortMenu } from '../src/landing.ts';
let passed = 0; const ok = (n, fn) => { fn(); passed++; console.log('PASS ', n); };
const menu = [{ group: 'Sell', items: [['/pos', 'POS']] }, { group: 'Money', items: [['/expenses', 'Money']] }, { group: 'Reports', items: [['/reports', 'Reports']] }, { group: 'Settings', items: [['/settings', 'Settings'], ['/help', 'Get help']] }];
ok('Money and Reports share the Office heading, whichever a role has', () => {
  assert.deepEqual(officeMenu(menu).map((g) => [g.group, g.items.length]), [['Sell', 1], ['Office', 2], ['Settings', 2]]);
  assert.deepEqual(officeMenu([menu[0], menu[2]]).map((g) => g.group), ['Sell', 'Office']); assert.deepEqual(officeMenu([menu[0]]), [menu[0]]);
});
ok('a number says what it counts; red only for expired stock', () => {
  assert.equal(countText('low', 1), '1 medicine is running low'); assert.equal(countText('expiry', 3, { expired: 0 }), '3 medicines expiring soon');
  assert.match(countText('expiry', 3, { expired: 2 }), /\(2 expired\)/); assert.equal(countText('chat', 0), '');
  assert.ok(isUrgent('expiry', { expired: 1 })); assert.ok(!isUrgent('expiry', { expired: 0 })); assert.ok(!isUrgent('low', { low: 9, expired: 9 }));
});
ok('a role\'s own menu: chosen pages, always Settings and help; else the built-in one; a new role sees all', () => {
  const st = { roleMenus: { cashier: ['/pos'], night: [] } };
  assert.deepEqual([...firstPages('cashier', st)], ['/pos', '/settings', '/help']); assert.ok(firstPages('cashier', {}).has('/customers')); assert.equal(firstPages('night', st), null);
  const cut = shortMenu(officeMenu(menu), firstPages('cashier', st), ''); assert.deepEqual(cut.menu.map((g) => g.group), ['Sell', 'Settings']); assert.equal(cut.hidden, 2);
});
ok('Money\'s sets hold every Money page, once', () => assert.deepEqual(TAB_SETS.Money.flatMap(([, l]) => l).sort(), [...HUBS.find(([n]) => n === 'Money')[2]].sort()));
ok('bottom buttons: nothing is counted twice', () => {
  assert.deepEqual(barBadges(['/', '/inventory', '/sales'], ['low', 'expiry', 'chat', 'transfers']), { '/': [], '/sales': [], '/inventory': ['low', 'expiry'], more: ['chat', 'transfers'] });
  assert.deepEqual(barBadges(['/inventory', '/expiry'], ['low', 'expiry']), { '/expiry': ['expiry'], '/inventory': ['low'], more: [] });
});
console.log(`\n${passed} passed, 0 failed`);
