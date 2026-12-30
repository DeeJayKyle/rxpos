// Money ledger derived from the records: every inflow/outflow with the account it hit.
// Accounts are the `banks` table; "cash-drawer" (Cash at hand) is the default.
import { isSafeMove } from './cashmoves.ts';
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
    if (s.returnOf) { for (const [n, t] of tendersOf(s).entries()) e.push({ ref: `sale:${s.id}:${n}`, date: s.date, desc: `Return ${s.number} of ${s.returnOfNumber || 'a sale'}${tendersOf(s).length > 1 ? ` (${t.method})` : ''}`, in: 0, out: -t.amount, account: acct(t.bankId), kind: 'Refunds' }); continue; }
    if (paid > 0) for (const [n, t] of tendersOf(s).entries()) e.push({ ref: `sale:${s.id}:${n}`, date: s.date, desc: `Sale ${s.number}${s.customerName ? ' – ' + s.customerName : ''}${tendersOf(s).length > 1 ? ` (${t.method})` : ''}`, in: t.amount, out: 0, account: acct(t.bankId), kind: 'Sales' });
    if (s.status === 'refunded' && paid > 0) for (const [n, t] of tendersOf(s).entries()) e.push({ ref: `refund:${s.id}:${n}`, date: s.refundedAt || s.date, desc: `Refund ${s.number}`, in: 0, out: t.amount, account: acct(t.bankId), kind: 'Refunds' });
  }
  for (const p of db.purchases) {
    if (p.imported) continue;
    const paid = p.paid ?? p.total;
    if (paid > 0) e.push({ ref: `purchase:${p.id}`, date: p.date, desc: `Purchase ${p.invoice || ''} – ${p.supplierName}`, in: 0, out: paid, account: acct(p.bankId), kind: 'Purchases' });
  }
  for (const r of db.supplierReturns || []) {
    if (r.settle === 'cash' && r.total > 0) e.push({ ref: `return:${r.id}`, date: r.date, desc: `Refund for return ${r.number} – ${r.supplierName}`, in: r.total, out: 0, account: acct(r.bankId), kind: 'Supplier returns' });
  }
  for (const x of db.expenses) {
    const cat = db.expenseCategories.find((c: any) => c.id === x.categoryId)?.name || 'Expense';
    e.push({ ref: `expense:${x.id}`, date: x.date, desc: x.description ? `${cat}: ${x.description}` : cat, in: 0, out: x.amount, account: acct(x.bankId), kind: 'Expenses' });
  }
  for (const p of db.payments) {
    const who = p.kind === 'customer' ? db.customers.find((c: any) => c.id === p.partyId)?.name
      : p.kind === 'supplier' ? db.suppliers.find((c: any) => c.id === p.partyId)?.name
      : p.kind === 'insurer' ? (db.insurers || []).find((c: any) => c.id === p.partyId)?.name
      : db.loans.find((l: any) => l.id === p.partyId)?.lender;
    const incoming = p.kind === 'customer' || p.kind === 'insurer'; // step 22: an insurer paying its claims
    const label = { customer: 'Payment from', insurer: 'Payment from', supplier: 'Payment to', loan: 'Loan repayment to' }[p.kind as 'loan'];
    e.push({ ref: `payment:${p.id}`, date: p.date, desc: `${label} ${who || ''}`, in: incoming ? p.amount : 0, out: incoming ? 0 : p.amount, account: acct(p.bankId), kind: 'Payments', party: p.kind });
  }
  for (const m of db.cashMoves || []) if (!isSafeMove(m)) e.push({ ref: `cash:${m.id}`, date: m.date, desc: `Cash ${m.kind === 'out' ? 'paid out of' : 'paid into'} the till: ${m.reason || ''}${m.note ? ' – ' + m.note : ''} (${m.user || ''})`, in: m.kind === 'out' ? 0 : Number(m.amount) || 0, out: m.kind === 'out' ? Number(m.amount) || 0 : 0, account: CASH, kind: 'Till cash in/out' });
  for (const l of db.loans) e.push({ ref: `loan:${l.id}`, date: l.date, desc: `Loan received from ${l.lender}`, in: l.amount, out: 0, account: acct(l.bankId), kind: 'Loans' });
  for (const t of db.bankTx) {
    // deposit: cash → bank; withdrawal: bank → cash; transfer: from → to
    const from = t.type === 'Deposit' ? CASH : t.fromId || t.bankId;
    const to = t.type === 'Withdrawal' ? CASH : t.type === 'Deposit' ? t.bankId : t.toId;
    e.push({ ref: `bank:${t.id}`, date: t.date, desc: `${t.type}${t.note ? ' – ' + t.note : ''}`, in: 0, out: t.amount, account: from, kind: 'Banking' });
    e.push({ ref: `bank:${t.id}`, date: t.date, desc: `${t.type}${t.note ? ' – ' + t.note : ''}`, in: t.amount, out: 0, account: to, kind: 'Banking' });
  }
  return e.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/**
 * One account's cash book. `whole` is the pharmacy's records with older ones added when the period needs them
 * (src/history.ts). 2026-12 audit: a device that keeps recent months only used to start the book from the bank's opening
 * balance, leaving out all older money; it now starts from the balance the Banks page shows, less what is listed.
 */
