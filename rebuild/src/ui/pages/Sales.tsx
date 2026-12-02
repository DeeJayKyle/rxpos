// Sales history, a receipt, and returns (matrix A16, A15). A return makes a credit note (ops.returnSale, the live
// app's rules): stock goes back to the batches it came from, the money is the returned share.
import { useState } from 'react';
import { Undo2, Printer } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import { toMicro } from '../../domain/money.ts';
import { Badge, Dialog, Empty, Loading, Notice, PageHead, dateText, timeText, qty as q, useAction, useCan, useMoney, useSession } from '../kit.tsx';
import { Receipt } from './POS.tsx';

export function Sales({ openId }: { openId?: string }) {
  const s = useSession();
  const fmt = useMoney();
  const [from, setFrom] = useState(s.today);
  const [to, setTo] = useState(s.today);
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<string | null>(openId ?? null);
  const { data, error } = useQuery('sales', { from, to, q: find });
  const total = data?.reduce((a, x) => a + x.total, 0) ?? 0;
  return (
    <>
      <PageHead title="Sales History" lead="Receipts and credit notes at this branch. Open one to see it, print it again or take a return." />
      <div className="filters">
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="grow">Find <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Receipt number, client or cashier" /></label>
      </div>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data ? <Loading /> : (
        <>
          <p className="muted">{data.length} records · net {fmt(total, true)}</p>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Date</th><th>Receipt</th><th>Client</th><th>Cashier</th><th>Paid by</th><th className="num">Total</th></tr></thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id} className="click" onClick={() => setOpen(r.id)}>
                    <td>{dateText(r.date)} {timeText(r.date)}</td>
                    <td><button className="link" onClick={() => setOpen(r.id)}>{r.number}</button> {r.isReturn && <Badge tone="warn">Return of {r.returnOfNumber}</Badge>}{r.total > r.paid && !r.isReturn && <Badge tone="info">On account</Badge>}</td>
                    <td>{r.customer}</td><td>{r.cashier}</td><td>{r.payment}</td><td className="num">{fmt(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.length && <Empty>No sales in these dates.</Empty>}
          </div>
        </>
      )}
      {open && <SaleDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function SaleDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useCan();
  const fmt = useMoney();
  const { data } = useQuery('sale', id);
  const [returning, setReturning] = useState(false);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [reason, setReason] = useState('');
  const { run, busy } = useAction();
  if (!data) return <Dialog title="Receipt" onClose={onClose}><Loading /></Dialog>;
  const canReturn = can('sales.refund', 'sales.edit') && !data.sale['returnOf'] && data.left.some((l) => l.left > 0);
  const save = async () => {
    const lines = Object.entries(picks).map(([line, v]) => ({ line: Number(line), qty: toMicro(Number(v) || 0) })).filter((l) => l.qty > 0);
    const r = await run(() => call('returnSale', id, lines, reason), (x) => `${String(x['number'])}: returned and put back into stock`);
    if (r) { setReturning(false); setPicks({}); setReason(''); }
  };
  return (
    <Dialog title={String(data.sale['number'])} onClose={onClose} wide>
      <div className="split">
        <Receipt sale={data.sale} settings={data.settings} />
        <div>
          {data.returns.length > 0 && (
            <><h3>Returns</h3><ul className="plain">{data.returns.map((r) => <li key={r.id}>{r.number} · {dateText(r.date)} · {fmt(r.total)}</li>)}</ul></>
          )}
          {!returning && (
            <div className="row-start no-print">
              <button className="ghost" onClick={() => print()}><Printer size={16} aria-hidden /> Print again</button>
              {canReturn && <button className="ghost" onClick={() => setReturning(true)}><Undo2 size={16} aria-hidden /> Return items</button>}
            </div>
          )}
          {returning && (
            <div className="form">
              <h3>What is coming back?</h3>
              <table className="tbl compact">
                <thead><tr><th>Medicine</th><th className="num">Sold</th><th className="num">Can return</th><th>Return</th></tr></thead>
                <tbody>{data.left.map((l) => (
                  <tr key={l.line}><td>{l.name}</td><td className="num">{q(l.sold)}</td><td className="num">{q(l.left)}</td>
                    <td><input className="qty" inputMode="decimal" disabled={!l.left} value={picks[l.line] ?? ''} onChange={(e) => setPicks({ ...picks, [l.line]: e.target.value })} aria-label={`Return how many ${l.name}`} placeholder="0" /></td></tr>
                ))}</tbody>
              </table>
              <label className="field"><span>Reason (kept in the audit log)</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong strength, unopened" /></label>
              <div className="row-start">
                <button className="primary" disabled={busy} onClick={() => void save()}>Record the return</button>
                <button className="ghost" onClick={() => setReturning(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
