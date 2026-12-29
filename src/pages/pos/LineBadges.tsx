// The till (src/pages/POS.tsx): what a cart line's badges say. SplitBadge: the batches a line will come from when it
// needs more than one (soonest expiry first, src/fefo.ts); the client's receipt still has one line. ClearanceBadge:
// the offer on short-dated stock (src/clearance.ts), which changes nothing until it is tapped.
import { useState } from 'react';
import { CalendarClock, Layers } from 'lucide-react';
import { Modal } from '../../ui.tsx';
import { useStore } from '../../store.tsx';
import { formatQty } from '../../money.ts';
import { useManagerApproval, useApprovalBox } from '../../components/ManagerApproval.tsx';

const month = (iso: any) => (iso ? `, exp ${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : '');

export function SplitBadge({ takes, name }: any) {
  const from = (takes || []).filter((t: any) => t.qty > 0);
  if (new Set(from.map((t: any) => t.batchId)).size < 2) return null;
  const text = from.map((t: any) => `${formatQty(t.qty)} from ${t.batch || 'stock without a batch'}${month(t.expiry)}`).join(' + ');
  return <span className="badge batch-split" data-testid="batch-split" title={`Give the client ${text}. The receipt shows one line.`} aria-label={`${name}: ${text}`}><Layers size={11} aria-hidden="true" /> {text}</span>;
}

export function ClearanceBadge({ line, offer, onGive, onRemove }: any) {
  if (line.clearance) return <span className="badge ok clearance" data-testid="clearance-given"><CalendarClock size={11} aria-hidden="true" /> Short-expiry offer −{line.clearance.pct}% <button type="button" className="link-btn small" onClick={(e) => { e.stopPropagation(); onRemove(line); }}>remove</button></span>;
  if (!offer) return null;
  const when = offer.days === 0 ? 'today' : `in ${offer.days} day${offer.days === 1 ? '' : 's'}`;
  if (!offer.all) return <span className="badge warn clearance" title="The offer is for a line that is all short-dated stock: lower the quantity to give it">{formatQty(offer.short)} expire {when}</span>;
  return <button type="button" className="badge warn clearance" data-testid="clearance-offer" title={`This stock expires ${when}. Tap to give ${offer.pct}% off this line; the price does not change by itself.`}
    onClick={(e) => { e.stopPropagation(); onGive(line, offer); }}><CalendarClock size={11} aria-hidden="true" /> Expires {when}: offer {offer.pct}% off?</button>;
}

/** Someone who may not change prices: a manager approves the offer with their PIN */
export function ClearanceApproval({ line, offer, onApproved, onClose }: any) {
  const { user } = useStore();
  const ap = useApprovalBox(useManagerApproval()(1), true);
  const [busy, setBusy] = useState(false);
  const submit = async (e: any) => {
    e.preventDefault();
    setBusy(true);
    const by = await ap.check();
    setBusy(false);
    if (ap.needed && !by) return;
    onApproved(line, offer, by || user.name);
  };
  return (
    <Modal title={`${offer.pct}% off ${line.name}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p>This stock expires in {offer.days} day{offer.days === 1 ? '' : 's'}. Your role can't change prices, so a manager approves the offer.</p>
        {ap.needed && ap.fields('Manager approval')}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="page" className="btn primary" disabled={busy || ap.blocked}>Give the offer</button></div>
      </form>
    </Modal>
  );
}
