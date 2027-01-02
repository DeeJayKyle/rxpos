import { Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DateRange, MoneyInput } from '../forms.tsx';
import { useOlderHistory, olderNote } from '../history.ts';
import { dateWarning, amountWarning, overpaid } from '../entrychecks.ts';
import { ask } from '../feedback.tsx';
import { useOlderTotals } from '../components/OlderTotals.tsx';
import { useState, useMemo } from 'react';
import { closedSet, inClosedDay } from '../dayclose.ts';
import { CrudPage, Modal, RecordForm, PdfButton, ExportMenu } from '../ui.tsx';
import { DataTable } from '../datatable.tsx';
import { useStore, today, now, dayOf, uid, put, del, customerBalance, supplierBalance, downloadFile, toCSV } from '../store.tsx';
import { CASH, accountBalances, loanBalance, cashBook, reconcile, matchId, journal } from '../finance.ts';
import { showDate, friendlyWord } from '../showdate.ts';

const METHODS = ['Cash', 'Mobile Money', 'Bank Transfer', 'Cheque', 'Card'];
const bankOptions = (db: any) => db.banks.map((b: any) => ({ value: b.id, label: b.name }));

/** step 18: rows of a closed day can't be changed or deleted (the cloud refuses it too) */
const useDayLock = (db: any) => { const closed = useMemo(() => closedSet(db.dayCloses), [db.dayCloses]); return (r: any) => inClosedDay(r, closed, dayOf); };

export function Expenses() {
  const { db, fmt, user } = useStore();
  const rowLocked = useDayLock(db);
  // E5: the one date-range control (this month to start with)
  const [range, setRange] = useState(() => ({ from: today().slice(0, 8) + '01', to: today() }));
  const month = range.from || range.to;
  const inMonth = (e: any) => (!range.from || String(e.date).slice(0, 10) >= range.from) && (!range.to || String(e.date).slice(0, 10) <= range.to);
  const total = db.expenses.filter(inMonth).reduce((a: any, e: any) => a + e.amount, 0);
  return (
    <CrudPage
      title="Expenses" table="expenses" filter={inMonth} rowLocked={rowLocked}
      totals={{ Amount: (rs: any) => fmt(rs.reduce((a: any, e: any) => a + (Number(e.amount) || 0), 0)) }}
      emptyText={month ? 'No expenses in these dates. Record rent, salaries, transport and other costs here: they come off the profit in reports.' : undefined}
      headExtra={<><Link data-act="page" className="btn ghost" to="/expense-categories">Categories</Link><DateRange from={range.from} to={range.to} onChange={setRange} /><span className="muted">Total {fmt(total)}</span></>}
      blank={{ date: today(), bankId: CASH, method: 'Cash', recordedBy: user.name }}
      fields={[
        { key: 'date', label: 'Date', type: 'date', required: true, look: (v: any) => dateWarning(v) },
        { key: 'categoryId', label: 'Category', type: 'select', required: true, options: db.expenseCategories.map((c: any) => ({ value: c.id, label: c.name })) },
        { key: 'amount', label: 'Amount', type: 'money', required: true, validate: (v: any) => (Number(v) > 0 ? '' : 'An expense is more than 0'), look: (v: any, r: any) => amountWarning(v, db.expenses.filter((e: any) => e.id !== r.id).map((e: any) => e.amount), fmt) },
        { key: 'method', label: 'Payment method', type: 'select', options: METHODS },
        { key: 'bankId', label: 'Paid from', type: 'select', options: bankOptions(db) },
        { key: 'payee', label: 'Paid to' },
        { key: 'description', label: 'Description', full: true },
      ]}
      columns={[
        { label: 'Date', key: 'date', render: (r: any) => friendlyWord(r.date) || showDate(r.date) },
        { label: 'Category', sortBy: (e: any) => db.expenseCategories.find((c: any) => c.id === e.categoryId)?.name, render: (e: any) => db.expenseCategories.find((c: any) => c.id === e.categoryId)?.name },
        { label: 'Description', key: 'description' },
        { label: 'Paid to', key: 'payee' },
        { label: 'From', sortBy: (e: any) => db.banks.find((b: any) => b.id === e.bankId)?.name, render: (e: any) => db.banks.find((b: any) => b.id === e.bankId)?.name },
        { label: 'Amount', num: true, sortBy: (e: any) => Number(e.amount) || 0, render: (e: any) => fmt(e.amount) },
      ]}
    />
  );
}

