// The Cashier desk page: sales waiting to be paid, paid ones to hand over, and those sent back or run out
// (src/cashierdesk.ts, src/usedesk.ts). The payment itself is taken on the till, with the sale locked.
import '../styles/desk.css';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banknote, PackageCheck, Undo2, RotateCcw, Trash2, Pencil } from 'lucide-react';
import { useStore } from '../store.tsx';
import { useDesk, useDeskActions } from '../usedesk.ts';
import { asToken, takenBy } from '../cashierdesk.ts';
import { asSlipCode, slipCode, ageText } from '../drafts.ts';
import { DeskReport } from '../components/DeskReport.tsx';
import { Tabs } from '../ui.tsx';
import { ask, askText, toast } from '../feedback.tsx';

export default function CashierDesk() {
  const { user, fmt, can } = useStore();
  const desk = useDesk(), act = useDeskActions(), navigate = useNavigate();
  const [q, setQ] = useState('');
  const mayPay = can('pos.pay'), mayReport = can('reports') || can('approve');
  const [tab, setTab] = useState('desk');
  if (!desk.on) return <div className="page"><div className="card empty-card"><p className="muted">The cashier desk is off at this branch. An administrator switches it on in Settings.</p></div></div>;
  const tillOf = (t: any) => (t.mode === 'wholesale' ? '/pos/wholesale' : '/pos');
  const pay = (t: any) => navigate(tillOf(t), { state: { deskToken: t.id } });
  const back = async (t: any) => { const why = await askText({ title: `Send ${t.token} back?`, message: `${t.userName} can then change it or cancel it. Say why, e.g. "customer wants fewer tablets".`, confirmText: 'Send back', minLength: 0 }); if (why != null && await act.sendBack(t, why)) toast(`${t.token} sent back to ${t.userName}`); };
  const reopen = async (t: any) => { if (await act.remove(t, true)) navigate(tillOf(t), { state: { deskEdit: t } }); };
  const cancel = async (t: any) => { if (await ask({ title: `Cancel ${t.token}?`, message: `${t.count} item(s), ${fmt(t.total)}. The stock kept for it is released.`, confirmText: 'Cancel token', cancelText: 'Keep it', danger: true })) act.remove(t, false); };
  const find = (e: any) => {
    e.preventDefault();
    const code = asSlipCode(q), tok = asToken(q), is = (t: any) => (code ? slipCode(t.id) === code : t.token === tok);
    setQ('');
    const w = desk.waiting.find(is), p = desk.paid.find((x: any) => is(x.token));
    if (p) return p.sale && act.handOver(p);
    if (w) return mayPay ? pay(w) : toast(`${w.token} is still waiting at the cashier`, 'warn');
    if ([...desk.expired, ...desk.returned].some(is)) return toast('That token ran out or was sent back. The dispenser must send it again.', 'warn');
    return toast('No token like that is open here', 'warn');
  };
  const Row = ({ t, sale, children }: any) => (
    <div className="desk-row" data-token={t.token}>
      <strong className="desk-no">{t.token}</strong>
      <span className="grow"><strong className="num">{fmt(sale ? sale.total : t.total)}</strong> · {t.count} item{t.count === 1 ? '' : 's'}{t.customerName ? ` · ${t.customerName}` : ''}<br />
        <small className="muted">{t.userName} · {ageText({ startedAt: t.sentAt })}{sale ? ` · ${sale.number}, paid to ${sale.cashier}` : ''}{t.returnedBy ? ` · sent back by ${t.returnedBy}${t.returnedWhy ? `: ${t.returnedWhy}` : ''}` : ''}{!sale && takenBy(t, user) ? ` · ${takenBy(t, user)} is taking the payment` : ''}</small></span>
      <span className="row gap wrap">{children}</span>
    </div>
  );
  const own = (t: any) => (t.userId === user.id || can('approve')) && (
    <><button data-act="change" className="btn sm ghost" onClick={() => reopen(t)}><Pencil size={14} />Change</button><button data-act="plain" className="btn sm ghost" onClick={() => cancel(t)}><Trash2 size={14} />Cancel</button></>);
  const Section = ({ title, empty, rows, children }: any) => (rows.length || empty) ? <section className="card desk-card"><h3>{title} {rows.length > 0 && <span className="badge">{rows.length}</span>}</h3>{rows.length ? children : <p className="muted">{empty}</p>}</section> : null;
  const waiting = (
    <Section title="Waiting to pay" rows={desk.waiting} empty="Nobody is waiting to pay.">
      {desk.waiting.map((t: any) => <Row key={t.id} t={t}>{mayPay && <><button data-act="money" className="btn sm primary" disabled={!!takenBy(t, user)} onClick={() => pay(t)}><Banknote size={14} />Take payment</button><button data-act="send" className="btn sm ghost" onClick={() => back(t)}><Undo2 size={14} />Send back</button></>}{own(t)}</Row>)}
    </Section>);
  const paid = (
    <Section title="Paid: hand over the medicine" rows={desk.paid} empty={mayPay ? '' : 'Nothing to hand over yet.'}>
      {desk.paid.map((x: any) => <Row key={x.token.id} t={x.token} sale={x.sale}><span className="badge ok">PAID</span><button data-act="go" className="btn sm primary" onClick={() => act.handOver(x)}><PackageCheck size={14} />Hand over</button></Row>)}
    </Section>);
  return (
    <div className="page stack desk-page">
      <div className="page-head"><div><h1>Cashier Desk</h1><div className="sub">Sales waiting to be paid, and paid ones to hand over</div></div></div>
      {mayReport && <Tabs tabs={[['desk', 'Desk'], ['report', 'Report']]} value={tab} onChange={setTab} />}
      {tab === 'report' && mayReport ? <DeskReport /> : <>
      <form className="card row gap" onSubmit={find}>
        <input className="grow" aria-label="Token number" placeholder="Token (A12) or scan the slip" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <button data-act="view" className="btn primary">Open</button>
      </form>
      {mayPay ? <>{waiting}{paid}</> : <>{paid}{waiting}</>}
      <Section title="Sent back by the cashier" rows={desk.returned}>{desk.returned.map((t: any) => <Row key={t.id} t={t}><button data-act="send" className="btn sm ghost" onClick={() => act.sendAgain(t)}><RotateCcw size={14} />Send again</button>{own(t)}</Row>)}</Section>
      <Section title="Not paid in time (stock released)" rows={desk.expired}>{desk.expired.map((t: any) => <Row key={t.id} t={t}><button data-act="send" className="btn sm ghost" onClick={() => act.sendAgain(t)}><RotateCcw size={14} />Send again</button>{own(t)}</Row>)}</Section>
      </>}
    </div>
  );
}
