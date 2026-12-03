// Balance sheet and cash flow statement (29 Nov 2026, from the UgaPOS / POSCream review): both are worked out from what
// RxPOS already records (banks and the cash drawer, stock at cost, debtors, insurers, creditors, loans) and from the
// money ledger (src/finance.ts). Pure, so the tests run them without the app. Nothing here writes data.

const n = (v: number) => Number(v) || 0;
const sumOf = (rows: any[]) => rows.reduce((a: number, r) => a + n(r.amount), 0);

/**
 * The balance sheet as at today.
 * banks: [{ id, name }]; balances: { [bankId]: amount } (finance.js accountBalances);
 * stock: { value, expired } at cost; debtors / insurers / creditors / loans: [{ name, amount }] (only those still owed count).
 * Owner's equity is what is left: assets less liabilities.
 */
export function balanceSheet({ banks = [], balances = {}, stock = {}, debtors = [], insurers = [], creditors = [], loans = [] }: Record<string, any> = {}) {
  const owed = (rows: any[]) => rows.filter((r) => n(r.amount) > 0.005);
  const cash = banks.map((b: any) => ({ name: b.name, amount: n(balances[b.id]) })).filter((r: any) => Math.abs(r.amount) > 0.005);
  const assets = [
    { key: 'cash', label: 'Cash and bank', rows: cash, total: sumOf(cash) },
    { key: 'stock', label: 'Stock at cost (not expired)', rows: [], total: n(stock.value) },
    { key: 'debtors', label: 'Customers owe (debtors)', rows: owed(debtors), total: sumOf(owed(debtors)) },
    { key: 'insurers', label: 'Insurers owe', rows: owed(insurers), total: sumOf(owed(insurers)) },
  ];
  const liabilities = [
    { key: 'creditors', label: 'Suppliers we owe (creditors)', rows: owed(creditors), total: sumOf(owed(creditors)) },
    { key: 'loans', label: 'Loans still to repay', rows: owed(loans), total: sumOf(owed(loans)) },
  ];
  const totalAssets = assets.reduce((a, g) => a + g.total, 0);
  const totalLiabilities = liabilities.reduce((a, g) => a + g.total, 0);
  return { assets, liabilities, totalAssets, totalLiabilities, equity: totalAssets - totalLiabilities, expiredStock: n(stock.expired) };
}

// how each kind of ledger entry (finance.js) is grouped: running the pharmacy, or borrowing and repaying.
// Banking (deposits, withdrawals, transfers) only moves money between the pharmacy's own accounts, so it is left out.
const FLOW_LINES: [string, string, (e: any) => boolean][] = [
  ['operating', 'Sales received', (e: any) => e.kind === 'Sales'],
  ['operating', 'Refunds and returns paid back', (e: any) => e.kind === 'Refunds'],
  ['operating', 'Customers and insurers paying what they owed', (e: any) => e.kind === 'Payments' && (e.party === 'customer' || e.party === 'insurer')],
  ['operating', 'Paid to suppliers for purchases', (e: any) => e.kind === 'Purchases'],
  ['operating', 'Paid to suppliers on account', (e: any) => e.kind === 'Payments' && e.party === 'supplier'],
  ['operating', 'Refunds from suppliers for returns', (e: any) => e.kind === 'Supplier returns'],
  ['operating', 'Expenses paid', (e: any) => e.kind === 'Expenses'],
  ['operating', 'Till cash paid in and out', (e: any) => e.kind === 'Till cash in/out'],
  ['financing', 'Loans received', (e: any) => e.kind === 'Loans'],
  ['financing', 'Loan repayments', (e: any) => e.kind === 'Payments' && e.party === 'loan'],
];

/**
 * The cash flow statement for [from, to] (YYYY-MM-DD, both days included).
 * entries: the money ledger (finance.js ledger), each { date, in, out, kind, party? }.
 * closingNow: all cash and bank today (the sum of accountBalances), so the opening and closing figures stay right on a
 * device that keeps only recent history: closing = today's cash less what moved after [to]; opening = closing less the period.
 */
export function cashFlow(entries: any[], { from, to, closingNow = 0 }: any) {
  const day = (d: any) => String(d || '').slice(0, 10);
  const inPeriod = entries.filter((e) => day(e.date) >= from && day(e.date) <= to && e.kind !== 'Banking');
  const after = entries.filter((e) => day(e.date) > to && e.kind !== 'Banking').reduce((a: number, e) => a + n(e.in) - n(e.out), 0);
  const groups: Record<string, any> = { operating: [], financing: [] };
  for (const [g, label, test] of FLOW_LINES) {
    const amount = inPeriod.filter(test).reduce((a: number, e) => a + n(e.in) - n(e.out), 0);
    if (Math.abs(amount) > 0.005) groups[g].push({ label, amount });
  }
  // anything the lines above do not name still counts, so the statement always adds up
  const named = (e: any) => FLOW_LINES.some(([, , test]) => test(e));
  const other = inPeriod.filter((e: any) => !named(e)).reduce((a: number, e) => a + n(e.in) - n(e.out), 0);
  if (Math.abs(other) > 0.005) groups.operating.push({ label: 'Other money in and out', amount: other });
  const operating = sumOf(groups.operating), financing = sumOf(groups.financing);
  const closing = n(closingNow) - after;
  const net = operating + financing;
  return { operating: groups.operating, financing: groups.financing, operatingTotal: operating, financingTotal: financing, net, opening: closing - net, closing };
}
