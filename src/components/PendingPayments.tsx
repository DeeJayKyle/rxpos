// Sales History: Mobile Money requests the network has not settled yet (23 Dec 2026). "Verify payment now" asks the
// network again; a payment found paid is recorded at the till, which has its basket (src/pages/POS.tsx), so one payment
// still makes one sale.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RefreshCw, Smartphone } from 'lucide-react';
import { payPending, payVerify } from '../cloud.ts';
import { toast } from '../feedback.tsx';
import { showDateTime } from '../showdate.ts';

export default function PendingPayments({ syncCfg, fmt }: any) {
  const [list, setList] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => { if (syncCfg?.url && navigator.onLine) payPending(syncCfg).then((r) => setList(r.payments || [])).catch(() => {}); }, [syncCfg?.url, syncCfg?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  const verify = async (p: any) => {
    setBusy(p.ref);
    try {
      const { payment } = await payVerify(syncCfg, p.provider, p.ref);
      setList((l) => l.map((x) => (x.ref === p.ref ? { ...x, ...payment, looked: true } : x)));
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(''); }
  };
  if (!list.length) return null;
  return (
    <div className="card pending-payments" data-testid="pending-payments">
      <h3><Smartphone size={17} />Mobile Money waiting for an answer ({list.length})</h3>
      <div className="stack">
        {list.map((p) => (
          <div key={p.ref} className="row between gap wrap">
            <span><strong>{fmt(p.amount)}</strong> · {p.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} · {p.phone}<br /><small className="muted">{showDateTime(p.createdAt)}{p.cashier ? ` · ${p.cashier}` : ''}</small></span>
            {p.status === 'SUCCESSFUL' ? <span className="text-ok">Paid{p.saleNumber ? ` · sale ${p.saleNumber}` : <>. <Link to="/pos">Record it at the till</Link></>}</span>
              : p.status === 'FAILED' ? <span className="text-danger">Not paid{p.reason ? `: ${p.reason}` : ''}</span>
                : <span className="row gap">{p.looked && <small className="muted">Not approved yet</small>}<button data-act="money" type="button" className="btn sm" disabled={!!busy} onClick={() => verify(p)}>{busy === p.ref ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}Verify payment now</button></span>}
          </div>
        ))}
      </div>
    </div>
  );
}
