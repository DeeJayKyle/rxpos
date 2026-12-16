// What Add Stock shows before a delivery is received (the owner's request, 2026-11-22): a summary of the delivery and
// the things worth a second look, so mistakes are caught before stock and money change. Nothing here refuses a delivery:
// the person reads the list and receives, or goes back to fix it. Pure, so both apps give the same list
// (rxpos_flutter/lib/features/stock/domain/delivery_checks.dart is the same rules; tests/unit-delivery-checks.mjs).
import { oldDeliveryDays } from './invoicedates.ts';

const PRICE_JUMP = 10; // a retail price this many times the unit cost is checked
export const COST_UP = 0.05; // a cost this much above the last one (but under COST_JUMP times) is a price rise worth saying
export const COST_JUMP = 2; // a unit cost at least twice, or at most half, the medicine's last cost
export const BIG_QTY = 5; // a quantity at least 5 times the most received of that medicine before…
export const BIG_QTY_MIN = 20; // …and at least this many units (small numbers are not worth asking about)
export const SHORT_EXPIRY_DAYS = 180; // expiring within about 6 months of the delivery

/** An invoice number as compared: case, spaces and punctuation don't count ("INV-0042" = "inv 0042") */
export const invoiceKey = (v: any) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** An earlier delivery from the same supplier with the same invoice number, or null */
export function sameInvoice(purchases: any, supplierId: any, invoice: any) {
  const k = invoiceKey(invoice);
  if (!k || !supplierId) return null;
  return (purchases || []).find((p: any) => p && p.supplierId === supplierId && invoiceKey(p.invoice) === k) || null;
}

