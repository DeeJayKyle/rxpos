// Sale checks on the cloud (review 1.2, workplan step 3).
//
// A device computes a sale's figures; until now the cloud stored them as sent. `saleFindings()` re-checks a sale
// pushed by a staff device and returns what an owner should look at. Nothing is refused: a pharmacy must never be
// stopped from serving a patient because of a cloud check, so a finding is recorded next to the sale (the `anomalies`
// table, written in the same transaction) and shown to whoever may read the audit log.
//
// Pure: the caller passes the stored products the sale refers to and `can(perm)` for the person who pushed it.
import { clearanceRule } from '../src/clearance.ts';
import { lineTotal } from '../src/money.ts';
import { retailAt } from '../src/branchrules.ts';
import { packPrice } from '../src/packs.ts';
import { overLimit } from '../src/credit.ts';
import { isKit, kitExpectedPrice, unitsUsed } from '../src/kits.ts';
import { returnFindings } from '../src/returns.ts';
import { rewardOf, rewardFindings } from '../src/loyalty.ts';
import { CORRECTION_TYPES, lossLimit, lossDayLimit } from '../src/stockcontrol.ts';
import type { Sale } from '../src/types.ts';

const num = (v: any) => Number(v) || 0;
const money = (n: number) => Math.round(num(n)).toLocaleString('en-US');

/** Price a line should have had: the medicine's retail or wholesale price, per unit (a pack line per its pack's own price) */
function expectedUnitPrice(p: any, item: any, wholesale: boolean | undefined, products: any, branch?: { id: any; settings: any }) {
  // a kit (1.10.0): its fixed price, else the sum of its components' prices (src/kits.ts); 0 = not checked
  if (isKit(p)) return products ? kitExpectedPrice(p, products, wholesale) : 0;
  // branch prices (1.46, src/branchrules.ts): the till at a branch with its own retail price charges that one
  const unit = wholesale ? num(p.wholesale) || num(p.price) : branch ? retailAt(p, branch.id, branch.settings) : num(p.price);
  if (!item.pack?.name) return unit;
  const k = (p.packs || []).find((x: any) => x && x.name === item.pack.name && num(x.size) > 1);
  if (!k) return unit;
  return packPrice(k, unit, wholesale) / num(k.size);
}

/**
 * sale: the record pushed · products: Map(id → stored product, including built-in catalog entries) ·
 * can(perm) → boolean | Promise<boolean> · ctx.credit: { limit, owed } for a client with a credit limit (step 8; owed is
 * what they owed before this sale, as on the Debtors page) · ctx.maxDiscount: the pushing role's discount ceiling in %
 * (step 20; null = no limit) · ctx.settings: the pharmacy's settings, for branch prices (1.46).  Returns [{ kind, detail, amount }] (amount ≥ 0).
 */