export function cashBook(db: any, account: any, from: string, to: string, whole: any = db, dayOf: (d: any) => string = (d) => String(d).slice(0, 10)) {
  const all = ledger(whole).filter((e) => e.account === account);
  let bal = (accountBalances(db)[account] || 0) - all.reduce((a, e) => a + (Number(e.in) || 0) - (Number(e.out) || 0), 0);
  let opening = bal;
  const rows = [];
  for (const e of all) {
    bal += (Number(e.in) || 0) - (Number(e.out) || 0);
    const d = dayOf(e.date);
    if (d < from) opening = bal; else if (d <= to) rows.push({ ...e, bal });
  }
  return { opening, rows, closing: rows.length ? rows[rows.length - 1].bal : opening };
}

/** A bank account against its statement: what is ticked as seen on it, what is not, and what is left to explain */
export const matchId = (account: any, e: any) => `${account}|${e.ref}|${e.in > 0 ? 'in' : 'out'}`;
export function reconcile(book: any, matched: Set<string>, account: any, statement: any) {
  const open = book.rows.filter((e: any) => !matched.has(matchId(account, e)));
  const waiting = open.reduce((a: number, e: any) => a + (Number(e.in) || 0) - (Number(e.out) || 0), 0);
  return { open: open.length, waiting, expected: book.closing - waiting, difference: statement === '' || statement == null ? null : (Number(statement) || 0) - (book.closing - waiting) };
}

/** For an accountant: every movement of money as two lines, debit and credit, so the two columns are equal */
export function journal(db: any, from: string, to: string, dayOf: (d: any) => string = (d) => String(d).slice(0, 10)) {
  const bank = (id: any) => db.banks.find((b: any) => b.id === id)?.name || 'Cash at hand';
  return ledger(db).filter((e) => dayOf(e.date) >= from && dayOf(e.date) <= to && (Number(e.in) || Number(e.out))).flatMap((e) => {
    // a sale's return or a correction can be a minus amount: shown as money the other way
    const net = (Number(e.in) || 0) - (Number(e.out) || 0), amount = Math.abs(net), line = { date: dayOf(e.date), reference: e.ref, description: e.desc };
    const money = { ...line, account: bank(e.account), debit: net > 0 ? amount : 0, credit: net > 0 ? 0 : amount };
    return [money, { ...line, account: e.kind === 'Banking' ? 'Transfers between accounts' : e.kind, debit: net > 0 ? 0 : amount, credit: net > 0 ? amount : 0 }];
  });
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