/** The most of a medicine received in one earlier delivery (units), 0 when never */
export function mostReceived(purchases: any, productId: any) {
  let most = 0;
  for (const p of purchases || []) for (const i of p?.items || []) if (i && i.productId === productId) most = Math.max(most, Number(i.qty) || 0);
  return most;
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const plainDate = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

/**
 * The review before "Receive stock".
 * d: { lines: [{ productId (null for a new medicine), name, qty (units), cost (per unit), price, expiry }],
 *      products: Map id → { cost, price }, purchases, supplierId, supplierName, invoice, date, today,
 *      total, invoiceTotal, scanned, dateRead }
 * show: { money(n) → text, date(iso) → text }
 * → { summary: [text], warnings: [text] }
 */
export function deliveryReview(d: any, show: any) {
  const lines = d.lines || [];
  const product = (id: any) => (id ? d.products.get(id) : undefined);
  const warnings = [];
  // 1. the date (a wrong one files the delivery away from today's)
  const old = oldDeliveryDays(d.date, d.today);
  if (old) warnings.push(`Dated ${show.date(d.date)}, ${old} days ago${d.dateRead ? ' (the date read from the invoice)' : ''}: Purchase history and reports will list it on that day, not today.`);
  // 2. the same invoice received before (stock would go in twice)
  const twice = sameInvoice(d.purchases, d.supplierId, d.invoice);
  if (twice) warnings.push(`Invoice ${String(d.invoice).trim()} from ${d.supplierName || 'this supplier'} was already received${twice.date ? ' on ' + show.date(twice.date) : ''}${twice.number ? ` (${twice.number})` : ''}. Receiving it again adds the stock twice.`);
  // 3. the invoice's own total against the lines
  const inv = Number(d.invoiceTotal) || 0;
  if (inv > 0 && Math.abs(inv - (Number(d.total) || 0)) >= 1) warnings.push(`The invoice total is ${show.money(inv)} but the lines add up to ${show.money(Number(d.total) || 0)}, ${show.money(Math.abs(inv - (Number(d.total) || 0)))} ${inv > d.total ? 'short' : 'over'}: a line may be missing or a figure mistyped.`);
  for (const l of lines) {
    const p = product(l.productId);
    const cost = Number(l.cost) || 0, qty = Number(l.qty) || 0, price = Number(l.price) || 0;
    // 4. a cost far from the last one (a box price typed for one unit, or the other way round)
    const last = Number(p?.cost) || 0;
    if (p && cost > 0 && last > 0 && (cost >= last * COST_JUMP || cost * COST_JUMP <= last)) {
      warnings.push(`${l.name}: cost ${show.money(cost)} a unit, last time ${show.money(last)} (${cost > last ? (cost / last).toFixed(1) + ' times more' : (last / cost).toFixed(1) + ' times less'}). Is it the price of a whole pack, or the quantity in packs?`);
    }
    // 4b. (16 Dec 2026) the supplier's price went up, but not by a slip: say by how much and what it leaves of the margin
    else if (p && costUp(cost, last)) {
      const sell = price || Number(p.price) || 0;
      warnings.push(`${l.name}: the cost went up ${costUp(cost, last)}%, ${show.money(last)} → ${show.money(cost)} a unit.${sell > 0 ? ` At ${show.money(sell)} the margin is ${Math.round((1 - cost / sell) * 100)}% (was ${Math.round((1 - last / sell) * 100)}%). Raise the retail price?` : ''}`);
    }
    // 5. a quantity far above what is usually received
    const most = l.productId ? mostReceived(d.purchases, l.productId) : 0;
    if (most > 0 && qty >= BIG_QTY_MIN && qty >= most * BIG_QTY) warnings.push(`${l.name}: ${qty} units, ${Math.floor(qty / most)} times the most received before (${most}). Is the quantity right?`);
    // 6. short-dated stock
    if (plainDate(l.expiry) && plainDate(d.today)) {
      const left = days(d.today, l.expiry);
      if (left >= 0 && left < SHORT_EXPIRY_DAYS) warnings.push(`${l.name}: expires on ${show.date(l.expiry)}, in ${left} days: short-dated.`);
      // stock review (27 Nov 2026): stock already expired was received as sellable (UGX 1.47M at one pharmacy's start)
      else if (left < 0) warnings.push(`${l.name}: EXPIRED on ${show.date(l.expiry)}. Expired stock can't be sold: is the date right, or should it go back to the supplier?`);
    }
    // 7. selling below cost
    if (price > 0 && cost > 0 && price < cost) warnings.push(`${l.name}: the retail price ${show.money(price)} is below the cost ${show.money(cost)}.`);
    // 8. (stock audit, 26 Nov 2026) a retail price many times the cost of one unit: a pack's price typed as the price of
    // one tablet (the retail price is always per stock unit; a pack's own price is set in Selling units)
    else if (price > 0 && cost > 0 && price >= cost * PRICE_JUMP && (!p || Number(p.price) !== price)) warnings.push(`${l.name}: the retail price ${show.money(price)} is ${Math.round(price / cost)} times the cost of one unit (${show.money(cost)}). The retail price is for ONE unit: is it the price of a whole pack?`);
  }
  const fresh = new Set(lines.filter((l: any) => !l.productId).map((l: any) => String(l.name).trim().toLowerCase())).size;
  const priced = lines.filter((l: any) => { const p = product(l.productId); return p && Number(l.price) > 0 && Number(l.price) !== Number(p.price); }).length;
  const units = lines.reduce((a: number, l: any) => a + (Number(l.qty) || 0), 0);
  const summary = [
    `${d.supplierName || 'No supplier'} · ${d.invoice ? 'invoice ' + String(d.invoice).trim() : 'no invoice number'} · dated ${show.date(d.date)}`,
    `${lines.length} line${lines.length === 1 ? '' : 's'}, ${units} unit${units === 1 ? '' : 's'}, total ${show.money(Number(d.total) || 0)}`,
    ...(fresh || priced ? [[fresh ? `${fresh} new medicine${fresh === 1 ? '' : 's'}` : '', priced ? `${priced} retail price${priced === 1 ? '' : 's'} changed` : ''].filter(Boolean).join(' · ')] : []),
  ];
  return { summary, warnings };
}

// ---------- A pack's cost taken as one unit's (JBM, GRN-MAI-04-000013, 3 Dec 2026) ----------
// A scanned invoice said "Losacar-H Tabs 30s, 5 @ 11,500": the medicine had no Box yet, so the line went in as 5 TABLETS
// at 11,500 a tablet. Stock rose by 5 instead of 150, the medicine's cost became 11,500 a tablet against a 600 retail
// price, and every sale after it showed a loss. Stock is always kept in single units and the cost is per single unit,
// so a line priced per pack must say the pack and how many units are in it.

/** Common pack sizes, tried when neither the medicine nor its name gives one */
const COMMON_PACKS = [10, 12, 14, 20, 24, 28, 30, 50, 60, 100, 200, 500, 1000];
/** Units in a pack from a name: "Losacar-H Tabs 30s" → 30, "Furosemide 40mg 10x10" → 100, "Panadol 100's" → 100; else 0 */
export function packSizeInName(name: unknown): number {
  const s = String(name || '').toLowerCase();
  const x = s.match(/\b(\d{1,3})\s*[x×]\s*(\d{1,3})\b(?!\s*(?:mg|ml|g|mcg|iu|%))/);
  if (x) { const v = Number(x[1]) * Number(x[2]); if (v >= 2 && v <= 1000) return v; }
  const ss = s.match(/\b(\d{1,4})\s*'?s\b/);
  if (ss) { const v = Number(ss[1]); if (v >= 2 && v <= 1000) return v; }
  return 0;
}
/** Is a cost a unit far (COST_JUMP times or more) from the medicine's last cost a unit? */
export const farFrom = (cost: number, last: number): boolean => cost > 0 && last > 0 && (cost >= last * COST_JUMP || cost * COST_JUMP <= last);
/**
 * The pack size that puts an invoice price nearest the medicine's last cost a unit, when the price as one unit's cost is
 * COST_JUMP or more times the last cost. Sizes tried: the medicine's packs, the size in its names, then common sizes.
 * The guess is kept only within 1.5 times the last cost; 0 = no guess (the price is plausibly one unit's).
 */
export function guessPackSize({ cost, lastCost, sizes = [], names = [] }: { cost: number; lastCost: number; sizes?: number[]; names?: unknown[] }): number {
  const c = Number(cost) || 0, last = Number(lastCost) || 0;
  if (!(c > 0 && last > 0) || c < last * COST_JUMP) return 0;
  const off = (z: number) => Math.abs(Math.log(c / z / last));
  const named = names.map(packSizeInName).filter((z) => z > 1);
  const tiers = [[...sizes.map(Number).filter((z) => z > 1), ...named], COMMON_PACKS];
  for (const tier of tiers) {
    const best = tier.reduce((b, z) => (!b || off(z) < off(b) ? z : b), 0);
    if (best && off(best) <= Math.log(1.5)) return best;
  }
  return 0;
}
/**
 * Lines that can't be received as they are: a medicine already in the list whose new cost a unit is COST_JUMP or more
 * times its last cost AND above its retail price a unit — every sale would show a loss. The usual cause is a pack's
 * price on a line received in single units. → [{ name, cost, last, price, unit, size }] (size: the pack size it fits, or 0)
 */
export function packCostSlips(lines: any[], products: Map<any, any>): any[] {
  const out = [];
  for (const l of lines || []) {
    const p = l.productId ? products.get(l.productId) : null;
    if (!p) continue;
    const cost = Number(l.cost) || 0, last = Number(p.cost) || 0, price = Number(l.price) || Number(p.price) || 0;
    if (!(cost >= last * COST_JUMP && last > 0 && price > 0 && cost > price)) continue;
    const size = guessPackSize({ cost, lastCost: last, sizes: (p.packs || []).map((k: any) => Number(k.size)), names: [p.name, l.invoiceName] });
    out.push({ name: l.name || p.name, cost, last, price, unit: String(p.unit || 'unit').toLowerCase(), size });
  }
  return out;
}

/** A supplier's price rise on a line: the % above the medicine's last cost a unit, from COST_UP up to (not including) a
 *  COST_JUMP slip; 0 otherwise */
export const costUp = (cost: number, last: number): number => (cost > 0 && last > 0 && cost >= last * (1 + COST_UP) && cost < last * COST_JUMP ? Math.round((cost / last - 1) * 100) : 0);
