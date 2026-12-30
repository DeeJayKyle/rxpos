// The RxPos Pro panel above a medicine's batches (Inventory): expiry timeline, margin watch, supplier price trend and a
// near-expiry price idea. The idea is only a suggestion: it is saved on the medicine (and shown at the till) only when
// a person with price rights approves it, and they can take it off again.
import { showDate } from '../showdate.ts';
import { useMemo } from 'react';
import { useStore, put } from '../store.tsx';
import { ask, toast } from '../feedback.tsx';
import { expiryLine, marginOf, priceTrend, expiryOffer, soldPerDay } from '../proinsight.ts';
import { daysUntil } from '../dates.ts';
import { PriceHistory } from './MoreReports.tsx';

export default function MedicineInsight({ p }: any) {
  const { db, fmt, batchesOf, can, update, user, branchId } = useStore();
  const batches = batchesOf(p.id);
  const line = useMemo(() => expiryLine(batches), [batches]);
  const m = marginOf(p);
  const trend = useMemo(() => priceTrend(db.purchases, p.id), [db.purchases, p.id]);
  const perDay = useMemo(() => {
    return soldPerDay(db.sales, p.id, { branchId }); // 2026-12 audit: it looked for a field sales don't have, so it always said none
  }, [db.sales, p.id, branchId]);
  const offer = expiryOffer(p, batches, perDay);
  const live = p.nearExpiryOffer && daysUntil(p.nearExpiryOffer.until) >= 0 ? p.nearExpiryOffer : null;
  const approve = async () => {
    if (!offer || !(await ask({ title: 'Near-expiry offer', confirmText: 'Approve the offer', message: `Offer ${p.name} at ${fmt(offer.price)} (${offer.pct}% off) until batch ${offer.batch || ''} expires on ${offer.until}? The till shows it; the price itself is not changed.` }))) return;
    update((d: any) => { const x = d.products.find((r: any) => r.id === p.id); if (x) put(d, 'products', { ...x, nearExpiryOffer: { ...offer, by: user?.name || '', at: new Date().toISOString() } }); });
    toast('Offer approved: the till shows it beside the medicine');
  };
  const remove = () => { update((d: any) => { const x = d.products.find((r: any) => r.id === p.id); if (x) put(d, 'products', { ...x, nearExpiryOffer: null }); }); toast('Offer taken off'); };
  const w = 220, h = 44;
  const path = trend && trend.points.length > 1 ? trend.points.map((pt: any, i: number) => `${i ? 'L' : 'M'}${(i / (trend.points.length - 1)) * w},${h - 4 - ((pt.cost - trend.min) / ((trend.max - trend.min) || 1)) * (h - 8)}`).join(' ') : '';
  return (
    <div className="med-insight">
      <div className="mi-block">
        <h4>Expiry over the next year</h4>
        {line.length ? (
          <div className="mi-timeline" role="img" aria-label={line.map((b) => `${b.qty} expiring ${showDate(b.expiry)}`).join(', ')}>
            <span className="mi-axis" /><small className="mi-now">Now</small><small className="mi-end">12 months</small>
            {line.map((b) => <i key={b.id} className={'mi-dot ' + b.tone} style={{ left: `${b.at * 100}%` }} title={`${b.batch || 'Batch'} · ${b.qty} · ${showDate(b.expiry)}`} />)}
          </div>
        ) : <p className="muted">No dated stock at this branch.</p>}
      </div>
      <div className="mi-block">
        <h4>Margin</h4>
        {m ? <p className={m.loss ? 'text-danger' : m.thin ? 'text-warn' : ''}><strong className="num">{m.pct}%</strong> · {fmt(m.each)} on each{m.loss ? ' · sold below cost' : m.thin ? ' · thin margin' : ''}</p> : <p className="muted">Needs a cost and a price.</p>}
      </div>
      <div className="mi-block">
        <h4>Supplier price</h4>
        {trend ? <div className="mi-trend">
          {path && <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true"><path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>}
          <small>{fmt(trend.points[trend.points.length - 1].cost)} last ({trend.points[trend.points.length - 1].supplier || 'supplier'}){trend.points.length > 1 && <> · <span className={trend.change > 0 ? 'text-danger' : trend.change < 0 ? 'text-ok' : ''}>{trend.change > 0 ? '+' : ''}{trend.change}%</span> over {trend.points.length} invoices</>}</small>
        </div> : <p className="muted">No invoices yet.</p>}
      </div>
      <PriceHistory p={p} />
      {(live || offer) && <div className="mi-block mi-offer">
        <h4>Near expiry</h4>
        {live ? <p>Offer on: <strong>{fmt(live.price)}</strong> ({live.pct}% off) until {live.until}{can('prices.edit') && <> · <button type="button" className="link-btn" onClick={remove}>Take off</button></>}</p>
          : <p>About {offer!.qty} may expire before they sell. Idea: <strong>{fmt(offer!.price)}</strong> ({offer!.pct}% off){can('prices.edit') ? <> · <button data-act="go" type="button" className="btn sm" onClick={approve}>Approve…</button></> : ' · a manager can approve it'}</p>}
      </div>}
    </div>
  );
}
