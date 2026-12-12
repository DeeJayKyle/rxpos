// Unit test: 1.42 review item 6, a short menu for each built-in role (src/landing.ts)
import { EVERYDAY, everydayOf, shortMenu } from '../src/landing.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };

const menu = [
  { items: [['/', 'Dashboard']] },
  { group: 'Sell', items: [['/pos', 'POS'], ['/shifts', 'Shifts'], ['/prescriptions', 'Prescriptions', 0, 0, 0, 0, 0, 0, ['/prescriptions', '/scan']]] },
  { group: 'Stock', items: [['/inventory', 'Medicines', 0, 0, 0, 0, 0, 0, ['/inventory', '/medicines']], ['/kits', 'Kits']] },
  { group: 'Money', items: [['/loans', 'Loans'], ['/payroll', 'Payroll']] },
];
check('a custom role gets the full menu', everydayOf('night-shift') === null && shortMenu(menu, null, '/').menu === menu);
const cash = shortMenu(menu, everydayOf('cashier'), '/pos');
check('a cashier sees the till and shifts', cash.menu.flatMap((g) => g.items.map((i) => i[0])).join() === '/pos,/shifts', cash.menu.flatMap((g) => g.items.map((i) => i[0])).join());
check('…and a group with nothing left is gone', !cash.menu.some((g) => g.group === 'Money'));
check('…and counts what was left out', cash.hidden === 6, cash.hidden);
const opened = shortMenu(menu, everydayOf('cashier'), '/loans');
check('the page open now always shows', opened.menu.some((g) => g.items.some((i) => i[0] === '/loans')));
const disp = shortMenu(menu, everydayOf('dispenser'), '/pos');
check('a shared entry counts by any of its pages', disp.menu.some((g) => g.items.some((i) => i[0] === '/inventory')));
check('every built-in role keeps This device and Get help', Object.values(EVERYDAY).every((l) => l.includes('/device') && l.includes('/help')));
check('owners and managers keep Reports', EVERYDAY.admin.includes('/reports') && EVERYDAY.manager.includes('/reports'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
