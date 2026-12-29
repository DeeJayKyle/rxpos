// Plans and renewals (src/plan.ts, worker/plans.ts), the balance sheet and cash flow (src/statements.ts), the evening
// SMS (worker/summary.ts) and Get help (src/helpfaq.ts), from the UgaPOS / POSCream review (29 Nov 2026). Fictional data.
import assert from 'node:assert/strict';
import { cleanPlan, planState, reminderDue, planLine, reminderText, daysBetween } from '../src/plan.ts';
import { cleanSupport, planReminders } from '../worker/plans.ts';
import { balanceSheet, cashFlow } from '../src/statements.ts';
import { summarySms, summaryPhones } from '../worker/summary.ts';
import { FAQ, searchFaq, supportMessage, intlPhone } from '../src/helpfaq.ts';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const money = (v) => `UGX ${Math.round(v).toLocaleString('en-US')}`;

// ---------- plans ----------
await ok('a plan keeps only checked fields', () => {
  const p = cleanPlan({ name: ' Premium ', price: '1800000.4', currency: 'ugx', period: 'decade', paidUntil: '2026-12-31', contactPhone: '0772 123 456<script>', contactEmail: 'not-an-email', extra: 1 });
  assert.deepEqual(p, { name: 'Premium', price: 1800000, currency: 'UGX', period: 'year', paidUntil: '2026-12-31', contactPhone: '0772 123 456', contactEmail: '', reminders: true });
  assert.equal(cleanPlan({ paidUntil: '31/12/2026' }).paidUntil, '');
});
await ok('where a plan stands: ok, due, grace, overdue, none', () => {
  const p = { paidUntil: '2026-12-31' };
  assert.equal(daysBetween('2026-12-01', '2026-12-31'), 30);
  assert.deepEqual(planState(p, '2026-11-01'), { state: 'ok', daysLeft: 60 });
  assert.deepEqual(planState(p, '2026-12-01'), { state: 'due', daysLeft: 30 });
  assert.deepEqual(planState(p, '2026-12-31'), { state: 'due', daysLeft: 0 });
  assert.deepEqual(planState(p, '2027-01-14'), { state: 'grace', daysLeft: -14 });
  assert.deepEqual(planState(p, '2027-01-15'), { state: 'overdue', daysLeft: -15 });
  assert.equal(planState({}, '2026-12-01').state, 'none');
});
await ok('reminders: 30, 14, 7, 3, 1 days before, on the day, then weekly for 90 days; switched off means none', () => {
  const p = { paidUntil: '2026-12-31' };
  const days = [];
  for (let d = Date.parse('2026-11-01'); d <= Date.parse('2027-05-01'); d += 864e5) { const day = new Date(d).toISOString().slice(0, 10); if (reminderDue(p, day)) days.push(daysBetween(day, '2026-12-31')); }
  assert.deepEqual(days, [30, 14, 7, 3, 1, 0, -7, -14, -21, -28, -35, -42, -49, -56, -63, -70, -77, -84]);
  assert.equal(reminderDue({ ...p, reminders: false }, '2026-12-01'), false);
});
await ok('the notice and the reminder say the date and the price, and that nothing stops', () => {
  const p = cleanPlan({ name: 'Pharmacy', price: 550000, paidUntil: '2026-12-31' });
  assert.equal(planLine(p, '2026-12-24'), 'Your RxPOS plan (Pharmacy) is paid until 31/12/2026: renewal is due in 7 days (UGX 550,000).');
  assert.match(planLine(p, '2027-01-02'), /was due for renewal 2 days ago, on 31\/12\/2026 .*Everything keeps working/);
  const r = reminderText('Kololo Test Pharmacy', p, '2026-12-30', { phone: '+256 700 000 000', email: 'help@example.com' });
  assert.match(r, /^Kololo Test Pharmacy: Your RxPOS plan/); assert.match(r, /call or WhatsApp \+256 700 000 000, or email help@example.com/); assert.match(r, /Nothing stops working/);
});
await ok('support details keep only a phone, an email, hours and the screen-sharing switch', () => {
  assert.deepEqual(cleanSupport({ phone: '+256 700 000 000 ext', email: 'x', hours: 'Mon to Sat', remote: false, other: 1 }), { phone: '+256 700 000 000 ', email: '', hours: 'Mon to Sat', remote: false });
});
await ok('tonight\'s reminders (dry run): only active pharmacies on a reminder day, with their message', async () => {
  const tenants = [
    { id: 'a', name: 'Due Pharmacy', status: 'active', plan: JSON.stringify({ name: 'Pharmacy', paidUntil: '2026-12-06', contactPhone: '0772000000' }) },
    { id: 'b', name: 'Later Pharmacy', status: 'active', plan: JSON.stringify({ paidUntil: '2027-06-01' }) },
    { id: 'c', name: 'Broken Pharmacy', status: 'active', plan: '{not json' },
  ];
  const db = { prepare: (sql) => ({ bind: () => ({ first: async () => null }), first: async () => (/owner_config/.test(sql) ? { v: JSON.stringify({ phone: '0700000000' }) } : null), all: async () => ({ results: tenants }) }) };
  const out = await planReminders({ DB: db }, { now: new Date('2026-11-29T18:00:00Z'), dry: true });
  assert.equal(out.length, 1); assert.equal(out[0].tenant, 'a'); assert.equal(out[0].daysLeft, 7);
  assert.match(out[0].message, /call or WhatsApp 0700000000/); assert.equal(out[0].emailed, false); assert.equal(out[0].texted, 0);
});

