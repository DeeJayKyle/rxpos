// Today's mini stock count (1.57, src/minicount.ts): the card on the Stock Count page and the dashboard's reminder.
import { useMemo } from 'react';
import { ClipboardCheck, CheckCircle2 } from 'lucide-react';
import { useStore, put, now, today, audit } from '../store.tsx';
import { miniId, miniSize, lastCounted, pickMini } from '../minicount.ts';
import { soldByBranch } from '../branchexpiry.ts';
import { showDate } from '../showdate.ts';
import { toast } from '../feedback.tsx';
import { count as countOf } from '../plural.ts';

/** { on, rec, done, size }: today's list at this branch, once someone started it */
export function useMiniCount() {
  const { db, branchId, can, products } = useStore();
  const size = miniSize(db.settings), id = miniId(branchId, today());
  const rec = db.stockCounts.find((c: any) => c.id === id);
  const counted = rec ? db.countItems.filter((i: any) => i.countId === id).length : 0;
  const allowed = can('stock.count') || can('stock.adjust');
  const any = useMemo(() => products.some((p: any) => p.stock > 0 && !p.kit), [products]);
  return { on: size > 0 && allowed && any, size, id, rec, counted, total: rec?.productIds?.length || size, done: !!rec && (rec.status !== 'open' || counted >= (rec.productIds || []).length) };
}

export function MiniCountCard({ onOpen }: any) {
  const { db, products, batchesOf, branchId, update, user, numberFor } = useStore();
  const m = useMiniCount();
  if (!m.on) return null;
  const start = async () => {
    if (m.rec) return onOpen(m.id);
    const value = (p: any) => batchesOf(p.id).reduce((a: number, b: any) => a + Math.max(0, b.qty) * (b.cost || p.cost || 0), 0);
    const all = soldByBranch(db.sales, 30), sold = new Map<string, number>();
    for (const [k, n] of all) if (k.startsWith(branchId + '|')) sold.set(k.slice(branchId.length + 1), n);
    const list = pickMini(products, { sold, value, counted: lastCounted(db.countItems, branchId), today: today(), size: m.size })
      .sort((a: any, b: any) => (a.shelf || '~').localeCompare(b.shelf || '~') || a.name.localeCompare(b.name));
    if (!list.length) return toast('Nothing in stock to count here', 'info');
    try {
      await update((d: any) => {
        if (d.stockCounts.some((c: any) => c.id === m.id)) return; // another till started it a moment ago
        put(d, 'stockCounts', { id: m.id, number: numberFor(d, 'SC'), name: `Mini count ${showDate(today())}`, date: now(), branchId, scope: 'mini', scopeLabel: `Today's ${list.length} to check`,
          productIds: list.map((p: any) => p.id), blind: true, status: 'open', startedBy: user.name, startedAt: now() });
        audit(d, user, 'Stock count started', `Mini count (${list.length} items)`, branchId);
      });
      onOpen(m.id);
    } catch (e: any) { toast('Not started: ' + e.message, 'error'); }
  };
  return (
    <div className="card row between gap wrap" data-testid="mini-count">
      <span className="row gap">{m.done ? <CheckCircle2 size={20} className="text-ok" /> : <ClipboardCheck size={20} />}
        <span><strong>Today's mini count</strong><br /><small className="muted">{m.done ? (m.rec.status === 'open' ? 'All counted. Open it to review and post.' : 'Done for today.') : m.rec ? `${m.counted} of ${countOf(m.total, 'medicine')} counted` : `${countOf(m.size, 'medicine')} to check: fast sellers and costly ones first, a few minutes a day`}</small></span></span>
      <button data-act="go" type="button" className={'btn' + (m.done ? ' ghost' : ' primary')} onClick={start}>{m.done ? 'Open' : m.rec ? 'Continue' : 'Start'}</button>
    </div>
  );
}