export function ExpenseCategories() {
  const { fmt } = useStore();
  const older = useOlderTotals(['expenses'], 'Total spent counts expenses');
  const spent = useMemo(() => { const m = new Map<any, number>(); for (const e of older.db.expenses) m.set(e.categoryId, (m.get(e.categoryId) || 0) + (Number(e.amount) || 0)); return m; }, [older.db.expenses]);
  return (
    <CrudPage
      title="Expense Categories" subtitle={older.note} singular="Category" table="expenseCategories"
      fields={[{ key: 'name', label: 'Name', required: true }]}
      columns={[{ label: 'Name', key: 'name' }, { label: 'Total spent', num: true, sortBy: (c: any) => spent.get(c.id) || 0, render: (c: any) => fmt(spent.get(c.id) || 0) }]}
    />
  );
}

export function Banks() {
  const { db, fmt } = useStore();
  const bal = accountBalances(db);
  return (
    <CrudPage
      title="Banks" singular="Bank / account" table="banks" canDelete={false}
      headExtra={<span className="muted">Total {fmt(Object.values(bal).reduce((a, b) => a + b, 0))}</span>}
      fields={[
        { key: 'name', label: 'Bank / account name', required: true },
        { key: 'account', label: 'Account number' },
        { key: 'branch', label: 'Branch' },
        { key: 'opening', label: 'Opening balance', type: 'number' },
      ]}
      columns={[
        { label: 'Account', key: 'name' }, { label: 'Number', key: 'account' }, { label: 'Branch', key: 'branch' },
        { label: 'Balance', num: true, sortBy: (b: any) => bal[b.id] || 0, render: (b: any) => <strong className={bal[b.id] < 0 ? 'text-danger' : ''}>{fmt(bal[b.id])}</strong> },
      ]}
    />
  );
}

export function BankTx() {
  const { db, fmt, user } = useStore();
  const rowLocked = useDayLock(db);
  const name = (id: any) => db.banks.find((b: any) => b.id === id)?.name || '—';
  return (
    <CrudPage
      title="Deposits & Withdrawals" singular="Transaction" table="bankTx" rowLocked={rowLocked}
      blank={{ date: today(), type: 'Deposit', by: user.name }}
      fields={[
        { key: 'date', label: 'Date', type: 'date', required: true, look: (v: any) => dateWarning(v) },
        { key: 'type', label: 'Type', type: 'select', required: true, options: ['Deposit', 'Withdrawal', 'Transfer'] },
        { key: 'bankId', label: 'Bank account', type: 'select', options: bankOptions(db), hidden: (r: any) => r.type === 'Transfer' },
        { key: 'fromId', label: 'From account', type: 'select', options: bankOptions(db), hidden: (r: any) => r.type !== 'Transfer' },
        { key: 'toId', label: 'To account', type: 'select', options: bankOptions(db), hidden: (r: any) => r.type !== 'Transfer' },
        { key: 'amount', label: 'Amount', type: 'money', required: true, validate: (v: any) => (Number(v) > 0 ? '' : 'An amount is more than 0'), look: (v: any, r: any) => amountWarning(v, db.bankTx.filter((e: any) => e.id !== r.id).map((e: any) => e.amount), fmt) },
        { key: 'ref', label: 'Slip / reference' },
        { key: 'note', label: 'Note', full: true },
      ]}
      columns={[
        { label: 'Date', key: 'date', render: (r: any) => friendlyWord(r.date) || showDate(r.date) },
        { label: 'Type', sortBy: (t: any) => t.type, render: (t: any) => <span className={'badge ' + (t.type === 'Deposit' ? 'ok' : t.type === 'Withdrawal' ? 'warn' : '')}>{t.type}</span> },
        { label: 'Account', render: (t: any) => (t.type === 'Transfer' ? `${name(t.fromId)} → ${name(t.toId)}` : t.type === 'Deposit' ? `Cash → ${name(t.bankId)}` : `${name(t.bankId)} → Cash`) },
        { label: 'Reference', key: 'ref' },
        { label: 'Amount', num: true, sortBy: (t: any) => Number(t.amount) || 0, render: (t: any) => fmt(t.amount) },
      ]}
    />
  );
}

