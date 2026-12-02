// Customers, suppliers, purchases, expenses, shifts, reports, audit log and this device (matrix C1, C2, B7, D1, A18,
// D5, E7, E11).
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import { toMinor, type Minor } from '../../domain/money.ts';
import { Badge, Dialog, Empty, Loading, Notice, PageHead, dateText, dateTimeText, timeText, useAction, useCan, useMoney, useSession } from '../kit.tsx';

export function Customers() {
  const fmt = useMoney();
  const { data } = useQuery('customers');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHead title="Customers" lead="Regular clients, what they owe and their allergies."><button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> Add a client</button></PageHead>
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Name</th><th>Phone</th><th>Allergies</th><th className="num">Visits</th><th className="num">Spent</th><th className="num">Owes</th><th>Last visit</th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td>{c.phone}</td><td>{c.allergies ? <Badge tone="danger">{c.allergies}</Badge> : ''}</td><td className="num">{c.visits}</td>
              <td className="num">{fmt(c.spent)}</td><td className="num">{c.owed > 0 ? <Badge tone="warn">{fmt(c.owed)}</Badge> : '—'}</td><td>{dateText(c.last)}</td></tr>
          ))}</tbody>
        </table>{!data.length && <Empty>No clients yet.</Empty>}</div>
      )}
      {adding && <PartyDialog t="customers" onClose={() => setAdding(false)} />}
    </>
  );
}

export function Suppliers() {
  const fmt = useMoney();
  const { data } = useQuery('suppliers');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHead title="Suppliers" lead="Who delivers, how much was bought and what is still owed."><button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> Add a supplier</button></PageHead>
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Name</th><th>Phone</th><th className="num">Deliveries</th><th className="num">Bought</th><th className="num">We owe</th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td>{c.phone}</td><td className="num">{c.deliveries}</td><td className="num">{fmt(c.bought)}</td><td className="num">{c.owed > 0 ? <Badge tone="warn">{fmt(c.owed)}</Badge> : '—'}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {adding && <PartyDialog t="suppliers" onClose={() => setAdding(false)} />}
    </>
  );
}

function PartyDialog({ t, onClose }: { t: 'customers' | 'suppliers'; onClose: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [allergies, setAllergies] = useState('');
  const { run, busy } = useAction();
  const save = async () => {
    const r = await run(() => call('saveParty', t, { name, phone, ...(t === 'customers' ? { allergies } : {}) }), (x) => `${String(x['name'])} saved`);
    if (r) onClose();
  };
  return (
    <Dialog title={t === 'customers' ? 'Add a client' : 'Add a supplier'} onClose={onClose}>
      <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} data-autofocus="" /></label>
      <label className="field"><span>Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></label>
      {t === 'customers' && <label className="field"><span>Allergies (shown at every sale)</span><input value={allergies} onChange={(e) => setAllergies(e.target.value)} /></label>}
      <div className="row-end"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !name.trim()} onClick={() => void save()}>Save</button></div>
    </Dialog>
  );
}

