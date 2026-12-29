// The till (src/pages/POS.tsx): the receipt after a sale (split out of POS.tsx in 1.42, review item 20)
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bike, Printer, Loader2, CheckCircle2, MessageCircle, MessageSquareText } from 'lucide-react';
import { useStore, useSyncState, normalizePhone } from '../../store.tsx';
import { keepsData } from '../../webpolicy.ts';
import { SPLIT } from '../../tenders.ts';
import { Modal, ReceiptPdfButton } from '../../ui.tsx';
import { toast } from '../../feedback.tsx';
import { cloudConfig, whatsappLink, sendSms } from '../../cloud.ts';
import { Receipt, receiptText, fiscalOf } from '../Sales.tsx';











/** After a sale (or a reprint, a proforma, a practice sale): the receipt, print, send, and a new sale */
export function SaleDone({ done, fmt, onClose, onPrint }: any) {
  const { db } = useStore(), navigate = useNavigate();
  return (
    <Modal title={done.training ? 'Training sale (not saved)' : done.proforma ? 'Proforma saved' : done.reprint ? 'Last receipt' : 'Sale complete ✓'} onClose={onClose}>
          {/* shown only here, after finalize() has recorded the sale */}
          {!done.proforma && (
            <div className="sale-success" aria-hidden="true">
              <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" /><path d="M15 27l7 7 15-16" /></svg>
              <strong className="num">{fmt(done.total)}</strong>
            </div>
          )}
          {/* a clear "done" moment (2026-11-18): what happened, and the two next steps, at the top */}
          {!done.proforma && !done.reprint && (
            <div className="sale-done-banner no-print" role="status">
              <CheckCircle2 size={22} aria-hidden="true" />
              <span className="grow"><strong>{done.training ? 'Practice sale done' : 'Sale complete'}</strong> · {done.training ? 'nothing was saved' : `Receipt ${done.number}`}{done.payment === 'Cash' && done.tendered > done.total ? <> · change <b className="num">{fmt(done.tendered - done.total)}</b></> : done.payment === SPLIT && done.tendered > done.paid ? <> · change <b className="num">{fmt(done.tendered - done.paid)}</b></> : null}</span>
              <button data-act="view" className="btn primary" onClick={() => onPrint(done)}><Printer size={16} />Print</button>
              <button data-act="go" className="btn ghost" autoFocus onClick={onClose}>New sale</button>
            </div>
          )}
          {!done.proforma && !done.reprint && !done.training && <SaleSaved />}
          <Receipt sale={done} />
          {!done.proforma && !done.training && <SendReceipt sale={done} />}
          <div className="form-actions no-print">
            {(done.proforma || done.reprint) && <button data-act="go" className="btn ghost" onClick={onClose}>New sale</button>}
            {db.settings.homeDeliveries === true && !done.proforma && !done.reprint && !done.training && <button data-act="go" className="btn ghost" onClick={() => { onClose(); navigate('/deliveries', { state: { saleId: done.id } }); }}><Bike size={16} />Deliver</button>}
            <ReceiptPdfButton sale={done} />
            {(done.proforma || done.reprint) && <button data-act="view" className="btn primary" onClick={() => onPrint(done)}><Printer size={16} />Print</button>}
          </div>
        </Modal>
  );
}

/** After a sale: send the receipt to the customer by WhatsApp (free) or SMS (if set up). */
function SendReceipt({ sale }: any) {
  const { db, fmt, syncCfg } = useStore();
  const saved = db.customers.find((c: any) => c.id === sale.customerId);
  const [phone, setPhone] = useState(saved?.whatsapp || saved?.phone || '');
  const [smsReady, setSmsReady] = useState(false);
  const [sent, setSent] = useState('');
  useEffect(() => { if (syncCfg?.url && navigator.onLine) cloudConfig(syncCfg).then((c) => setSmsReady(!!c.sms)).catch(() => {}); }, [syncCfg]);
  const text = receiptText(sale, db.settings, fmt, fiscalOf(db, sale));
  const wa = normalizePhone(phone);
  const sms = async () => {
    try { await sendSms(syncCfg, [wa], text); setSent('sms'); toast('Receipt sent by SMS'); } catch (e: any) { toast(e.message, 'error'); }
  };
  return (
    <div className="send-receipt no-print">
      <span className="muted small">Send the receipt to the customer</span>
      <div className="row gap wrap">
        <input className="grow" inputMode="tel" placeholder="Customer phone e.g. 0772 123 456" value={phone} onChange={(e) => setPhone(e.target.value)} style={{ minWidth: 180 }} />
        <a data-act="send" className={'btn sm ' + (wa.length >= 12 ? 'primary' : 'ghost disabled-link')} target="_blank" rel="noreferrer"
          href={wa.length >= 12 ? whatsappLink(wa, text) : undefined} onClick={() => wa.length >= 12 && setSent('wa')}><MessageCircle size={15} />WhatsApp</a>
        <button data-act="send" type="button" className="btn sm ghost" disabled={!smsReady || wa.length < 12} title={smsReady ? '' : 'SMS is not set up yet (Settings → Online & Mobile Money)'} onClick={sms}><MessageSquareText size={15} />SMS</button>
      </div>
      {sent && <span className="text-ok small">{sent === 'sms' ? '✓ Sent by SMS' : '✓ Opened WhatsApp with the receipt'}</span>}
    </div>
  );
}

/** Where the sale is now: saved on this device, waiting to reach the cloud, or synced. Other devices' stock only
 * changes once it has synced, so the till never implies more than it knows. */
function SaleSaved() {
  const { syncStatus, pending } = useSyncState();
  const st = syncStatus?.state;
  const offline = st === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const [text, tone] = st === 'off'
    ? ['Saved on this device. This device does not sync with the cloud.', 'ok']
    : pending > 0 || st === 'syncing' || offline || st === 'error'
      ? [`Saved on this device${keepsData() ? '' : ' (in this browser tab)'} · not synced yet${offline ? ' (offline)' : ''}. Other devices see this sale and its stock change once it syncs.`, 'warn']
      : ['Saved and synced to the cloud.', 'ok'];
  return (
    <p className={'sale-saved small ' + tone} role="status" data-testid="sale-saved">
      {tone === 'ok' ? <CheckCircle2 size={14} aria-hidden="true" /> : <Loader2 size={14} aria-hidden="true" />} {text}
    </p>
  );
}