export function PaymentModal({ title, kind, partyId, max, onClose }: any) {
  const { db, update, user, fmt } = useStore();
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">Outstanding: <strong>{fmt(max)}</strong></p>
      <RecordForm
        saveLabel="Record payment"
        initial={{ date: today(), amount: max > 0 ? max : 0, method: 'Cash', bankId: CASH }}
        fields={[
          { key: 'date', label: 'Date', type: 'date', required: true, look: (v: any) => dateWarning(v) },
          { key: 'amount', label: 'Amount', type: 'money', required: true, validate: (v: any) => (Number(v) > 0 ? '' : 'A payment is more than 0') },
          { key: 'method', label: 'Method', type: 'select', options: METHODS },
          { key: 'bankId', label: kind === 'customer' || kind === 'insurer' ? 'Received into' : 'Paid from', type: 'select', options: bankOptions(db) },
          { key: 'note', label: 'Note', full: true },
        ]}
        onCancel={onClose}
        onSave={async (p: any) => {
          const over = overpaid(p.amount, max); // 2026-12 audit: a slip here hid what everyone else owed
          if (over > 0.5 && !(await ask({ title: 'More than is owed', message: `${fmt(max > 0 ? max : 0)} is owed and this payment is ${fmt(p.amount)}. The other ${fmt(over)} is kept as credit.`, confirmText: 'Keep it as credit', focusCancel: true }))) return;
          update((d: any) => { put(d, 'payments', { ...p, id: uid(), kind, partyId, by: user.name }); }); onClose(); }}
      />
    </Modal>
  );
}

function BalancesPage({ title, kind, parties, balanceOf, note }: any) {
  const { db, fmt } = useStore();
  const [pay, setPay] = useState<any>(null);
  const rows = parties.map((p: any) => ({ ...p, bal: balanceOf(db, p.id) })).filter((p: any) => Math.abs(p.bal) > 0.001).sort((a: any, b: any) => b.bal - a.bal);
  const credit = rows.reduce((a: any, r: any) => a + Math.max(0, -r.bal), 0); // paid ahead: never taken off what others owe
  const history = db.payments.filter((p: any) => p.kind === kind);
  return (
    <div className="page">
      {/* recommendation 10 (1.44 walk-through): the total in the line under the title, as on the other money pages */}
      <div className="page-head"><div><h1>{title}</h1><div className="sub">Total owed <strong>{fmt(rows.reduce((a: any, r: any) => a + Math.max(0, r.bal), 0))}</strong>{credit > 0.5 && <> · credit {kind === 'customer' ? 'held for customers' : 'with suppliers'} <strong>{fmt(credit)}</strong></>} · {note}</div></div></div>
      <div className="card table-wrap">
        <DataTable id={'balances-' + kind} wrapClass="dt-inner" inHead className="phone-rows" rows={rows} sort={['bal', -1]} csv={kind === 'customer' ? 'debtors' : 'creditors'}
          empty={kind === 'customer' ? 'Nobody owes the pharmacy money. Sales on credit show here until they are paid.' : 'The pharmacy owes no supplier. Deliveries on credit show here until they are paid.'} columns={[
            { id: 'name', label: 'Name', key: 'name' },
            { id: 'phone', label: 'Phone', key: 'phone' },
            { id: 'bal', label: 'Balance', num: true, sortBy: (r: any) => r.bal, render: (r: any) => (r.bal < 0 ? <span className="text-ok">{fmt(-r.bal)} credit</span> : <strong>{fmt(r.bal)}</strong>) },
            { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (r: any) => <button data-act="money" className="btn sm primary" onClick={() => setPay(r)}>{kind === 'customer' ? 'Receive payment' : 'Pay'}</button> },
          ]} />
      </div>
      <div className="card table-wrap">
        <h3 className="pad">Payment history</h3>
        {/* every payment (no longer the first 200: the shared table, 2026-11-26) */}
        <DataTable id={'payments-' + kind} className="phone-rows" wrapClass="dt-inner" rows={history} sort={['date', -1]} csv={'payments-' + kind} empty="No payments yet. Payments you receive or make on a balance are listed here." columns={[
          { id: 'date', label: 'Date', key: 'date' },
          { id: 'name', label: 'Name', sortBy: (p: any) => parties.find((x: any) => x.id === p.partyId)?.name || '', render: (p: any) => parties.find((x: any) => x.id === p.partyId)?.name },
          { id: 'method', label: 'Method', key: 'method' },
          { id: 'note', label: 'Note', key: 'note' },
          { id: 'amount', label: 'Amount', num: true, sortBy: (p: any) => Number(p.amount) || 0, render: (p: any) => fmt(p.amount) },
        ]} />
      </div>
      {pay && <PaymentModal title={`${kind === 'customer' ? 'Payment from' : 'Payment to'} ${pay.name}`} kind={kind} partyId={pay.id} max={pay.bal} onClose={() => setPay(null)} />}
    </div>
  );
}

