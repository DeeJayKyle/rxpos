// Proformas (matrix A17), as today's page (src/pages/Proformas.jsx): the quotations made at the till with F10, each to
// view and print, sell (it opens at the till with its lines, client and discount) or delete. Sold ones say which receipt.
import { useState } from 'react';
import { Printer } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import { Badge, Dialog, Empty, Loading, Notice, PageHead, dateText, useAsk, useCan, useMoney, useToast } from '../kit.tsx';
import { Receipt } from './POS.tsx';

type Rec = Record<string, unknown>;
export function Proformas({ go }: { go: (p: string) => void }) {
  const fmt = useMoney();
  const can = useCan();
  const toast = useToast();
  const { ask, node: askNode } = useAsk();
  const [q, setQ] = useState('');
  const [view, setView] = useState<Rec | null>(null);
  const { data, error } = useQuery('proformas');
  const { data: till } = useQuery('till');
  const rows = (data ?? []).filter((p) => !q || [p['number'], p['customerName']].join(' ').toLowerCase().includes(q.toLowerCase()));
  const sell = (pf: Rec) => go(`${pf['type'] === 'wholesale' ? '/pos/wholesale' : '/pos'}?proforma=${encodeURIComponent(String(pf.id))}`);
  const remove = async (pf: Rec) => {
    if (!(await ask({ title: 'Delete this proforma?', message: '', confirmText: 'Delete', danger: true }))) return;
    try { await call('deleteProforma', String(pf.id)); } catch (e) { toast('danger', (e as Error).message); }
  };
  return (
    <>
      <PageHead title="Proformas" lead="Create a proforma from the POS with the “Proforma” button (F10). Convert it to a sale when the customer pays." />
      <div className="filters"><label className="grow">Search <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" /></label></div>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data ? <Loading /> : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Number</th><th>Date</th><th>Customer</th><th className="num">Items</th><th>Status</th><th className="num">Total</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{String(p['number'])}</td><td>{dateText(String(p['date']))}</td><td>{String(p['customerName'] ?? '')}</td>
                  <td className="num">{((p['items'] as unknown[]) ?? []).length}</td>
                  <td><Badge tone={p['status'] === 'Converted' ? 'ok' : 'warn'}>{String(p['status'])}{p['saleNumber'] ? ' → ' + String(p['saleNumber']) : ''}</Badge></td>
                  <td className="num">{fmt(Number(p['total']) || 0)}</td>
                  <td className="actions">
                    <button className="ghost sm" onClick={() => setView(p)}>View</button>
                    {p['status'] !== 'Converted' && <button className="primary sm" onClick={() => sell(p)}>Sell</button>}
                    {can('proformas') && <button className="danger sm" onClick={() => void remove(p)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <Empty>{data.length ? 'No proformas match' : 'No proformas yet. Build a sale at the POS and press Proforma (F10) to give a customer a quotation; sell it later in one tap.'}</Empty>}
        </div>
      )}
      {view && (
        <Dialog title={`Proforma ${String(view['number'])}`} onClose={() => setView(null)}>
          <Receipt sale={{ ...view, proforma: true }} settings={(till?.settings ?? {}) as Rec} />
          <div className="row-end no-print"><button className="primary" onClick={() => print()} data-autofocus=""><Printer size={16} aria-hidden /> Print</button></div>
        </Dialog>
      )}
      {askNode}
    </>
  );
}
