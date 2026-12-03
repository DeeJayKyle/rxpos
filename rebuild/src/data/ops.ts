// Everyday operations besides the sale (matrix B1, B3, B5, B10–B12, A15, A18, C1, C2, D1). Each one:
// checks the person's permission, writes everything it changes in ONE transaction with its outbox ops under one txn,
// keeps the cloud's wire format, and records who did it in the audit log.

import { transaction, type Sql } from './sql.ts';
import { getRecord, listRecords, putMovement, putRecord, stockByBatch, type Rec, type WriteCtx } from './records.ts';
import { nextNumber, type SaleCtx } from './sale.ts';
import { add, divRound, toMajorText, toMinor, times, type Micro, type Minor } from '../domain/money.ts';
// today's rules, unchanged (src/rules/README.md)
import { returnsOf, returnable, planReturn, returnRecord, fullyReturned } from '../rules/returns.js';
import { isApprover } from '../rules/stockcontrol.js';
import { stockParts, isKit, kitView } from '../rules/kits.js';
import { isTaxCategory } from '../rules/tax.js';
import { unitScaleAt } from '../rules/packs.js';
import { formatMoney } from '../rules/money.js';
import { checkMovement, type MovementType } from '../domain/stock.ts';
import { can, type Permission } from '../domain/permissions.ts';

export type Ctx = SaleCtx;

export class Refused extends Error {
  override name = 'Refused';
}

const need = (ctx: Ctx, ...perms: Permission[]) => {
  if (!perms.some((p) => can(ctx.user.role, p))) throw new Refused(`${ctx.user.name} may not do this (needs: ${perms.join(' or ')}).`);
};
const major = (m: Minor, d: number) => Number(toMajorText(m, d));
const minor = (v: unknown, d: number) => toMinor(Number(v) || 0, d);
const writer = (ctx: Ctx): WriteCtx => ({ txn: ctx.uid(), at: ctx.now, uid: ctx.uid });
const audit = (db: Sql, w: WriteCtx, ctx: Ctx, action: string, details: string, branchId = ctx.branchId) =>
  putRecord(db, w, 'audit', { id: ctx.uid(), date: ctx.now, user: ctx.user.name, userId: ctx.user.id, action, details, branchId });

// ---------------------------------------------------------------- medicines, customers, suppliers

export interface ProductInput { id?: string; name: string; generic?: string; form?: string; strength?: string; rx?: boolean; controlled?: boolean; taxCategory?: string; category?: string; unit?: string; barcode?: string; price: Minor; wholesale?: Minor; cost?: Minor; reorderLevel?: number; supplierId?: string }

export function saveProduct(db: Sql, ctx: Ctx, p: ProductInput): Rec {
  const old = p.id ? getRecord(db, 'products', p.id) : undefined;
  if (!old) need(ctx, 'medicines.manage', 'stock.receive');
  else {
    const priceChanged = minor(old['price'], ctx.decimals) !== p.price || (p.wholesale !== undefined && minor(old['wholesale'], ctx.decimals) !== p.wholesale);
    const costChanged = p.cost !== undefined && minor(old['cost'], ctx.decimals) !== p.cost;
    need(ctx, 'medicines.manage', ...(priceChanged ? (['prices.edit'] as Permission[]) : []), ...(costChanged ? (['costs.edit'] as Permission[]) : []));
    if (priceChanged && !can(ctx.user.role, 'prices.edit')) throw new Refused(`${ctx.user.name} may not change selling prices.`);
    if (costChanged && !can(ctx.user.role, 'costs.edit')) throw new Refused(`${ctx.user.name} may not change cost prices.`);
  }
  if (!p.name.trim()) throw new Refused('A medicine needs a name.');
  if (p.price < 0) throw new Refused('A price cannot be negative.');
  return transaction(db, () => {
    const w = writer(ctx);
    const d = ctx.decimals;
    const rec = putRecord(db, w, 'products', {
      ...(old ?? {}), id: p.id ?? ctx.uid(), name: p.name.trim(), generic: p.generic ?? '', form: p.form ?? String(old?.['form'] ?? ''), strength: p.strength ?? '',
      ...(p.rx !== undefined ? { rx: p.rx } : {}), ...(p.taxCategory && isTaxCategory(p.taxCategory) ? { taxCategory: p.taxCategory } : {}), ...(p.controlled !== undefined ? { controlled: p.controlled } : {}),
      category: p.category ?? '', unit: p.unit ?? 'Tablet', barcode: p.barcode ?? '', price: major(p.price, d),
      ...(p.wholesale !== undefined ? { wholesale: major(p.wholesale, d) } : {}), ...(p.cost !== undefined ? { cost: major(p.cost, d) } : {}),
      reorderLevel: p.reorderLevel ?? 0, ...(p.supplierId ? { supplierId: p.supplierId } : {}),
    });
    audit(db, w, ctx, old ? 'Medicine edited' : 'Medicine added', rec['name'] as string);
    return rec;
  });
}

