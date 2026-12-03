// The idle sign-out (src/idlesignout.ts): off unless the pharmacy picked a time, and never over a sale or a dialog.
//   node unit-idle-signout.mjs
import { idleSignOutMinutes, shouldSignOut, busyNow } from '../src/idlesignout.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' && !ok ? '  ' + String(x) : ''}`); };
check('off when nothing is chosen', idleSignOutMinutes({}) === 0 && idleSignOutMinutes(null) === 0);
check('the pharmacy\'s time is used', idleSignOutMinutes({ idleSignOut: 30 }) === 30 && idleSignOutMinutes({ idleSignOut: '60' }) === 60);
check('a strange stored value is off', idleSignOutMinutes({ idleSignOut: 7 }) === 0 && idleSignOutMinutes({ idleSignOut: 'x' }) === 0);
check('signs out once the whole idle time has passed', shouldSignOut({ minutes: 15, idleMs: 15 * 60000, busy: false }));
check('…not before', !shouldSignOut({ minutes: 15, idleMs: 14 * 60000, busy: false }));
check('…never when off', !shouldSignOut({ minutes: 0, idleMs: 1e9, busy: false }));
check('…never over a sale or dialog in progress', !shouldSignOut({ minutes: 15, idleMs: 1e9, busy: true }));
const doc = (saleOpen, dialog) => ({ body: { dataset: { saleOpen } }, querySelector: () => (dialog ? {} : null) });
check('a sale with items counts as busy', busyNow(doc('1', false)));
check('an open dialog counts as busy', busyNow(doc('', true)));
check('an empty till is not busy', !busyNow(doc('', false)) && !busyNow(null));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