// ---------- balance sheet ----------
await ok('balance sheet: what is owned less what is owed is the owner\'s equity; settled balances are left out', () => {
  const bs = balanceSheet({
    banks: [{ id: 'cash-drawer', name: 'Cash at hand' }, { id: 'b1', name: 'Stanbic' }, { id: 'b2', name: 'Empty account' }],
    balances: { 'cash-drawer': 250000, b1: 1200000, b2: 0 }, stock: { value: 3000000, expired: 40000 },
    debtors: [{ name: 'Ann', amount: 50000 }, { name: 'Bob', amount: 0 }, { name: 'Overpaid', amount: -2000 }], insurers: [{ name: 'Jubilee', amount: 120000 }],
    creditors: [{ name: 'Supplier A', amount: 900000 }], loans: [{ name: 'Bank loan', amount: 500000 }, { name: 'Repaid', amount: 0 }],
  });
  assert.equal(bs.totalAssets, 250000 + 1200000 + 3000000 + 50000 + 120000);
  assert.equal(bs.totalLiabilities, 1400000);
  assert.equal(bs.equity, 4620000 - 1400000);
  assert.deepEqual(bs.assets[0].rows.map((r) => r.name), ['Cash at hand', 'Stanbic']);
  assert.deepEqual(bs.assets[2].rows.map((r) => r.name), ['Ann']);
  assert.equal(bs.liabilities[1].rows.length, 1); assert.equal(bs.expiredStock, 40000);
});

