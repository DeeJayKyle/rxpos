// The rules taken out of the cloud's sync loop (worker/syncrules.ts, 1 Dec 2026 audit): the device clock clamp and
// the closed-day decision. Fictional records only.   node unit-syncrules.mjs
import { storedAt, closedDayVerdict, CLOCK_SKEW_MS } from '../worker/syncrules.ts';
import { closedSet } from '../src/dayclose.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x) : ''}`); };

// the clock
const now = Date.parse('2026-12-01T10:00:00Z');
check('a normal time is kept, as ISO', storedAt('2026-12-01T09:59:00.000Z', now) === '2026-12-01T09:59:00.000Z');
check('a time a little ahead is kept', storedAt(new Date(now + CLOCK_SKEW_MS - 1000).toISOString(), now) === new Date(now + CLOCK_SKEW_MS - 1000).toISOString());
check('a future clock is clamped to server time + skew', storedAt('2030-01-01T00:00:00Z', now) === new Date(now + CLOCK_SKEW_MS).toISOString());
check('a time written another way is stored as ISO', storedAt('Jan 1 2000 00:00 UTC', now) === '2000-01-01T00:00:00.000Z');
check('an unreadable time becomes server time', storedAt('not a time', now) === new Date(now).toISOString() && storedAt(undefined, now) === new Date(now).toISOString());

// closed days
const closed = closedSet([{ branchId: 'main', day: '2026-11-30' }, { branchId: 'main', day: '2026-11-29', open: true }]);
const dayOf = (iso) => String(iso).slice(0, 10);
const sale = { id: 's1', number: 'R-1', date: '2026-11-30T09:00:00Z', branchId: 'main', items: [{ id: 'p1', qty: 1, price: 500 }], subtotal: 500, total: 500, paid: 500, payment: 'Cash', status: 'paid' };
const V = (ch, old) => closedDayVerdict(ch, old, closed, dayOf);
check('nothing closed: no verdict', closedDayVerdict({ t: 'sales', rec: sale }, sale, null, dayOf) === null);
check('a table that is not locked: no verdict', V({ t: 'customers', rec: { date: '2026-11-30' } }, { date: '2026-11-30' }) === null);
check('a closed day\'s sale changed: refused', V({ t: 'sales', rec: { ...sale, total: 1 } }, sale) === 'refuse');
check('a closed day\'s sale deleted: refused', V({ t: 'sales', deleted: true }, sale) === 'refuse');
check('a closed day\'s sale sent again unchanged (only updatedAt differs): accepted', V({ t: 'sales', rec: { ...sale, updatedAt: 'later' } }, sale) === null);
const refunded = { ...sale, status: 'refunded', refundedAt: '2026-12-01T08:00:00Z' }, note = { ...sale, id: 's9', number: 'CN-1', returnOf: 's1', total: -500, date: '2026-12-01T08:00:00Z' };
const R = (ch, old, of) => closedDayVerdict(ch, old, closed, dayOf, of);
check('a closed day\'s sale refunded: refused (1.63)', R({ t: 'sales', g: 'g1', rec: refunded }, sale) === 'refuse');
check('part of a closed day\'s sale returned today: refused', R({ t: 'sales', g: 'g1', rec: note }, null, sale) === 'refuse');
check('part of an open day\'s sale returned: nothing to do', R({ t: 'sales', g: 'g1', rec: note }, null, { ...sale, date: '2026-12-01T07:00:00Z' }) === null);
check('a return sent again, already kept: nothing to do', R({ t: 'sales', g: 'g1', rec: note }, note, sale) === null);
check('a return from an app before 1.60: kept and flagged', R({ t: 'sales', rec: note }, null, sale) === 'closed-refund');
check('a closed day\'s sale refunded by an app before 1.60: accepted and flagged', V({ t: 'sales', rec: { ...sale, status: 'refunded', refundedAt: '2026-12-01T08:00:00Z' } }, sale) === 'closed-refund');
check('a new sale dated in a closed day (offline till): accepted and flagged late', V({ t: 'sales', rec: sale }, null) === 'late');
check('an open day\'s record moved into a closed day: refused', V({ t: 'sales', rec: sale }, { ...sale, date: '2026-12-01T09:00:00Z' }) === 'refuse');
check('a sale\'s own stock movement in a closed day: accepted, not flagged twice', V({ t: 'movements', rec: { type: 'Sale', date: '2026-11-30T09:00:00Z', branchId: 'main', qty: -1 } }, null) === null);
check('a hand adjustment in a closed day: flagged late', V({ t: 'movements', rec: { type: 'Adjustment', date: '2026-11-30T09:00:00Z', branchId: 'main', qty: -1 } }, null) === 'late');
check('a reopened day is open again', V({ t: 'sales', rec: { ...sale, date: '2026-11-29T09:00:00Z', total: 1 } }, { ...sale, date: '2026-11-29T09:00:00Z' }) === null);
check('another branch\'s day is not closed', V({ t: 'sales', rec: { ...sale, branchId: 'b2', total: 1 } }, { ...sale, branchId: 'b2' }) === null);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