export function Debtors() {
  const { db } = useStore();
  return <BalancesPage title="Debtors (customers owe)" kind="customer" parties={db.customers} balanceOf={customerBalance} note="Credit sales not yet paid. Record payments as customers pay." />;
}

export function Creditors() {
  const { db } = useStore();
  return <BalancesPage title="Creditors (we owe)" kind="supplier" parties={db.suppliers} balanceOf={supplierBalance} note="Unpaid supplier purchases. Record payments as you pay suppliers." />;
}

export function Loans() {
  const { db, fmt } = useStore();
  const [pay, setPay] = useState<any>(null);
  return (
    <>
      <CrudPage
        title="Loans" table="loans"
        blank={{ date: today(), bankId: CASH, interestRate: 0 }}
        fields={[
          { key: 'lender', label: 'Lender', required: true },
          { key: 'date', label: 'Date received', type: 'date', required: true, look: (v: any) => (v > today() ? dateWarning(v) : '') },
          { key: 'amount', label: 'Amount', type: 'money', required: true, validate: (v: any) => (Number(v) > 0 ? '' : 'A loan is more than 0'), look: (v: any) => amountWarning(v, [], fmt) },
          { key: 'interestRate', label: 'Total interest (%)', type: 'number' },
          { key: 'dueDate', label: 'Due date', type: 'date' },
          { key: 'bankId', label: 'Received into', type: 'select', options: bankOptions(db) },
          { key: 'purpose', label: 'Purpose', full: true },
        ]}
        columns={[
          { label: 'Lender', key: 'lender' }, { label: 'Date', key: 'date', render: (r: any) => friendlyWord(r.date) || showDate(r.date) }, { label: 'Due', key: 'dueDate', render: (r: any) => showDate(r.dueDate) },
          { label: 'Amount', num: true, sortBy: (l: any) => Number(l.amount) || 0, render: (l: any) => fmt(l.amount) },
          { label: 'Total due', num: true, sortBy: (l: any) => loanBalance(db, l).total, render: (l: any) => fmt(loanBalance(db, l).total) },
          { label: 'Repaid', num: true, sortBy: (l: any) => loanBalance(db, l).repaid, render: (l: any) => fmt(loanBalance(db, l).repaid) },
          { label: 'Balance', num: true, sortBy: (l: any) => loanBalance(db, l).balance, render: (l: any) => <strong>{fmt(loanBalance(db, l).balance)}</strong> },
        ]}
        extraActions={(l: any) => loanBalance(db, l).balance > 0 && <button data-act="money" className="btn sm primary" onClick={() => setPay(l)}>Repay</button>}
      />
      {pay && <PaymentModal title={`Repay ${pay.lender}`} kind="loan" partyId={pay.id} max={loanBalance(db, pay).balance} onClose={() => setPay(null)} />}
    </>
  );
}

