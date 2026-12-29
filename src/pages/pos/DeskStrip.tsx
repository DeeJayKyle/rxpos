// The cashier desk on the till: whoever may accept payments sees the tokens waiting; a dispenser sees their own that
// are paid (tap to hand over) and how many still wait. Also the token slip and the manager's approval.
import '../../styles/desk.css';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, PackageCheck, Undo2, Printer, Ticket } from 'lucide-react';
import { useStore } from '../../store.tsx';
import { Modal } from '../../ui.tsx';
import { Barcode } from '../../barcode.tsx';
import { slipCode } from '../../drafts.ts';
import { showDateTime } from '../../showdate.ts';
import { useManagerApproval, useApprovalBox } from '../../components/ManagerApproval.tsx';
import { useDeskActions } from '../../usedesk.ts';

export function DeskStrip({ desk, mayPay, open, onOpen, onBack }: any) {
  const { user, fmt } = useStore();
  const { handOver } = useDeskActions();
  if (open) return (
    <div className="notice info-notice desk-open" role="status"><Ticket size={16} aria-hidden="true" />
      <span className="grow">Token <strong>{open.token}</strong> from {open.userName}. Take the payment; the medicines and prices are locked.</span>
      <button data-act="send" type="button" className="btn sm ghost" onClick={onBack}><Undo2 size={14} />Send back</button></div>
  );
  const paid = desk.paid.filter((x: any) => x.token.userId === user.id);
  const mine = desk.waiting.filter((t: any) => t.userId === user.id).length;
  const back = desk.returned.filter((t: any) => t.userId === user.id);
  if (!paid.length && !back.length && !(mayPay ? desk.waiting.length : mine)) return null;
  return (
    <div className="desk-strip" role="group" aria-label="Cashier desk">
      {paid.slice(0, 6).map((x: any) => <button key={x.token.id} type="button" className="chip desk-paid" onClick={() => handOver(x)}><PackageCheck size={14} />{x.token.token} PAID · hand over</button>)}
      {back.map((t: any) => <Link key={t.id} to="/cashier" className="chip desk-back" title={t.returnedWhy || ''}><Undo2 size={14} />{t.token} sent back{t.returnedWhy ? `: ${t.returnedWhy}` : ''}</Link>)}
      {mayPay && desk.waiting.slice(0, 6).map((t: any) => <button key={t.id} type="button" className="chip desk-wait" onClick={() => onOpen(t)}><Banknote size={14} />{t.token} · {fmt(t.total)}</button>)}
      <Link className="link-btn small" to="/cashier">{mayPay && desk.waiting.length ? `${desk.waiting.length} waiting to pay` : mine ? `${mine} waiting at the cashier` : 'Cashier desk'}</Link>
    </div>
  );
}

/** The token for the customer: a big number to read out, and a slip with a barcode the cashier can scan */
export function TokenSlip({ token, onClose }: any) {
  const { db, fmt } = useStore();
  return (
    <Modal title={<><Ticket size={18} /> Token {token.token}</>} onClose={onClose}>
      <p className="muted small">Tell the customer the number, or print the slip. They pay at the cashier; you see it turn PAID, then hand the medicine over. The stock is kept for them until {showDateTime(token.expiresAt)}.</p>
      <div className={'receipt sale-slip print-area paper-' + (db.settings.paperWidth || 80)}>
        <strong>{db.settings.name}</strong>
        <div className="desk-token" data-testid="desk-token">{token.token}</div>
        <div className="small">Pay at the cashier · {showDateTime(token.sentAt)}</div>
        <table className="compact"><tbody>{token.data.cart.map((l: any) => <tr key={l.id}><td>{l.name}</td><td className="num">× {l.qty}</td><td className="num">{fmt(l.price * l.qty)}</td></tr>)}</tbody></table>
        <div className="row between"><strong>To pay</strong><strong>{fmt(token.total)}</strong></div>
        <Barcode value={slipCode(token.id)} height={36} />
        <div className="small">Not a receipt · dispensed by {token.userName}</div>
      </div>
      <div className="form-actions"><button data-act="view" className="btn ghost" onClick={() => window.print()}><Printer size={16} />Print slip</button><button data-act="go" className="btn primary" autoFocus onClick={onClose}>Next customer</button></div>
    </Modal>
  );
}

/** The cashier is away: a manager lets this one payment be taken here, with their PIN or password */
export function PayApproval({ onApproved, onClose }: any) {
  const ap = useApprovalBox(useManagerApproval()(1), true);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Take this payment here" onClose={onClose}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        const by = await ap.check();
        setBusy(false);
        if (by) onApproved({ by, byId: ap.approverId });
      }}>
        <p>Payments go to the cashier. If the cashier is away, a manager can approve this one sale. The money goes in your drawer and counts in your shift.</p>
        {ap.fields('Manager approval')}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary" disabled={busy || ap.blocked}>Approve</button></div>
      </form>
    </Modal>
  );
}