/** A selling unit as the Selling units editor sends it: prices in minor units, null/absent = unit price × size */
export interface SellingUnitInput { name: string; size: number; price?: Minor | null; wholesale?: Minor | null }

/**
 * Selling units of a medicine (src/pages/Inventory.jsx PacksEditor, same checks, words and audit): the packs the till
 * may sell it by, the one a till line starts on (sellAs: null = Settings default, '' = one stock unit, else a pack's
 * name) and whether single units are sold at all (loose).
 */
export function saveSellingUnits(db: Sql, ctx: Ctx, productId: string, x: { packs: readonly SellingUnitInput[]; sellAs: string | null; loose: boolean }): Rec {
  need(ctx, 'medicines.manage');
  const cur = getRecord(db, 'products', productId);
  if (!cur) throw new Refused('That medicine is not on this device.');
  const unit = String(cur['unit'] || 'Unit');
  const d = ctx.decimals;
  const named = x.packs.filter((k) => String(k.name ?? '').trim());
  const bad = named.find((k) => !(Number(k.size) >= 2) || !Number.isInteger(Number(k.size)));
  if (bad) throw new Refused(`${bad.name}: how many ${unit.toLowerCase()}s are in it? A whole number, 2 or more`);
  const amt = (v: Minor | null | undefined) => (v == null || !(Number(v) > 0) ? null : major(v, d));
  const packs = named.map((k) => ({ name: String(k.name).trim(), size: Number(k.size), price: amt(k.price), ...(amt(k.wholesale) ? { wholesale: amt(k.wholesale)! } : {}) })).sort((a, b) => a.size - b.size);
  if (new Set(packs.map((k) => k.name.toLowerCase())).size !== packs.length) throw new Refused('Each selling unit needs its own name');
  if (packs.some((k) => k.name.toLowerCase() === unit.toLowerCase())) throw new Refused(`"${unit}" is the stock unit itself; name the pack differently`);
  const sellAs = x.sellAs;
  const start = sellAs && !packs.some((k) => k.name === sellAs) ? null : sellAs;
  const loose = !!x.loose;
  if (!loose && !packs.length) throw new Refused(`Add the units it is sold in, or tick "Sold loose" so single ${unit.toLowerCase()}s can be sold`);
  if (!loose && start === '') throw new Refused(`It isn't sold as single ${unit.toLowerCase()}s, so the till can't start on one`);
  // the editor's price boxes are read-only without prices.edit: a pack's price is a selling price
  const priceKey = (list: unknown) => JSON.stringify(((list as { name: string; price?: unknown; wholesale?: unknown }[] | undefined) ?? []).map((k) => [String(k.name).trim().toLowerCase(), Number(k.price) || null, Number(k.wholesale) || null]).sort());
  if (priceKey(packs) !== priceKey(cur['packs']) && packs.some((k) => k.price || k.wholesale) && !can(ctx.user.role, 'prices.edit')) throw new Refused(`${ctx.user.name} may not change selling prices.`);
  return transaction(db, () => {
    const w = writer(ctx);
    const rec = putRecord(db, w, 'products', { ...cur, packs, sellAs: start, loose });
    const words = [...(loose ? [`${unit} (single)`] : []), ...packs.map((k) => `${k.name} = ${k.size} ${unit}`)].join(', ');
    audit(db, w, ctx, 'Selling units changed', `${String(cur['name'])}: ${words || 'none'}; the till starts on ${start === null ? 'the settings default' : start || unit}${loose ? '' : '; not sold loose'}`);
    return rec;
  });
}

/** A kit as the Kit editor sends it (src/pages/Kits.jsx): medicine lines by id and quantity, service lines, prices in minor units (0 = the sum of its parts) */
export interface KitInput {
  id?: string; name: string; barcode?: string; active?: boolean; category?: string;
  items: ({ productId: string; qty: number } | { service: true; name: string; price: Minor; cost: Minor })[];
  icon?: string; color?: string; warning?: string; ack?: boolean; price?: Minor; wholesale?: Minor;
}