export function Purchases() {
  const fmt = useMoney();
  const { data } = useQuery('purchases');
  return (
    <>
      <PageHead title="Purchase History" lead="Every delivery received at this branch." />
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Date</th><th>Number</th><th>Supplier</th><th>Invoice</th><th className="num">Lines</th><th className="num">Total</th><th className="num">Paid</th><th>Received by</th></tr></thead>
          <tbody>{data.map((p) => (
            <tr key={p.id}><td>{dateText(p.date)}</td><td>{p.number}</td><td>{p.supplier}</td><td>{p.invoice}</td><td className="num">{p.lines}</td><td className="num">{fmt(p.total)}</td>
              <td className="num">{p.paid < p.total ? <Badge tone="warn">{fmt(p.paid)}</Badge> : fmt(p.paid)}</td><td>{p.by}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}

const EXPENSE_CATS = ['Rent', 'Utilities', 'Salaries', 'Transport', 'Cleaning', 'Repairs', 'Licences', 'Stationery', 'Other'];
export function Expenses() {
  const s = useSession();
  const fmt = useMoney();
  const [month, setMonth] = useState(s.today.slice(0, 7));
  const { data } = useQuery('expenses', month);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHead title="Expenses" lead="Money spent running the pharmacy."><button className="primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> Record an expense</button></PageHead>
      <div className="filters"><label>Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label></div>
      {!data ? <Loading /> : (
        <>
          <p className="muted">{data.length} expenses · {fmt(data.reduce((a, e) => a + e.amount, 0), true)}</p>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Paid by</th><th>Recorded by</th><th className="num">Amount</th></tr></thead>
            <tbody>{data.map((e) => <tr key={e.id}><td>{dateText(e.date)}</td><td>{e.category}</td><td>{e.description}</td><td>{e.method}</td><td>{e.by}</td><td className="num">{fmt(e.amount)}</td></tr>)}</tbody>
          </table>{!data.length && <Empty>No expenses this month.</Empty>}</div>
        </>
      )}
      {adding && <ExpenseDialog onClose={() => setAdding(false)} />}
    </>
  );
}
function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const s = useSession();
  const [category, setCategory] = useState('Transport');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'Cash' | 'Bank' | 'Mobile Money'>('Cash');
  const { run, busy } = useAction();
  const save = async () => {
    const r = await run(() => call('addExpense', { date: `${s.today}T12:00:00.000Z`, category, description, amount: toMinor(Number(amount) || 0, s.decimals), method }), () => 'Expense recorded');
    if (r) onClose();
  };
  return (
    <Dialog title="Record an expense" onClose={onClose}>
      <label className="field"><span>Category</span><select value={category} onChange={(e) => setCategory(e.target.value)}>{EXPENSE_CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="field"><span>What for</span><input value={description} onChange={(e) => setDescription(e.target.value)} data-autofocus="" /></label>
      <label className="field"><span>Amount</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="field"><span>Paid by</span><select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option>Cash</option><option>Mobile Money</option><option>Bank</option></select></label>
      <div className="row-end"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !description || !amount} onClick={() => void save()}>Save</button></div>
    </Dialog>
  );
}

export function Shifts() {
  const s = useSession();
  const fmt = useMoney();
  const { data } = useQuery('shifts');
  const [amount, setAmount] = useState('');
  const { run, busy } = useAction();
  if (!data) return <Loading />;
  const open = data.open;
  const m = (v: string) => toMinor(Number(v) || 0, s.decimals) as Minor;
  return (
    <>
      <PageHead title="Shifts & Cash-up" lead="Open a shift with the float in the drawer; at the end, count the cash and the difference is recorded." />
      <div className="panel form narrow">
        {open ? (
          <>
            <p>Your shift opened at <b>{timeText(open.openedAt)}</b> with a float of <b>{fmt(open.float)}</b>.</p>
            <p className="big small-big">Expected in the drawer: {fmt(open.expected, true)}</p>
            <p className="muted">Float, plus cash sales, less cash returns and cash expenses you recorded in this shift.</p>
            <label className="field"><span>Cash counted</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            {amount && <Notice tone={Number(amount) === open.expected ? 'ok' : 'warn'}>{Number(amount) === open.expected ? 'The drawer matches.' : `Difference: ${fmt(Number(amount) - open.expected)}`}</Notice>}
            <button className="primary" disabled={busy || !amount} onClick={() => void run(() => call('closeShift', m(amount)), () => 'Shift closed').then(() => setAmount(''))}>Close my shift</button>
          </>
        ) : (
          <>
            <p>You have no open shift.</p>
            <label className="field"><span>Float in the drawer</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <button className="primary" disabled={busy} onClick={() => void run(() => call('openShift', m(amount)), () => 'Shift opened').then(() => setAmount(''))}>Open my shift</button>
          </>
        )}
      </div>
      <h3>Recent shifts</h3>
      <div className="tbl-wrap"><table className="tbl compact">
        <thead><tr><th>Who</th><th>Opened</th><th>Closed</th><th className="num">Float</th><th className="num">Expected</th><th className="num">Counted</th><th className="num">Difference</th></tr></thead>
        <tbody>{data.list.map((x) => (
          <tr key={x.id}><td>{x.user}</td><td>{dateTimeText(x.openedAt)}</td><td>{x.closedAt ? dateTimeText(x.closedAt) : <Badge tone="info">Open</Badge>}</td><td className="num">{fmt(x.float)}</td>
            <td className="num">{x.expected === null ? '' : fmt(x.expected)}</td><td className="num">{x.counted === null ? '' : fmt(x.counted)}</td>
            <td className="num">{x.variance === null ? '' : x.variance === 0 ? <Badge tone="ok">Matches</Badge> : <Badge tone="warn">{fmt(x.variance)}</Badge>}</td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

export function Reports() {
  const s = useSession();
  const can = useCan();
  const fmt = useMoney();
  const [from, setFrom] = useState(s.today.slice(0, 8) + '01');
  const [to, setTo] = useState(s.today);
  const { data } = useQuery('report', from, to);
  return (
    <>
      <PageHead title="Reports" lead="Sales, profit and spending for any dates, from this device’s data." />
      <div className="filters">
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="seg" role="group" aria-label="Quick dates">
          <button onClick={() => { setFrom(s.today); setTo(s.today); }}>Today</button>
          <button onClick={() => { const d = new Date(Date.parse(s.today) - 6 * 864e5).toISOString().slice(0, 10); setFrom(d); setTo(s.today); }}>7 days</button>
          <button onClick={() => { const x = new Date(s.today + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() - 1); const a = x.toISOString().slice(0, 8) + '01'; const b = new Date(Date.parse(s.today.slice(0, 8) + '01') - 864e5).toISOString().slice(0, 10); setFrom(a); setTo(b); }}>Last month</button>
        </div>
      </div>
      {!data ? <Loading /> : (
        <div className="bento">
          <Fig title="Sales (net of returns)" v={fmt(data.total, true)} sub={`${data.receipts} receipts · ${data.returns} returns`} />
          <Fig title="Discounts given" v={fmt(data.discount)} />
          {can('reports') && <Fig title="Gross profit" v={fmt(data.profit)} sub={data.total ? `${Math.round((data.profit / data.total) * 100)}% of sales` : ''} />}
          {can('reports') && <Fig title="Net after expenses" v={fmt(data.net)} sub={`Expenses ${fmt(data.expenses)}`} tone={data.net < 0 ? 'danger' : 'ok'} />}
          <section className="tile wide2"><h2>By payment</h2>
            <table className="tbl compact"><tbody>{data.byPayment.map((p) => <tr key={p.method}><td>{p.method}</td><td className="num">{fmt(p.amount)}</td><td className="bar-cell"><span style={{ width: `${(p.amount / Math.max(1, data.total)) * 100}%` }} /></td></tr>)}</tbody></table>
          </section>
          <section className="tile wide2"><h2>Expenses by category</h2>
            <table className="tbl compact"><tbody>{data.byExpense.map((p) => <tr key={p.category}><td>{p.category}</td><td className="num">{fmt(p.amount)}</td></tr>)}</tbody></table>
            {!data.byExpense.length && <p className="muted">No expenses.</p>}
          </section>
        </div>
      )}
    </>
  );
}
const Fig = ({ title, v, sub, tone }: { title: string; v: string; sub?: string; tone?: 'ok' | 'danger' }) => (
  <section className={'tile' + (tone ? ' t-' + tone : '')}><h2>{title}</h2><p className="big small-big">{v}</p>{sub && <p className="muted">{sub}</p>}</section>
);

export function Audit() {
  const { data } = useQuery('audit', 300);
  return (
    <>
      <PageHead title="Audit Log" lead="Who did what, newest first. Entries can never be changed or deleted." />
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl compact">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
          <tbody>{data.map((a) => <tr key={a.id}><td>{dateTimeText(a.date)}</td><td>{a.user}</td><td>{a.action}</td><td>{a.details}</td></tr>)}</tbody>
        </table></div>
      )}
    </>
  );
}

export function Device({ durable, onReset }: { durable: boolean; onReset: () => void }) {
  const s = useSession();
  const { data: st } = useQuery('status');
  const { data: refused } = useQuery('refused');
  return (
    <>
      <PageHead title="This Device & Updates" lead="What is stored here, what waits for the cloud, and anything the cloud refused." />
      <div className="bento">
        <section className="tile"><h2>Pharmacy on this device</h2><p className="big small-big">{s.pharmacy}</p><p className="muted">Till {s.till} · {s.demo ? 'demo, not connected to any cloud' : 'connected'}</p></section>
        <section className="tile"><h2>Storage</h2><p className="big small-big">{durable ? 'Kept' : 'Memory only'}</p><p className="muted">{durable ? 'Saved in the app’s private storage: survives restarts.' : 'This browser has no private storage: nothing is kept after closing.'}</p></section>
        <section className="tile"><h2>Waiting for the cloud</h2><p className="big small-big">{st?.waiting ?? '…'}</p><p className="muted">{s.demo ? 'The demo never sends anything.' : 'Sent when online, in order, never split.'}</p></section>
        <section className="tile"><h2>Refused by the cloud</h2><p className="big small-big">{st?.refused ?? '…'}</p><p className="muted">Kept here for a manager to review; never lost.</p></section>
      </div>
      <h3>Refused changes</h3>
      {refused?.length ? (
        <table className="tbl compact"><thead><tr><th>What</th><th>Record</th><th>Made</th><th>Refused</th></tr></thead>
          <tbody>{refused.map((r) => <tr key={r.op}><td>{r.t}{r.deleted ? ' (delete)' : ''}</td><td>{r.id}</td><td>{dateTimeText(r.at)}</td><td>{dateTimeText(r.refused_at)}</td></tr>)}</tbody></table>
      ) : <p className="muted">None.</p>}
      <BackupPanel lastBackup={st?.lastBackup ?? null} />
      {s.demo && (
        <>
          <h3>Demo pharmacy</h3>
          <p className="muted">All names, medicines and sales here are made up. Starting again deletes the demo’s file on this device only.</p>
          <button className="ghost" onClick={onReset}>Start the demo again</button>
        </>
      )}
    </>
  );
}

function BackupPanel({ lastBackup }: { lastBackup: string | null }) {
  const can = useCan();
  const [phrase, setPhrase] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [rphrase, setRphrase] = useState('');
  const { run, busy } = useAction();
  const download = async () => {
    const r = await run(() => call('backup', phrase), () => 'Backup made: keep the file and its passphrase apart');
    if (!r) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([r.text], { type: 'application/json' }));
    a.download = r.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setPhrase('');
  };
  const restore = async () => {
    if (!file) return;
    const text = await file.text();
    await run(() => call('restore', text, rphrase || undefined), (r) => `Restored ${r.records} records`);
  };
  return (
    <>
      <h3>Backup</h3>
      <div className="panel form narrow">
        <p className="muted">{lastBackup ? `Last backup from this device: ${dateTimeText(lastBackup)}.` : 'No backup made on this device yet.'} The file holds the whole pharmacy and is sealed with your passphrase: without it nobody can read the file, including you.</p>
        {can('reports', 'settings.manage') ? (
          <>
            <label className="field"><span>Passphrase (at least 10 characters)</span><input type="password" autoComplete="new-password" value={phrase} onChange={(e) => setPhrase(e.target.value)} /></label>
            <button className="primary" disabled={busy || phrase.length < 10} onClick={() => void download()}>Download a sealed backup</button>
          </>
        ) : <p>Ask a manager to take a backup.</p>}
      </div>
      <h3>Restore</h3>
      <div className="panel form narrow">
        <p className="muted">A backup is restored only onto an empty device, so two pharmacies are never mixed. A backup from the current RxPOS app can be read too.</p>
        <label className="field"><span>Backup file</span><input type="file" accept=".rxbackup,.json,application/json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <label className="field"><span>Its passphrase (if it is sealed)</span><input type="password" autoComplete="off" value={rphrase} onChange={(e) => setRphrase(e.target.value)} /></label>
        <button className="ghost" disabled={busy || !file} onClick={() => void restore()}>Restore</button>
      </div>
    </>
  );
}