export async function saleFindings(sale: Sale | null | undefined, products: Map<any, any>, can: any, ctx: Record<string, any> = {}) {
  const out: { kind: string; detail: string; amount: any; }[] = [];
  if (!sale || sale.status === 'refunded') return out; // a refund changes no money (step 2 makes sure of that)
  // Nov 2026: a return of part of a sale (src/returns.ts) is checked against that sale and its other returns.
  // ctx.returned: { sale (null when the cloud has none), others: its other returns }; undefined when not looked up
  if (sale.returnOf) return ctx.returned ? returnFindings(sale, ctx.returned.sale, ctx.returned.others) : out;
  const items = Array.isArray(sale.items) ? sale.items : [];
  // one currency unit of slack per line, and one for the tax and total: per-line rounding and pack-split prices
  // (a box of 3 at 2,000 → 666.67 each) may differ by that much between the two apps; anything more is not rounding
  const slack = items.length + 1;
  const linesSum = items.reduce((a: number, i) => a + lineTotal({ price: i.price, qty: i.qty, discount: i.discount }, 2), 0);
  const subtotal = num(sale.subtotal), discount = num(sale.discount), tax = num(sale.tax), total = num(sale.total), paid = num(sale.paid);

  const bad = items.filter((i) => !(num(i.qty) > 0) || num(i.price) < 0);
  if (bad.length || discount < 0 || tax < 0 || total < 0 || paid < 0)
    out.push({ kind: 'invalid', detail: `Negative amount or a quantity of zero or less${bad.length ? ` (${bad.map((i) => i.name || i.id).join(', ')})` : ''}`, amount: Math.abs(total) });
  if (Math.abs(linesSum - subtotal) > slack)
    out.push({ kind: 'totals', detail: `The lines add up to ${money(linesSum)} but the sale says ${money(subtotal)}`, amount: Math.abs(linesSum - subtotal) });
  // 2026-11-29: loyalty points and a voucher come off like a discount, kept apart from it (src/loyalty.ts)
  const reward = rewardOf(sale), less = discount + reward;
  if (reward < 0) out.push({ kind: 'invalid', detail: 'Negative loyalty reward', amount: -reward });
  if (Math.abs(subtotal - less + tax - total) > 1)
    out.push({ kind: 'totals', detail: `${money(subtotal)} − discount ${money(discount)}${reward ? ` − rewards ${money(reward)}` : ''} + tax ${money(tax)} is ${money(subtotal - less + tax)}, but the total says ${money(total)}`, amount: Math.abs(subtotal - less + tax - total) });
  if (sale.rewards) out.push(...rewardFindings(sale, ctx.rewards || {}));
  // VAT per item (src/tax.ts): the categories' VAT adds up to the sale's, each at its own rate (exempt and zero-rated
  // carry none), so a receipt can't show one VAT and charge another
  if (Array.isArray(sale.taxBreakdown) && sale.taxBreakdown.length) {
    const rows = sale.taxBreakdown, std = num(sale.taxRate);
    const sumTax = rows.reduce((a: number, r) => a + num(r.tax), 0);
    const off = rows.filter((r) => Math.abs(num(r.tax) - (r.category === 'standard' ? (num(r.net) * std) / 100 : 0)) > slack || (r.category === 'standard' && num(r.rate) !== std));
    if (Math.abs(sumTax - tax) > 1 || off.length)
      out.push({ kind: 'totals', detail: `The VAT by category (${rows.map((r) => `${r.category} ${money(r.tax)}`).join(', ')}) does not match the sale's VAT ${money(tax)} at ${std}%`, amount: Math.abs(sumTax - tax) + off.reduce((a: number, r) => a + num(r.tax), 0) });
  }
  if (paid > total + 1)
    out.push({ kind: 'paid', detail: `Paid ${money(paid)} is more than the total ${money(total)}`, amount: paid - total });
  // Nov 2026: a split sale: its parts (credit included) come to what the client pays, and `paid` is the parts taken now
  if (Array.isArray(sale.payments) && sale.payments.length) {
    const parts = sale.payments.reduce((a: number, p) => a + num(p?.amount), 0);
    const now = sale.payments.filter((p) => p?.type !== 'credit').reduce((a: number, p) => a + num(p?.amount), 0);
    const due = total - Math.max(0, num(sale.insurance?.share));
    if (sale.payments.some((p) => num(p?.amount) < 0) || Math.abs(parts - due) > 1 || Math.abs(now - paid) > 1)
      out.push({ kind: 'paid', detail: `The payment parts (${sale.payments.map((p: any) => `${p?.method} ${money(p?.amount)}`).join(', ')}) don't match what was due (${money(due)}) and paid (${money(paid)})`, amount: Math.abs(parts - due) });
  }
  // step 22: an insured sale: the insurer's share and what the patient paid can't come to more than the sale
  if (sale.insurance) {
    const share = num(sale.insurance.share);
    if (share < 0 || paid + share > total + 1)
      out.push({ kind: 'insurance', detail: `${sale.insurance.insurer || 'The insurer'} is billed ${money(share)} and the patient paid ${money(paid)}: more than the total ${money(total)}`, amount: Math.abs(paid + share - total) });
  }

  // step 8: over the client's credit limit, by a role without Finance (the apps ask for a reason; an older app does not)
  if (ctx.credit) {
    const over = overLimit({ limit: ctx.credit.limit, owed: ctx.credit.owed, total: total - Math.max(0, num(sale.insurance?.share)), tendered: paid });
    if (over && !(await can('finance'))) {
      const why = sale.creditOver?.reason ? `Reason given: ${String(sale.creditOver.reason).slice(0, 200)}` : 'No reason given';
      out.push({ kind: 'credit', detail: `${sale.customerName || 'The client'} owed ${money(over.owed)}; this sale put ${money(over.adds)} on credit, over the limit of ${money(over.limit)}. ${why}`, amount: Math.round(over.owed + over.adds - over.limit) });
    }
  }
  // A proforma's discount and prices were set by whoever made the quotation (proformas permission), so a sale of one
  // is not re-checked for them, but only when it really is that quotation (2026-11 audit: any proformaId, even a made-up
  // one, used to switch these checks off). ctx.proforma: the stored or pushed proforma, null when the cloud has none,
  // undefined when the caller did not look.
  const pf: any = sale.proformaId ? proformaVerdict(sale, ctx.proforma) : null;
  if (pf?.finding) out.push(pf.finding);
  if (!pf?.trusted) {
    // what the lines were sold below the medicine's list price (a price changed at the till), per line
    const wholesale = sale.type === 'wholesale';
    const cheap = [];
    let lost = 0;
    for (const i of items) {
      const p = products.get(String(i.id));
      // compare only with the medicine as it was when the sale was made: a price raised later is not a finding
      if (!p || (p.updatedAt && sale.date && p.updatedAt > sale.date)) continue;
      const want = expectedUnitPrice(p, i, wholesale, products, ctx.settings ? { id: sale.branchId || 'main', settings: ctx.settings } : undefined);
      // an offer on short-dated stock the owner lets every cashier give (src/clearance.ts), up to its own percentage
      const offer = i.clearance ? clearanceRule(ctx.offers) : null;
      const least = offer?.cashiers ? want * (1 - offer.pct / 100) : want;
      const gap = (least - num(i.price)) * num(i.qty);
      if (want > 0 && gap > 1) { cheap.push(`${i.name || i.id} at ${money(num(i.price) * (i.pack?.size || 1))} instead of ${money(want * (i.pack?.size || 1))}${i.clearance ? ` (short-expiry offer${i.clearance.by ? `, approved by ${i.clearance.by}` : ''})` : ''}`); lost += gap; }
    }
    // step 20: above the role's discount ceiling (Users & roles); the till refuses it, an older app may not. Prices
    // lowered at the till count towards the ceiling too (2026-11 audit: "Change prices" went round it with no limit).
    const max = ctx.maxDiscount;
    const given = discount + lost, gross = subtotal + lost;
    if (max != null && given > 0 && gross > 0 && (given / gross) * 100 > max + 1e-9)
      out.push({ kind: 'discount-limit', detail: `Discount of ${money(given)} (${Math.round((given / gross) * 1000) / 10}% of the sale${lost > 1 ? `, of which ${money(lost)} by prices below the list price` : ''}) is above this role's limit of ${max}%`, amount: Math.round(given - (gross * max) / 100) });
    if (discount > 0 && !(await can('pos.discount')))
      out.push({ kind: 'discount', detail: `Discount of ${money(discount)} given by a role without "Give discounts"`, amount: discount });
    if (cheap.length && !(await can('pos.price_edit'))) out.push({ kind: 'price', detail: `Sold below the medicine's price by a role without "Change prices": ${cheap.join('; ')}`, amount: Math.round(lost) });
  }
  return out;
}

