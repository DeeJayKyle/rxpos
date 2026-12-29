// The till (src/pages/POS.tsx): the Mobile Money payment window (split out of POS.tsx in 1.42, review item 20)
import { AlertTriangle, Smartphone, Loader2, RefreshCw, CheckCircle2 } from 'lucide-react';
import { normalizePhone } from '../../store.tsx';
import { Modal } from '../../ui.tsx';
import { ask } from '../../feedback.tsx';
import { guessNetwork } from '../../cloud.ts';












/** Mobile Money: send a payment request to the customer's phone, or record the transaction ID they already have */
export function MomoPay({ momo, setMomo, due, fmt, payCfg, syncCfg, pollRef, sendMomo, verifyMomo, finalize, linkPayment }: any) {
  return (
    <Modal title={<><Smartphone size={18} /> Mobile Money – {fmt(due)}</>} onClose={async () => {
          if (momo.stage === 'unsaved' && !(await ask({ title: 'The customer has already paid', message: `Payment ${momo.paid.ref || momo.paid.txid} was received but the sale is not saved. Close without saving it?`, confirmText: 'Close', danger: true }))) return;
          pollRef.current++; setMomo(null);
        }}>
          {momo.stage === 'unsaved' ? (
            <div className="cart-empty">
              <AlertTriangle size={40} className="text-danger" aria-hidden="true" />
              <strong>Payment received, but the sale was not saved</strong>
              <span className="muted">Reference {momo.paid.ref}{momo.paid.txid ? ` · transaction ${momo.paid.txid}` : ''}. Do not charge the customer again.</span>
              <button data-act="change" className="btn primary" onClick={async () => { const saved = await finalize({ id: momo.saleId, momo: momo.paid }); if (saved) linkPayment({ provider: momo.paid.provider, ref: momo.paid.ref, saleId: saved.id, saleNumber: saved.number }); }}>Retry saving this sale</button>
            </div>
          ) : momo.stage === 'waiting' ? (
            <div className="cart-empty">
              <Loader2 size={40} className="spin" />
              <strong>Waiting for the customer to approve on their phone…</strong>
              <span className="muted">They should see a prompt to enter their {momo.network === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} PIN.</span>
              {momo.checked && <span className="muted small" role="status">{momo.checked}</span>}
              {momo.ref && <button data-act="money" className="btn primary" disabled={momo.checking} onClick={verifyMomo}>{momo.checking ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}Verify payment now</button>}
              <button data-act="plain" className="btn ghost" onClick={() => { pollRef.current++; setMomo((m: any) => ({ ...m, stage: 'enter' })); }}>Cancel</button>
            </div>
          ) : momo.stage === 'paid' ? (
            <div className="cart-empty"><CheckCircle2 size={44} className="text-ok" /><strong>Payment received</strong></div>
          ) : (
            <div className="stack">
              <div className="form-grid">
                <label className="field"><span>Customer’s mobile money number</span>
                  <input autoFocus inputMode="tel" placeholder="07XX XXX XXX" value={momo.phone}
                    onChange={(e) => setMomo({ ...momo, phone: e.target.value, network: guessNetwork(normalizePhone(e.target.value)) })} /></label>
                <label className="field"><span>Network</span>
                  <select value={momo.network} onChange={(e) => setMomo({ ...momo, network: e.target.value })}>
                    <option value="mtn">MTN MoMo</option><option value="airtel">Airtel Money</option>
                  </select></label>
              </div>
              {momo.error && <div className="error">{momo.error}</div>}
              {momo.ref && momo.sent && <div className="notice info-notice">
                <span className="grow">{momo.checked || 'The last request may still be approved. Check it before asking the customer to pay again.'}</span>
                <button data-act="money" type="button" className="btn sm" disabled={momo.checking} onClick={verifyMomo}>{momo.checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}Verify payment now</button>
              </div>}
              {payCfg && !payCfg[momo.network] ? (
                // This network isn't connected on the cloud (e.g. Airtel): go straight to recording the customer's transaction ID
                <div className="notice info-notice">
                  {momo.network === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} isn't connected for automatic requests. Ask the customer to pay to your merchant number, then enter the transaction ID from their SMS below.
                </div>
              ) : (
                <button data-act="money" className="btn primary big" onClick={sendMomo} disabled={!syncCfg.url || !navigator.onLine}><Smartphone size={18} />Send payment request to phone</button>
              )}
              {!syncCfg.url && <small className="muted">Connect this device to the RxPOS cloud (Settings → Online sync) to send payment requests.</small>}
              {syncCfg.url && !navigator.onLine && <small className="muted">No internet: payment requests to the phone need it. If the customer pays to your merchant number, enter the transaction ID below; the receipt shows it as recorded by staff, not confirmed by the network.</small>}
              <div className="divider"><span>or the customer already paid</span></div>
              <div className="row gap">
                <input className="grow" placeholder="Transaction ID from the SMS" value={momo.manualRef} onChange={(e) => setMomo({ ...momo, manualRef: e.target.value })} />
                <button data-act="money" className="btn ghost" disabled={momo.manualRef.trim().length < 4}
                  onClick={() => finalize({ momo: { provider: momo.network, phone: normalizePhone(momo.phone), txid: momo.manualRef.trim(), manual: true } })}>Record payment</button>
              </div>
            </div>
          )}
        </Modal>
  );
}
