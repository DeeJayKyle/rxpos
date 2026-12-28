// Cost prices and staff emails stay in the cloud for people whose screens don't use them (2026-12 audit). A cashier's or
// dispenser's device used to hold what every medicine cost the pharmacy, and every colleague's email.
//
// Out: `cost` is taken off medicines, batches, sales, quotations, parked sales and stock counts, and `email` off other
// staff, when the device's view hides them (worker/policy.ts READ_GROUPS, codes k and e).
// In: a sale from such a device carries no cost, so the cloud works it out as the till would have: each batch at its own
// delivery's cost, else the medicine's. Profit is therefore the same whoever sold it.
import { allocCost } from '../src/fefo.ts';
import { sameRecord } from '../src/fieldmerge.ts';
import { catalogCost } from './dailystock.ts';

const COSTED = new Set(['products', 'batches', 'sales', 'proformas', 'drafts', 'stockCounts']);
const num = (v: any) => Number(v) || 0;
const list = (v: any): any[] => (Array.isArray(v) ? v : []);

/** A copy without any `cost`, at any depth (a field-merged record's time for it in `_f` too: absent = unknown) */
export function withoutCosts(v: any): any {
  if (Array.isArray(v)) return v.map(withoutCosts);
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, any> = {};
  for (const k of Object.keys(v)) if (k !== 'cost') out[k] = withoutCosts(v[k]);
  return out;
}

/** The stored record's JSON as this view may have it. view: the hidden groups' codes ('all' = nothing hidden) · uid: the reader */
export function hideFields(t: string, recJson: string, view: string, uid = ''): string {
  if (!view || view === 'all') return recJson;
  if (COSTED.has(t) && view.includes('k') && recJson.includes('"cost"')) { try { return JSON.stringify(withoutCosts(JSON.parse(recJson))); } catch { return 'null'; } }
  if (t === 'users' && view.includes('e') && recJson.includes('"email"')) {
    try { const o = JSON.parse(recJson); if (String(o.id) !== uid) delete o.email; return JSON.stringify(o); } catch { return 'null'; }
  }
  return recJson;
}

/** What a push's sales need to have their costs worked out: record keys (medicines, batches, the sale a return is of) */
export function costKeys(changes: any[]): string[] {
  const keys = new Set<string>();
  const part = (id: any, alloc: any) => { if (id) keys.add('products|' + id); for (const a of list(alloc)) if (a?.batchId) keys.add('batches|' + a.batchId); };
  for (const c of changes) {
    if (c?.t !== 'sales' || c.deleted || !c.rec) continue;
    if (c.rec.returnOf) keys.add('sales|' + c.rec.returnOf);
    for (const i of list(c.rec.items)) { if (!i) continue; part(i.id, i.alloc); for (const x of list(i.kit?.components)) part(x?.id, x?.alloc); }
  }
  return [...keys];
}

/**
 * The sale with its lines' costs. always: the seller's device is not given costs, so what it says is not used; otherwise
 * only a line without one is filled. before: the stored sale (or the one this returns): its lines keep their cost.
 * recs: Map(`t|id` → stored record).
 */
export function fillCosts(sale: any, { always, before, recs }: { always: boolean; before: any; recs: Map<string, any> }): any {
  if (!Array.isArray(sale?.items)) return sale;
  const unit = (id: any, alloc: any) => allocCost(list(alloc), (b) => num(recs.get('batches|' + b)?.cost), num(recs.get('products|' + id)?.cost) || catalogCost(String(id)));
  const was = list(before?.items);
  const items = sale.items.map((i: any, n: number) => {
    if (!i || typeof i !== 'object' || (!always && num(i.cost) > 0)) return i;
    const at = Number.isInteger(i.line) ? i.line : n; // a return's line says which line of the sale it is
    const old = was[at]?.id === i.id ? was[at] : was.find((x: any) => x?.id === i.id);
    if (i.kit) {
      const given = list(recs.get('products|' + i.id)?.kit?.items).filter((x: any) => x?.service);
      const components = list(i.kit.components).map((c: any) => ({ ...c, cost: num(list(old?.kit?.components).find((x: any) => x?.id === c?.id)?.cost) || unit(c?.id, c?.alloc) || num(c?.cost) }));
      const services = list(i.kit.services).map((x: any) => ({ ...x, cost: num([...list(old?.kit?.services), ...given].find((y: any) => String(y?.name).trim() === String(x?.name).trim())?.cost) }));
      const cost = components.reduce((a, c) => a + c.cost * num(c.per), 0) + services.reduce((a, x) => a + x.cost, 0);
      return { ...i, cost: num(old?.cost) || Math.round(cost * 100) / 100 || num(i.cost), kit: { ...i.kit, components, services } };
    }
    return { ...i, cost: num(old?.cost) || unit(i.id, i.alloc) || num(i.cost) };
  });
  return { ...sale, items };
}

/** A parked sale or cashier desk token sent back without costs, otherwise as stored, keeps the stored basket (its tokens
 *  are compared word for word, src/cashierdesk.ts tokenChangeOk) */
export function keepBasket(old: any, rec: any): any {
  if (!old?.data || !rec?.data || JSON.stringify(old.data) === JSON.stringify(rec.data)) return rec;
  return sameRecord(withoutCosts(old.data), withoutCosts(rec.data)) ? { ...rec, data: old.data } : rec;
}