/**
 * A kit (src/kits.js): a products record with a `kit` recipe and no stock of its own, saved with the Kit editor's checks,
 * words and audit (src/pages/Kits.jsx KitEditor save). Its price, cost and Rx are kept on the record as worked out now.
 */
export function saveKit(db: Sql, ctx: Ctx, f: KitInput): Rec {
  need(ctx, 'medicines.manage');
  const name = f.name.trim();
  const d = ctx.decimals;
  if (!name) throw new Refused('Give the kit a name');
  const stock = f.items.filter((i): i is { productId: string; qty: number } => !('service' in i));
  const services = f.items.filter((i): i is { service: true; name: string; price: Minor; cost: Minor } => 'service' in i);
  if (stock.some((i) => !i.productId)) throw new Refused('Choose the medicine on every line, or remove the empty lines');
  if (stock.some((i) => !(Number(i.qty) > 0))) throw new Refused('Every medicine needs a quantity of at least 1');
  if (services.some((i) => !String(i.name || '').trim())) throw new Refused('Name every service line (e.g. Testing fee)');
  if (!stock.length && !services.length) throw new Refused('A kit needs at least one medicine');
  if (new Set(stock.map((i) => i.productId)).size < stock.length) throw new Refused('A medicine is on two lines: put the whole quantity on one line');
  const all = listRecords(db, 'products').filter((p) => !p['deleted']);
  if (all.some((p) => p.id !== f.id && String(p['name'] ?? '').trim().toLowerCase() === name.toLowerCase())) throw new Refused(`There is already a medicine or kit called ${name}`);
  if (f.barcode?.trim() && all.some((p) => p.id !== f.id && p['barcode'] === f.barcode!.trim())) throw new Refused(`The barcode ${f.barcode} is already used`);
  const byId = new Map(all.filter((p) => !isKit(p)).map((p) => [p.id, p]));
  for (const i of stock) if (!byId.has(i.productId)) throw new Refused('A medicine in this kit is not on this device.');
  const kit = {
    items: f.items.map((i) => ('service' in i ? { service: true, name: String(i.name || '').trim(), price: major(i.price, d) || 0, cost: major(i.cost, d) || 0 } : { productId: i.productId, qty: Number(i.qty) || 0 })),
    icon: f.icon ?? 'package', color: f.color ?? '#be185d', warning: (f.warning ?? '').trim(), ack: !!f.ack && !!(f.warning ?? '').trim(),
    price: f.price ? major(f.price, d) : 0, wholesale: f.wholesale ? major(f.wholesale, d) : 0,
  };
  const id = f.id ?? ctx.uid();
  const v = kitView({ id, name, kit }, byId) as { generic: string; price: number; wholesale: number; cost: number; rx: boolean; components: { qty: number; name: string }[]; services: { name: string }[] };
  return transaction(db, () => {
    const w = writer(ctx);
    const old = getRecord(db, 'products', id);
    const used = new Set(all.map((p) => String(p['barcode'] ?? '')));
    let barcode = f.barcode?.trim() || String(old?.['barcode'] ?? '');
    // src/barcode.jsx newInternalBarcode: "20" + 10 digits, in-store range
    while (!barcode) { const c = '20' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0'); if (!used.has(c)) barcode = c; }
    const rec = putRecord(db, w, 'products', {
      ...(old ?? {}), id, name, kit, active: f.active !== false, barcode, form: 'Kit', unit: 'Kit', generic: v.generic, price: v.price, wholesale: v.wholesale, cost: v.cost, reorder: 0, rx: v.rx,
      ...(f.category !== undefined ? { category: f.category } : {}), ...(old?.['createdAt'] ? {} : { createdAt: ctx.now }),
    });
    const fmt = (n: number) => formatMoney(n, { currency: String(getRecord(db, 'settings', 'main')?.['currency'] ?? ''), decimals: d, locale: String(getRecord(db, 'settings', 'main')?.['locale'] || 'en-UG') }) as string;
    audit(db, w, ctx, old ? 'Kit changed' : 'Kit created', `${name}: ${[...v.components.map((c) => `${c.qty} × ${c.name}`), ...v.services.map((x) => x.name)].join(', ')} · price ${fmt(v.price)}${kit.price ? ' (fixed)' : ''}`);
    return rec;
  });
}

export function saveParty(db: Sql, ctx: Ctx, t: 'customers' | 'suppliers', p: { id?: string; name: string; phone?: string; email?: string; address?: string; notes?: string; allergies?: string; creditLimit?: Minor }): Rec {
  need(ctx, t === 'customers' ? 'customers' : 'suppliers', ...(t === 'suppliers' ? (['stock.receive'] as Permission[]) : []));
  if (!p.name.trim()) throw new Refused('A name is needed.');
  return transaction(db, () => {
    const w = writer(ctx);
    const old = p.id ? getRecord(db, t, p.id) : undefined;
    return putRecord(db, w, t, {
      ...(old ?? {}), id: p.id ?? ctx.uid(), name: p.name.trim(), phone: p.phone ?? '', email: p.email ?? '', address: p.address ?? '', notes: p.notes ?? '',
      ...(t === 'customers' ? { allergies: p.allergies ?? '', ...(p.creditLimit !== undefined ? { creditLimit: major(p.creditLimit, ctx.decimals) } : {}) } : {}),
      ...(old ? {} : { createdAt: ctx.now }),
    });
  });
}

// ---------------------------------------------------------------- receiving stock

export interface ReceiveLine { productId: string; name: string; qty: Micro; cost: Minor; batch: string; expiry: string }
export interface ReceiveInput { supplierId: string; invoice: string; date: string; lines: readonly ReceiveLine[]; paid: Minor; notes?: string }

/** A delivery: purchase record, a batch per line (reused when number and expiry match), Purchase movements. Atomic. */
export function receiveStock(db: Sql, ctx: Ctx, input: ReceiveInput): Rec {
  need(ctx, 'stock.receive');
  if (!input.lines.length) throw new Refused('Add at least one line.');
  for (const l of input.lines) {
    if (!(l.qty > 0)) throw new Refused(`${l.name}: the quantity must be more than 0.`);
    if (l.cost < 0) throw new Refused(`${l.name}: the cost cannot be negative.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.expiry)) throw new Refused(`${l.name}: the expiry date is needed (YYYY-MM-DD).`);
  }
  return transaction(db, () => {
    const w = writer(ctx);
    const d = ctx.decimals;
    const supplier = getRecord(db, 'suppliers', input.supplierId);
    const number = nextNumber(db, w, ctx.till, getRecord(db, 'branches', ctx.branchId), 'GRN');
    const lineTotals = input.lines.map((l) => times(l.cost, l.qty));
    const total = add(...lineTotals);
    if (input.paid < 0 || input.paid > total) throw new Refused('The amount paid must be between 0 and the total.');
    const batches = listRecords(db, 'batches');
    const items = input.lines.map((l) => {
      const code = l.batch.trim() || 'B' + input.date.replace(/-/g, '').slice(2);
      let b = batches.find((x) => x['productId'] === l.productId && x['batch'] === code && (x['expiry'] ?? '') === l.expiry);
      if (!b) {
        b = putRecord(db, w, 'batches', { id: ctx.uid(), productId: l.productId, batch: code, expiry: l.expiry, cost: major(l.cost, d), received: input.date });
        batches.push(b);
      }
      putMovement(db, w, { productId: l.productId, batchId: b.id, branchId: ctx.branchId, qty: l.qty, type: 'Purchase', ref: number, user: ctx.user.name });
      return { productId: l.productId, name: l.name, qty: l.qty / 1e6, cost: major(l.cost, d), batch: code, expiry: l.expiry, batchId: b.id };
    });
    const purchase = putRecord(db, w, 'purchases', {
      id: ctx.uid(), number, supplierId: input.supplierId, supplierName: supplier?.['name'] ?? '—', invoice: input.invoice.trim(), notes: (input.notes ?? '').trim(),
      date: input.date, receivedBy: ctx.user.name, total: major(total, d), paid: major(input.paid, d), branchId: ctx.branchId, items,
    });
    audit(db, w, ctx, 'Stock received', `${number} from ${String(purchase['supplierName'])}: ${items.length} lines, ${toMajorText(total, d)}`);
    return purchase;
  });
}

// ---------------------------------------------------------------- adjustments and counts

export const ADJUST_REASONS = ['Damaged', 'Expired', 'Lost or stolen', 'Found', 'Counting error', 'Returned by client', 'Other'] as const;

/** Add or remove stock of one batch, with a reason. Removing more than the batch holds is refused. */
export function adjustStock(db: Sql, ctx: Ctx, a: { productId: string; batchId: string | null; qty: Micro; reason: string; note?: string; type?: Extract<MovementType, 'Adjustment' | 'Expired write-off' | 'Stock count'> }): Rec {
  need(ctx, 'stock.adjust');
  const type = a.type ?? 'Adjustment';
  const problem = checkMovement({ type, qty: a.qty, reason: a.reason });
  if (problem === 'reason-missing') throw new Refused('Choose a reason for the change.');
  if (problem) throw new Refused(`This change cannot be recorded (${problem}).`);
  return transaction(db, () => {
    const w = writer(ctx);
    if (a.qty < 0) {
      const have = stockByBatch(db, a.productId, ctx.branchId).get(a.batchId ?? '') ?? 0;
      if (have + a.qty < 0) throw new Refused(`Only ${have / 1e6} in this batch: you cannot remove ${-a.qty / 1e6}.`);
    }
    const product = getRecord(db, 'products', a.productId);
    const m = putMovement(db, w, { productId: a.productId, batchId: a.batchId, branchId: ctx.branchId, qty: a.qty, type, ref: a.reason, user: ctx.user.name, reason: a.reason, ...(a.note ? { note: a.note } : {}) });
    audit(db, w, ctx, type === 'Expired write-off' ? 'Expired stock written off' : 'Stock adjusted', `${String(product?.['name'] ?? a.productId)}: ${a.qty > 0 ? '+' : ''}${a.qty / 1e6} (${a.reason})`);
    return m;
  });
}

/** Post a count: for each batch counted, one "Stock count" movement for the difference. Sales during the count are kept. */
export function postCount(db: Sql, ctx: Ctx, counts: readonly { productId: string; batchId: string | null; counted: Micro; expected: Micro }[], note = ''): Rec {
  need(ctx, 'stock.adjust');
  return transaction(db, () => {
    const w = writer(ctx);
    const number = nextNumber(db, w, ctx.till, getRecord(db, 'branches', ctx.branchId), 'SC');
    let changed = 0;
    for (const c of counts) {
      const diff = c.counted - c.expected;
      if (!diff) continue;
      putMovement(db, w, { productId: c.productId, batchId: c.batchId, branchId: ctx.branchId, qty: diff as Micro, type: 'Stock count', ref: number, user: ctx.user.name, reason: 'Stock count' });
      changed++;
    }
    const rec = putRecord(db, w, 'stockCounts', { id: ctx.uid(), number, date: ctx.now, by: ctx.user.name, branchId: ctx.branchId, lines: counts.length, changed, note, status: 'Posted' });
    audit(db, w, ctx, 'Stock count posted', `${number}: ${counts.length} counted, ${changed} changed`);
    return rec;
  });
}

// ---------------------------------------------------------------- returns (credit notes) and refunds
// Exactly today's rules (src/returns.js, src/kits.js, src/packs.js, unchanged) and today's save (src/pages/Sales.jsx
// doReturn / doRefund): everything back with nothing returned before refunds the whole sale (its status becomes
// "refunded"); anything else is a credit note of its own, the sale unchanged. Insured, split-payment, per-item VAT,
// pack and kit sales are handled by the same rules. One transaction: the record, its stock movements and the audit.

const returnsOfSale = (db: Sql, sale: Rec) => returnsOf(sale, listRecords(db, 'sales')) as Rec[];

/** What is left to return per line of a sale (src/returns.js returnable): { line, item, sold, returned, left, step } */
export function returnableLines(db: Sql, saleId: string): { line: number; item: Rec; sold: number; returned: number; left: number; step: number }[] {
  const sale = getRecord(db, 'sales', saleId);
  return sale ? returnable(sale, returnsOfSale(db, sale)) : [];
}

/** What a return would give back, before it is made (the refund sheet shows it) */
export function previewReturn(db: Sql, ctx: Ctx, saleId: string, picks: readonly { line: number; qty: number }[]) {
  const sale = getRecord(db, 'sales', saleId);
  if (!sale) return { ok: false, error: 'That sale was not found.', whole: false };
  const rets = returnsOfSale(db, sale);
  const open = returnable(sale, rets) as unknown[];
  // a sale with no lines left to pick (an old record without items) is refunded whole (RefundSheet.jsx refundMoney)
  const num = (v: unknown) => Number(v) || 0;
  const insurer = sale['insurance'] ? Math.max(0, num((sale['insurance'] as Rec)['share'])) : 0;
  const paid = num(sale['paid'] ?? sale['total']);
  const plan = (!rets.length && !open.length
    ? { ok: true, full: true, items: [], tenders: [], total: num(sale['total']), back: paid, insurer, unpaid: Math.max(0, num(sale['total']) - paid - insurer) }
    : planReturn(sale, rets, picks, ctx.decimals)) as { ok: boolean; full?: boolean; error?: string; back?: number };
  return { ...plan, whole: !rets.length && plan.ok && !!plan.full };
}

/** Refunds above this need a manager's approval (Settings: refundApproveAbove; 0 turns it off): RefundSheet.jsx */
export const REFUND_APPROVE_ABOVE = 100000;
export const refundLimit = (settings: Rec | undefined) => Number(settings?.['refundApproveAbove'] ?? REFUND_APPROVE_ABOVE) || 0;
/** May this person refund over the limit without another's approval? (src/stockcontrol.js isApprover) */
export const approverRole = (db: Sql, roleId: string) => !!isApprover({ role: roleId }, { roles: listRecords(db, 'roles') });
/** Can this sale be refunded or returned (Sales.jsx canRefund, less the permission) */
export function refundable(db: Sql, sale: Rec): boolean {
  return sale['status'] !== 'refunded' && !sale['returnOf'] && !sale['imported'] && !fullyReturned(sale, returnsOfSale(db, sale));
}

/**
 * A refund or return (Sales.jsx doRefund / doReturn, same records, words and audit). picks null: the whole sale.
 * approvedBy: the manager whose PIN or password the caller has already checked, when the money back is over the limit.
 */
export function returnSale(db: Sql, ctx: Ctx, saleId: string, picks: readonly { line: number; qty: number }[] | null, reason: string, approvedBy?: string): Rec {
  need(ctx, 'sales.refund');
  if (!reason.trim()) throw new Refused('Choose a reason for the refund.');
  const why = reason.trim();
  return transaction(db, () => {
    const w = writer(ctx);
    const set = getRecord(db, 'settings', 'main');
    const fmt = (v: number) => formatMoney(v, { currency: String(set?.['currency'] ?? ''), decimals: ctx.decimals, locale: String(set?.['locale'] || 'en-UG') }) as string;
    const cur = getRecord(db, 'sales', saleId);
    if (!cur || cur['returnOf']) throw new Refused('That sale was not found.');
    if (cur['status'] === 'refunded') throw new Refused(`${String(cur['number'])} was already refunded; nothing was changed`);
    if (cur['imported']) throw new Refused(`${String(cur['number'])} was copied from ${String(cur['imported'])}: refund it there.`);
    const rets = returnsOfSale(db, cur);
    // the whole sale asked for, but part of it came back since (another device): nothing is changed
    if (!picks && rets.length) throw new Refused(`Part of ${String(cur['number'])} was returned in the meantime; nothing was changed. Open it again to return what is left.`);
    if (!picks) picks = (returnable(cur, rets) as { line: number; left: number }[]).map((x) => ({ line: x.line, qty: x.left }));
    const branch = String(cur['branchId'] || 'main');
    const moveBack = (item: Rec, sign: 1 | -1, ref: string) => {
      for (const a of stockParts(item) as { productId: string; batchId: string | null; qty: number }[]) {
        const qty = sign * a.qty * (unitScaleAt(getRecord(db, 'products', a.productId), cur['date']) as number);
        if (qty) putMovement(db, w, { productId: a.productId, batchId: a.batchId, branchId: branch, qty: Math.round(qty * 1e6) as Micro, type: 'Refund', ref, user: ctx.user.name });
      }
    };
    const preview = previewReturn(db, ctx, saleId, picks);
    if (!preview.ok) throw new Refused(String(preview.error ?? 'Nothing to return.'));
    const limit = refundLimit(set);
    if (limit > 0 && (Number(preview.back) || 0) > limit && !approverRole(db, ctx.user.role.id) && !approvedBy) throw new Refused(`A manager must approve a refund over ${fmt(limit)}`);
    if (preview.whole) {
      // the whole sale, nothing returned before (Sales.jsx doRefund)
      const rec = putRecord(db, w, 'sales', { ...cur, status: 'refunded', refundedBy: ctx.user.name, refundedAt: ctx.now, refundReason: why.slice(0, 240), ...(approvedBy ? { refundApprovedBy: approvedBy } : {}) });
      for (const i of (cur['items'] as Rec[]) ?? []) moveBack(i, 1, String(cur['number']));
      audit(db, w, ctx, 'Refund', `${String(cur['number'])} · ${fmt(Number(cur['total']) || 0)}${why ? ' · ' + why : ''}${approvedBy ? ' · approved by ' + approvedBy : ''}`, branch);
      return rec;
    }
    // part of it: a credit note (Sales.jsx doReturn)
    const plan = planReturn(cur, rets, picks, ctx.decimals) as { ok: boolean; error?: string };
    if (!plan.ok) throw new Refused(String(plan.error));
    const number = nextNumber(db, w, ctx.till, getRecord(db, 'branches', branch), 'CN');
    const ret = putRecord(db, w, 'sales', { id: ctx.uid(), number, date: ctx.now, branchId: branch, cashier: ctx.user.name, ...(returnRecord as (s: Rec, p: unknown, o: object) => Record<string, unknown>)(cur, plan, { reason: why, approvedBy: approvedBy ?? null }) });
    for (const i of (ret['items'] as Rec[])) moveBack(i, -1, number);
    audit(db, w, ctx, 'Return', `${number} of ${String(cur['number'])}: ${(ret['items'] as Rec[]).map((i) => `${-Number(i['qty'])} × ${String(i['name'])}`).join(', ')} · ${fmt(-Number(ret['total']))} back${why ? ' · ' + why : ''}${approvedBy ? ' · approved by ' + approvedBy : ''}`, branch);
    return ret;
  });
}

// ---------------------------------------------------------------- shifts and expenses

export function openShift(db: Sql, ctx: Ctx, float: Minor): Rec {
  need(ctx, 'shifts', 'shifts.all');
  return transaction(db, () => {
    if (listRecords(db, 'shifts').some((s) => s['userId'] === ctx.user.id && !s['closedAt'])) throw new Refused('You already have an open shift.');
    const w = writer(ctx);
    return putRecord(db, w, 'shifts', { id: ctx.uid(), userId: ctx.user.id, user: ctx.user.name, branchId: ctx.branchId, openedAt: ctx.now, float: major(float, ctx.decimals), date: ctx.now });
  });
}

/** Cash expected in the drawer for a shift: float + cash sales − cash returns − cash expenses by that person since opening */
export function expectedCash(db: Sql, shift: Rec, decimals: number, until: string): Minor {
  const from = String(shift['openedAt']);
  const mine = (r: Rec, who: string, at: string) => r[who] === shift['user'] && String(r[at]) >= from && String(r[at]) <= until;
  let cash = minor(shift['float'], decimals);
  for (const s of listRecords(db, 'sales')) if (mine(s, 'cashier', 'date') && s['payment'] === 'Cash') cash = add(cash, minor(s['paid'], decimals));
  for (const e of listRecords(db, 'expenses')) if (mine(e, 'recordedBy', 'date') && (e['method'] ?? 'Cash') === 'Cash') cash = add(cash, minor(-Number(e['amount']), decimals));
  return cash;
}

export function closeShift(db: Sql, ctx: Ctx, counted: Minor, note = ''): Rec {
  need(ctx, 'shifts', 'shifts.all');
  return transaction(db, () => {
    const open = listRecords(db, 'shifts').find((s) => s['userId'] === ctx.user.id && !s['closedAt']);
    if (!open) throw new Refused('You have no open shift.');
    const w = writer(ctx);
    const d = ctx.decimals;
    const expected = expectedCash(db, open, d, ctx.now);
    const closed = putRecord(db, w, 'shifts', { ...open, closedAt: ctx.now, counted: major(counted, d), expected: major(expected, d), variance: major((counted - expected) as Minor, d), note });
    audit(db, w, ctx, 'Shift closed', `Expected ${toMajorText(expected, d)}, counted ${toMajorText(counted, d)}`);
    return closed;
  });
}

export function addExpense(db: Sql, ctx: Ctx, e: { date: string; category: string; description: string; amount: Minor; method: 'Cash' | 'Bank' | 'Mobile Money'; payee?: string }): Rec {
  need(ctx, 'finance');
  if (!(e.amount > 0)) throw new Refused('The amount must be more than 0.');
  if (!e.description.trim()) throw new Refused('Describe the expense.');
  return transaction(db, () => {
    const w = writer(ctx);
    const rec = putRecord(db, w, 'expenses', { id: ctx.uid(), date: e.date, category: e.category, description: e.description.trim(), amount: major(e.amount, ctx.decimals), method: e.method, payee: e.payee ?? '', recordedBy: ctx.user.name, branchId: ctx.branchId });
    audit(db, w, ctx, 'Expense recorded', `${e.description.trim()}: ${toMajorText(e.amount, ctx.decimals)}`);
    return rec;
  });
}

// ---------------------------------------------------------------- debts, settings

/** What a client owes (credit sales less what they paid, less payments) or what the pharmacy owes a supplier */
export function balanceOf(db: Sql, kind: 'customer' | 'supplier', partyId: string, decimals: number): Minor {
  let owed = 0;
  if (kind === 'customer') {
    for (const s of listRecords(db, 'sales')) if (s['customerId'] === partyId && s['status'] !== 'refunded' && !s['deleted']) owed += minor(s['total'], decimals) - minor(s['paid'] ?? s['total'], decimals);
  } else {
    for (const p of listRecords(db, 'purchases')) if (p['supplierId'] === partyId && !p['deleted']) owed += minor(p['total'], decimals) - minor(p['paid'] ?? p['total'], decimals);
  }
  for (const p of listRecords(db, 'payments')) if (p['kind'] === kind && p['partyId'] === partyId && !p['deleted']) owed -= minor(p['amount'], decimals);
  return owed as Minor;
}

/** A client paying off what they owe, or the pharmacy paying a supplier (the live app's `payments` record) */
export function recordPayment(db: Sql, ctx: Ctx, p: { kind: 'customer' | 'supplier'; partyId: string; amount: Minor; method: 'Cash' | 'Mobile Money' | 'Bank' | 'Card'; date: string; note?: string }): Rec {
  need(ctx, 'finance', p.kind === 'customer' ? 'customers' : 'suppliers');
  if (!(p.amount > 0)) throw new Refused('A payment is more than 0.');
  return transaction(db, () => {
    const owed = balanceOf(db, p.kind, p.partyId, ctx.decimals);
    if (p.amount > owed) throw new Refused(`Only ${toMajorText(Math.max(0, owed) as Minor, ctx.decimals)} is owed: check the amount.`);
    const party = getRecord(db, p.kind === 'customer' ? 'customers' : 'suppliers', p.partyId);
    const w = writer(ctx);
    const rec = putRecord(db, w, 'payments', { id: ctx.uid(), date: p.date, amount: major(p.amount, ctx.decimals), method: p.method, bankId: p.method === 'Cash' ? 'cash-drawer' : '', note: p.note ?? '', kind: p.kind, partyId: p.partyId, by: ctx.user.name, branchId: ctx.branchId });
    audit(db, w, ctx, p.kind === 'customer' ? 'Payment received' : 'Supplier paid', `${String(party?.['name'] ?? p.partyId)}: ${toMajorText(p.amount, ctx.decimals)} (${p.method})`);
    return rec;
  });
}

export const SETTINGS_FIELDS = ['name', 'address', 'phone', 'license', 'tin', 'receiptFooter', 'taxRate', 'defaultTaxCategory', 'expiryWarnDays'] as const;
/** The pharmacy's details and receipt text (settings.manage). Other settings are kept as they are. */
export function saveSettings(db: Sql, ctx: Ctx, changes: Partial<Record<(typeof SETTINGS_FIELDS)[number], string | number | boolean>>): Rec {
  need(ctx, 'settings.manage');
  if (changes.name !== undefined && !String(changes.name).trim()) throw new Refused('The pharmacy needs a name.');
  if (changes.taxRate !== undefined && !(Number(changes.taxRate) >= 0 && Number(changes.taxRate) <= 100)) throw new Refused('VAT is between 0 and 100 %.');
  if (changes.defaultTaxCategory !== undefined && !isTaxCategory(changes.defaultTaxCategory)) throw new Refused('Choose a VAT category.');
  return transaction(db, () => {
    const old = getRecord(db, 'settings', 'main') ?? { id: 'main' };
    const pick = Object.fromEntries(Object.entries(changes).filter(([k]) => (SETTINGS_FIELDS as readonly string[]).includes(k)));
    const w = writer(ctx);
    const rec = putRecord(db, w, 'settings', { ...old, ...pick, id: 'main' });
    audit(db, w, ctx, 'Settings changed', Object.keys(pick).join(', '));
    return rec;
  });
}
