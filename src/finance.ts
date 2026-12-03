// Money ledger derived from the records: every inflow/outflow with the account it hit.
// Accounts are the `banks` table; "cash-drawer" (Cash at hand) is the default.
import { windowSums } from './balances.ts';
import { tendersOf } from './tenders.ts';

export const CASH = 'cash-drawer';

export function ledger(db: any) {
  const e = [];
  const acct = (x: string | null | undefined) => x || CASH;
  for (const s of db.sales) {
    if (s.imported) continue; // history copied from the old system: its money was handled there
    const paid = s.paid ?? s.total;
    // each tender into its own account (a split sale, src/tenders.ts)
    if (s.returnOf) { for (const t of tendersOf(s)) e.push({ date: s.date, desc: `Return ${s.number} of ${s.returnOfNumber || 'a sale'}${tendersOf(s).length > 1 ? ` (${t.method})` : ''}`, in: 0, out: -t.amount, account: acct(t.bankId), kind: 'Refunds' }); continue; }
    if (paid > 0) for (const t of tendersOf(s)) e.push({ date: s.date, desc: `Sale ${s.number}${s.customerName ? ' – ' + s.customerName : ''}${tendersOf(s).length > 1 ? ` (${t.method})` : ''}`, in: t.amount, out: 0, account: acct(t.bankId), kind: 'Sales' });
    if (s.status === 'refunded' && paid > 0) for (const t of tendersOf(s)) e.push({ date: s.refundedAt || s.date, desc: `Refund ${s.number}`, in: 0, out: t.amount, account: acct(t.bankId), kind: 'Refunds' });
  }
  for (const p of db.purchases) {
    if (p.imported) continue;
    const paid = p.paid ?? p.total;
    if (paid > 0) e.push({ date: p.date, desc: `Purchase ${p.invoice || ''} – ${p.supplierName}`, in: 0, out: paid, account: acct(p.bankId), kind: 'Purchases' });
  }
  for (const r of db.supplierReturns || []) {
    if (r.settle === 'cash' && r.total > 0) e.push({ date: r.date, desc: `Refund for return ${r.number} – ${r.supplierName}`, in: r.total, out: 0, account: acct(r.bankId), kind: 'Supplier returns' });
  }
  for (const x of db.expenses) {
    const cat = db.expenseCategories.find((c: any) => c.id === x.categoryId)?.name || 'Expense';
    e.push({ date: x.date, desc: `${cat}: ${x.description || ''}`, in: 0, out: x.amount, account: acct(x.bankId), kind: 'Expenses' });
  }
  for (const p of db.payments) {
    const who = p.kind === 'customer' ? db.customers.find((c: any) => c.id === p.partyId)?.name
      : p.kind === 'supplier' ? db.suppliers.find((c: any) => c.id === p.partyId)?.name
      : p.kind === 'insurer' ? (db.insurers || []).find((c: any) => c.id === p.partyId)?.name
      : db.loans.find((l: any) => l.id === p.partyId)?.lender;
    const incoming = p.kind === 'customer' || p.kind === 'insurer'; // step 22: an insurer paying its claims
    const label = { customer: 'Payment from', insurer: 'Payment from', supplier: 'Payment to', loan: 'Loan repayment to' }[p.kind as 'loan'];
    e.push({ date: p.date, desc: `${label} ${who || ''}`, in: incoming ? p.amount : 0, out: incoming ? 0 : p.amount, account: acct(p.bankId), kind: 'Payments', party: p.kind });
  }
  for (const m of db.cashMoves || []) e.push({ date: m.date, desc: `Cash ${m.kind === 'out' ? 'paid out of' : 'paid into'} the till: ${m.reason || ''}${m.note ? ' – ' + m.note : ''} (${m.user || ''})`, in: m.kind === 'out' ? 0 : Number(m.amount) || 0, out: m.kind === 'out' ? Number(m.amount) || 0 : 0, account: CASH, kind: 'Till cash in/out' });
  for (const l of db.loans) e.push({ date: l.date, desc: `Loan received from ${l.lender}`, in: l.amount, out: 0, account: acct(l.bankId), kind: 'Loans' });
  for (const t of db.bankTx) {
    // deposit: cash → bank; withdrawal: bank → cash; transfer: from → to
    const from = t.type === 'Deposit' ? CASH : t.fromId || t.bankId;
    const to = t.type === 'Withdrawal' ? CASH : t.type === 'Deposit' ? t.bankId : t.toId;
    e.push({ date: t.date, desc: `${t.type}${t.note ? ' – ' + t.note : ''}`, in: 0, out: t.amount, account: from, kind: 'Banking' });
    e.push({ date: t.date, desc: `${t.type}${t.note ? ' – ' + t.note : ''}`, in: t.amount, out: 0, account: to, kind: 'Banking' });
  }
  return e.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export function accountBalances(db: any) {
  const bal = Object.fromEntries(db.banks.map((b: any) => [b.id, Number(b.opening) || 0]));
  const w = windowSums(db); // stage 4: brought forward + the entries from the window start (src/balances.ts)
  if (w) { for (const [k, v] of w.account) bal[k] = (bal[k] || 0) + v; return bal; }
  for (const x of ledger(db)) bal[x.account] = (bal[x.account] || 0) + x.in - x.out;
  return bal;
}

export function loanBalance(db: any, loan: any) {
  const w = windowSums(db);
  const repaid = w ? w.loan.get(loan.id) || 0 : db.payments.filter((p: any) => p.kind === 'loan' && p.partyId === loan.id).reduce((a: any, p: any) => a + p.amount, 0);
  const total = loan.amount * (1 + (Number(loan.interestRate) || 0) / 100);
  return { total, repaid, balance: total - repaid };
}