const lineKey = (items: any) => (Array.isArray(items) ? items : []).map((i) => [String(i?.id ?? ''), num(i?.qty), Math.round(num(i?.price) * 100)]).sort((a: any, b: any) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
/**
 * Is this sale the quotation it names? → { trusted, finding? }. Trusted when the proforma exists, was not already sold
 * as another receipt, and the sale has its lines at its prices with no more discount than it gave.
 */
export function proformaVerdict(sale: any, pf: any) {
  if (pf === undefined) return { trusted: false };
  const name = `proforma ${pf?.number || sale.proformaId}`;
  const flag = (why: string) => ({ trusted: false, finding: { kind: 'proforma', detail: `Sold as ${name}, but ${why}; its discount and prices were checked as an ordinary sale`, amount: num(sale.discount) } });
  if (!pf) return flag('the cloud has no such proforma');
  if (pf.status === 'Converted' && pf.saleNumber && sale.number && pf.saleNumber !== sale.number) return flag(`that proforma was already sold as ${pf.saleNumber}`);
  if (JSON.stringify(lineKey(sale.items)) !== JSON.stringify(lineKey(pf.items))) return flag('the lines or prices differ from the proforma');
  if (num(sale.discount) > num(pf.discount) + 1) return flag(`the discount ${money(sale.discount)} is more than the proforma's ${money(pf.discount)}`);
  return { trusted: true };
}

/**
 * 2026-11 audit: the stock a sale or a refund moved, against the sale. moves: the "Sale"/"Refund" movements of one
 * push that name this sale (ref = its receipt number). sale: the sale, from this push or the cloud; null if neither has
 * it. → [{ kind, detail, amount }]. A till sends a sale and its stock in one push (src/sync.ts groupOutbox keeps them
 * together), so anything else is worth a look; nothing is refused (an older till may still be catching up).
 */
export function stockFindings(ref: any, moves: any[], sale: any) {
  const out = [];
  const units = (list: any) => { const m = new Map<any, any>(); for (const x of list) m.set(String(x.productId ?? x.id ?? ''), (m.get(String(x.productId ?? x.id ?? '')) || 0) + Math.abs(num(x.qty))); return m; };
  if (!sale) return [{ kind: 'stock', detail: `Stock was ${moves.some((x) => x.type === 'Refund') ? 'returned' : 'taken'} for receipt ${ref}, which the cloud doesn't have`, amount: 0 }];
  // a kit line's stock is its components' (src/kits.ts unitsUsed)
  const sold = units((Array.isArray(sale.items) ? sale.items : []).flatMap(unitsUsed).map(([id, qty]: any) => ({ id, qty })));
  const refund = moves.filter((x) => x.type === 'Refund');
  if (refund.length && sale.status !== 'refunded' && !sale.returnOf) out.push({ kind: 'stock', detail: `Stock was returned for ${ref}, but that sale is not refunded`, amount: 0 });
  for (const [type, list] of [['Sale', moves.filter((x) => x.type === 'Sale')], ['Refund', refund]]) {
    for (const [pid, q] of units(list)) {
      const max = sold.get(pid) || 0;
      if (q > max + 1e-6) out.push({ kind: 'stock', detail: `${type === 'Sale' ? 'Taken out of' : 'Put back into'} stock for ${ref}: ${Math.round(q * 100) / 100} of ${pid}, but the sale has ${Math.round(max * 100) / 100}`, amount: 0 });
    }
  }
  return out;
}

/** A short stable hash, so a finding's id follows the sale's money: a re-send keeps "checked"; a real edit is new */
export function fingerprint(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/**
 * Stock review (27 Nov 2026): stock lost by hand. moves: the counts, adjustments, inventory edits and write-offs of
 * one push · costOf(m): the cost of one unit it moved · settings: the pharmacy's (stockLossLimit, stockLossDayLimit) ·
 * dayBefore(branch, day): what that branch's hand changes had already lost that day, before this push · dayOf(iso):
 * the pharmacy's calendar day. → [{ kind, detail, amount, move?, branchId, day, step? }]. Nothing is refused: the change
 * is the pharmacy's record of its shelf; the owner sees what is worth a look.
 */
export async function stockLossFindings(moves: any[], { costOf, settings, dayBefore, dayOf, names = new Map<any, any>() }: any) {
  const line = lossLimit(settings), dayLimit = lossDayLimit(settings);
  const out = [];
  const perDay = new Map<any, any>();
  for (const m0 of moves) {
    const m = Number.isFinite(Date.parse(m0.date)) ? m0 : { ...m0, date: new Date().toISOString() }; // an undated change counts today
    if (!CORRECTION_TYPES.has(m.type) || !(num(m.qty) < 0)) continue;
    const value = -num(m.qty) * costOf(m);
    if (!(value > 0)) continue;
    const k = (m.branchId || 'main') + '|' + dayOf(m.date);
    perDay.set(k, (perDay.get(k) || 0) + value);
    if (line > 0 && value > line) {
      const what = names.get(String(m.productId)) || String(m.productId);
      const why = m.type === 'Stock count' ? `stock count ${m.ref || m.note || ''}`.trim() : m.type === 'Expired write-off' ? 'expired write-off' : `${m.type.toLowerCase()}${m.note ? ': ' + m.note : ''}`;
      out.push({ kind: 'stock-loss', move: m, branchId: m.branchId || 'main', day: dayOf(m.date), amount: Math.round(value),
        detail: `${what}: ${Math.round(-num(m.qty) * 100) / 100} taken off by ${why} (${money(value)} at cost, over the limit of ${money(line)})${m.approvedBy ? `; approved by ${m.approvedBy}` : m.type === 'Stock count' || m.type === 'Expired write-off' ? '' : '; no manager approved it'}` });
    }
  }
  if (dayLimit > 0) {
    for (const [k, value] of perDay) {
      const [branchId, day] = k.split('|');
      const before = num(await dayBefore(branchId, day));
      const total = before + value;
      // flagged again each time the day's total passes another multiple of the limit
      const step = Math.floor(total / dayLimit);
      if (step >= 1 && step > Math.floor(before / dayLimit)) out.push({ kind: 'stock-loss-day', branchId, day, step, amount: Math.round(total),
        detail: `Hand changes (counts, adjustments, edits, write-offs) took ${money(total)} of stock off on ${day}, over the day limit of ${money(dayLimit)}` });
    }
  }
  return out;
}