// ---------- cash flow ----------
const L = [
  { date: '2026-10-30T10:00:00Z', in: 100000, out: 0, kind: 'Sales' },
  { date: '2026-11-02T10:00:00Z', in: 300000, out: 0, kind: 'Sales' },
  { date: '2026-11-03T10:00:00Z', in: 0, out: 20000, kind: 'Refunds' },
  { date: '2026-11-04T10:00:00Z', in: 0, out: 150000, kind: 'Purchases' },
  { date: '2026-11-05T10:00:00Z', in: 0, out: 30000, kind: 'Expenses' },
  { date: '2026-11-06T10:00:00Z', in: 40000, out: 0, kind: 'Payments', party: 'customer' },
  { date: '2026-11-07T10:00:00Z', in: 0, out: 60000, kind: 'Payments', party: 'supplier' },
  { date: '2026-11-08T10:00:00Z', in: 500000, out: 0, kind: 'Loans' },
  { date: '2026-11-09T10:00:00Z', in: 0, out: 50000, kind: 'Payments', party: 'loan' },
  { date: '2026-11-10T10:00:00Z', in: 0, out: 200000, kind: 'Banking' }, { date: '2026-11-10T10:00:00Z', in: 200000, out: 0, kind: 'Banking' },
  { date: '2026-12-01T10:00:00Z', in: 70000, out: 0, kind: 'Sales' },
];
await ok('cash flow: running the pharmacy and loans, own-account moves left out, and it adds up from start to end', () => {
  const closingNow = 100000 + 300000 - 20000 - 150000 - 30000 + 40000 - 60000 + 500000 - 50000 + 70000; // everything, today
  const cf = cashFlow(L, { from: '2026-11-01', to: '2026-11-30', closingNow });
  assert.equal(cf.operatingTotal, 300000 - 20000 - 150000 - 30000 + 40000 - 60000);
  assert.equal(cf.financingTotal, 450000);
  assert.equal(cf.closing, closingNow - 70000);
  assert.equal(cf.opening, 100000);
  assert.equal(cf.opening + cf.net, cf.closing);
  assert.deepEqual(cf.financing.map((r) => r.label), ['Loans received', 'Loan repayments']);
  assert.ok(!cf.operating.some((r) => /Banking/.test(r.label)));
});
await ok('cash flow: a kind of entry it does not name still counts', () => {
  const cf = cashFlow([{ date: '2026-11-02', in: 5000, out: 0, kind: 'Something new' }], { from: '2026-11-01', to: '2026-11-30', closingNow: 5000 });
  assert.deepEqual(cf.operating, [{ label: 'Other money in and out', amount: 5000 }]); assert.equal(cf.opening, 0);
});

// ---------- the evening SMS ----------
await ok('the SMS fits in two parts and leads with sales, profit, expenses and net', () => {
  const f = { total: 1250000, count: 84, profit: 310000, expenses: 45000, net: 265000, refunds: 1, credit: 20000, lowStock: ['a', 'b'], expiring: ['c'], handLoss: { value: 12000 } };
  const t = summarySms('Kololo Test Pharmacy', '2026-11-29', f, money);
  assert.ok(t.length <= 306, t.length);
  assert.equal(t, 'Kololo Test Pharmacy 2026-11-29. Sales UGX 1,250,000 (84). Profit UGX 310,000. Expenses UGX 45,000. Net UGX 265,000. Refunds 1. On credit UGX 20,000. Low stock 2. Expiring 1. Stock taken off UGX 12,000. RxPOS');
  const long = summarySms('A'.repeat(200), '2026-11-29', f, money);
  assert.ok(long.length <= 306); assert.match(long, /Sales UGX 1,250,000/);
});
await ok('SMS phones: any way of writing, at most 3, nonsense left out', () => {
  assert.deepEqual(summaryPhones({ summaryPhones: '0772 123 456, +256 701 234567; 12, 0700111222, 0700333444' }), ['256772123456', '256701234567', '256700111222']);
  assert.deepEqual(summaryPhones({}), []);
});

// ---------- Get help ----------
await ok('every question is found by a word from it, and a search with no match finds nothing', () => {
  for (const f of FAQ) assert.ok(searchFaq(f[1].split(' ').find((w) => w.length > 5) || f[1], FAQ).includes(f), f[1]);
  assert.equal(searchFaq('', FAQ).length, FAQ.length);
  assert.equal(searchFaq('printer', FAQ)[0][0], 'receipt');
  assert.deepEqual(searchFaq('zzzz', FAQ), []);
});
await ok('the support message says who and which version, nothing else; phones become international', () => {
  assert.equal(supportMessage({ pharmacy: 'Kololo Test Pharmacy', user: 'Ann', version: '1.29.0' }), 'Hello RxPOS support, this is Ann at Kololo Test Pharmacy (RxPOS 1.29.0).');
  assert.equal(intlPhone('0772 123 456'), '256772123456'); assert.equal(intlPhone('+256 772 123 456'), '256772123456'); assert.equal(intlPhone(''), '');
});

console.log(`\n${passed} passed, 0 failed`);