export function CashBook() {
  const { db, fmt, update, user, syncCfg } = useStore();
  const [account, setAccount] = useState(CASH);
  const [from, setFrom] = useState(today().slice(0, 8) + '01');
  const [to, setTo] = useState(today());
  const bank = db.banks.find((b: any) => b.id === account);
  const older = useOlderHistory(db, syncCfg, from, ['sales', 'purchases', 'supplierReturns', 'expenses', 'payments', 'bankTx']);
  const book = useMemo(() => cashBook(db, account, from, to, older.db, dayOf), [db, older.db, account, from, to]);
  const { rows, opening } = book;
  // a bank account is checked against its statement: tick what the statement shows, type its closing balance
  const [statement, setStatement] = useState<any>('');
  const matched = useMemo(() => new Set<string>((db.bankMatches || []).map((m: any) => m.id)), [db.bankMatches]);
  const check = account === CASH ? null : reconcile(book, matched, account, statement);
  const tick = (e: any) => { const id = matchId(account, e); update((d: any) => { if (matched.has(id)) del(d, 'bankMatches', id); else put(d, 'bankMatches', { id, at: now(), by: user.name }); }); };
  return (
    <div className="page">
      <div className="page-head">
        <h1>Cash Book</h1>
        <div className="row gap">
          <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}>{db.banks.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <DateRange from={from} to={to} allowAll={false} onChange={(r: any) => { setFrom(r.from); setTo(r.to); }} />
          <ExportMenu>
          <PdfButton title={`Cash book · ${bank?.name || 'Cash at hand'}`} subtitle={`${showDate(from)} to ${showDate(to)} · opening ${fmt(opening)}`} data={() => [{ head: ['Date', 'Description', 'Type', 'Money in', 'Money out', 'Balance'], numeric: [3, 4, 5], body: rows.map((e) => [showDate(e.date), e.desc, e.kind, e.in ? fmt(e.in) : '', e.out ? fmt(e.out) : '', fmt(e.bal)]), foot: ['Totals', '', '', fmt(rows.reduce((a, e) => a + e.in, 0)), fmt(rows.reduce((a, e) => a + e.out, 0)), fmt(rows.length ? rows[rows.length - 1].bal : opening)] }]} />
          <button data-act="plain" className="btn ghost" title="Every account in this period, as debits and credits" onClick={() => downloadFile(`journal-${from}-${to}.csv`, toCSV(journal(older.db, from, to, dayOf)), 'text/csv')}>For the accountant</button>
          <button data-act="file" className="btn ghost" onClick={() => downloadFile('cash-book.csv', toCSV(rows.map(({ date, desc, kind, in: i, out, bal: b }) => ({ date, description: desc, type: kind, in: i, out, balance: b }))), 'text/csv')}><Download size={16} />CSV</button>
          </ExportMenu>
        </div>
      </div>
      {olderNote(older) && <p className="muted small" role="status">{olderNote(older)}</p>}
      {check && (
        <div className="card row gap wrap" data-testid="reconcile">
          <label className="field"><span>Balance on the bank statement ({showDate(to)})</span><MoneyInput value={statement} onChange={(v: any) => setStatement(v)} aria-label="Balance on the bank statement" /></label>
          <div className="grow">
            <strong>{check.difference == null ? 'Tick each line the statement shows, then type its closing balance' : Math.abs(check.difference) < 1 ? 'The account agrees with the statement' : `${fmt(Math.abs(check.difference))} ${check.difference > 0 ? 'more' : 'less'} on the statement than expected`}</strong><br />
            <small className="muted">{check.open} line{check.open === 1 ? '' : 's'} not ticked ({fmt(check.waiting)}) · expected on the statement {fmt(check.expected)}</small>
          </div>
        </div>
      )}
      <div className="card table-wrap">
        <DataTable id="cash-book" className="phone-rows" wrapClass="dt-inner" inHead rows={rows} rowKey={(e: any, i: any) => (e.ref && `${e.ref}|${e.in > 0 ? 'in' : 'out'}`) || `${e.date}|${e.desc}|${e.bal}|${i}`} csv={false} resetKey={[account, from, to].join('|')}
          caption={<>Opening balance <strong>{fmt(opening)}</strong></>} empty="No money in or out in this period"
          foot={(id: any, all: any, i: any) => (i === 0 ? <strong>Totals</strong> : id === 'in' ? <strong>{fmt(rows.reduce((a, e) => a + e.in, 0))}</strong> : id === 'out' ? <strong>{fmt(rows.reduce((a, e) => a + e.out, 0))}</strong> : id === 'bal' ? <strong>{fmt(rows.length ? rows[rows.length - 1].bal : opening)}</strong> : '')}
          columns={[
            { id: 'date', label: 'Date', key: 'date', render: (e: any) => friendlyWord(e.date) || showDate(e.date) },
            { id: 'desc', label: 'Description', key: 'desc' },
            { id: 'kind', label: 'Type', key: 'kind' },
            { id: 'in', label: 'Money in', num: true, className: 'text-ok', sortBy: (e: any) => e.in || 0, render: (e: any) => (e.in ? fmt(e.in) : '') },
            { id: 'out', label: 'Money out', num: true, className: 'text-danger', sortBy: (e: any) => e.out || 0, render: (e: any) => (e.out ? fmt(e.out) : '') },
            ...(check ? [{ id: 'seen', label: 'On statement', sortBy: (e: any) => matched.has(matchId(account, e)), render: (e: any) => <input type="checkbox" checked={matched.has(matchId(account, e))} onChange={() => tick(e)} aria-label={`On the statement: ${e.desc}`} /> }] : []),
            { id: 'bal', label: 'Balance', num: true, sortBy: (e: any) => e.bal, render: (e: any) => <strong>{fmt(e.bal)}</strong> },
          ]} />
      </div>
    </div>
  );
}
