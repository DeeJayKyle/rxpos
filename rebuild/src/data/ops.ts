// Everyday operations besides the sale (matrix B1, B3, B5, B10–B12, A15, A18, C1, C2, D1). Each one:
// checks the person's permission, writes everything it changes in ONE transaction with its outbox ops under one txn,
// keeps the cloud's wire format, and records who did it in the audit log.

import { transaction, type Sql } from './sql.ts';
import { getRecord, listRecords, putMovement, putRecord, stockByBatch, type Rec, type WriteCtx } from './records.ts';
import { nextNumber, type SaleCtx } from './sale.ts';
import { add, divRound, toMajorText, toMinor, times, type Micro, type Minor } from '../domain/money.ts';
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
const audit = (db: Sql, w: WriteCtx, ctx: Ctx, action: string, details: string) =>
  putRecord(db, w, 'audit', { id: ctx.uid(), date: ctx.now, user: ctx.user.name, userId: ctx.user.id, action, details, branchId: ctx.branchId });

// ---------------------------------------------------------------- medicines, customers, suppliers

export interface ProductInput { id?: string; name: string; generic?: string; form?: string; strength?: string; rx?: boolean; controlled?: boolean; category?: string; unit?: string; barcode?: string; price: Minor; wholesale?: Minor; cost?: Minor; reorderLevel?: number; supplierId?: string }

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
      ...(p.rx !== undefined ? { rx: p.rx } : {}), ...(p.controlled !== undefined ? { controlled: p.controlled } : {}),
      category: p.category ?? '', unit: p.unit ?? 'Tablet', barcode: p.barcode ?? '', price: major(p.price, d),
      ...(p.wholesale !== undefined ? { wholesale: major(p.wholesale, d) } : {}), ...(p.cost !== undefined ? { cost: major(p.cost, d) } : {}),
      reorderLevel: p.reorderLevel ?? 0, ...(p.supplierId ? { supplierId: p.supplierId } : {}),
    });
    audit(db, w, ctx, old ? 'Medicine edited' : 'Medicine added', rec['name'] as string);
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

// ---------------------------------------------------------------- returns (credit notes)
// The live rules (src/returns.js planReturn/returnRecord), in integer money: a credit note is a `sales` record with
// returnOf, the lines given back with negative quantities, and negative money worked out on everything returned so
// far, so returning the rest later brings the sale back to exactly zero. What the client still owes on a credit sale is
// cancelled first; only the rest is paid back. Stock goes back to the batches the line came from, the last batch
// first, never more than each gave (less earlier returns).

interface Alloc { batchId: string | null; qty: number; batch?: string; expiry?: string }
interface SaleItem { id: string; name: string; price: number; qty: number; discount?: number; alloc?: Alloc[]; pack?: unknown; kit?: unknown; [k: string]: unknown }

const returnsOf = (db: Sql, saleId: string) => listRecords(db, 'sales').filter((r) => r['returnOf'] === saleId && !r['deleted']);
const mic = (v: unknown) => Math.round((Number(v) || 0) * 1e6);

function returnedByLine(rets: readonly Rec[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of rets) for (const i of (r['items'] as { line?: number; qty: number }[] ?? [])) if (Number.isInteger(i.line)) m.set(i.line as number, (m.get(i.line as number) ?? 0) - mic(i.qty));
  return m;
}

/** What is left to return per line of a sale (quantities in micro units) */
export function returnableLines(db: Sql, saleId: string): { line: number; item: SaleItem; sold: Micro; left: Micro }[] {
  const sale = getRecord(db, 'sales', saleId);
  if (!sale) return [];
  const done = returnedByLine(returnsOf(db, saleId));
  return (sale['items'] as SaleItem[]).map((item, line) => {
    const sold = mic(item.qty);
    return { line, item, sold: sold as Micro, left: Math.max(0, sold - (done.get(line) ?? 0)) as Micro };
  });
}

/** Rounded a*b/c in integers (c > 0) */
const mulDiv = (a: number, b: number, c: number) => Number(divRound(BigInt(a) * BigInt(b), BigInt(c)));

export function returnSale(db: Sql, ctx: Ctx, saleId: string, lines: readonly { line: number; qty: Micro }[], reason: string, approvedBy?: string): Rec {
  need(ctx, 'sales.refund', 'sales.edit');
  if (!reason.trim()) throw new Refused('Give the reason for the return.');
  return transaction(db, () => {
    const w = writer(ctx);
    const d = ctx.decimals;
    const sale = getRecord(db, 'sales', saleId);
    if (!sale || sale['returnOf']) throw new Refused('That sale was not found.');
    if (sale['status'] === 'refunded') throw new Refused('This sale was already refunded.');
    const items = sale['items'] as SaleItem[];
    if (sale['insurance'] || sale['payments'] || sale['taxBreakdown'] || items.some((i) => i.pack || i.kit))
      throw new Refused('Returns of insured, split-payment, per-item VAT or pack/kit sales are not built in the new app yet: use the current app.');
    const rets = returnsOf(db, saleId);
    const done = returnedByLine(rets);
    const want = new Map<number, number>();
    for (const l of lines) {
      if (!l.qty) continue;
      const item = items[l.line];
      const left = item ? mic(item.qty) - (done.get(l.line) ?? 0) : 0;
      if (!item || left <= 0) throw new Refused('That line has nothing left to return.');
      if (l.qty < 0) throw new Refused('A quantity to return is less than 0.');
      if (l.qty + (want.get(l.line) ?? 0) > left) throw new Refused(`${item.name}: only ${left / 1e6} left to return.`);
      want.set(l.line, (want.get(l.line) ?? 0) + l.qty);
    }
    if (!want.size) throw new Refused('Choose what is returned.');

    // value of returned lines (×1e6 for precision), cumulative before and after this return
    const lineNet = (i: SaleItem) => times(minor(i.price, d), mic(i.qty) as Micro) - minor(i.discount ?? 0, d);
    const value = (qtyOf: (n: number) => number) => items.reduce((a, i, n) => a + (mic(i.qty) ? mulDiv(lineNet(i) * 1e6, Math.min(mic(i.qty), qtyOf(n)), mic(i.qty)) : 0), 0);
    const qBefore = (n: number) => done.get(n) ?? 0, qAfter = (n: number) => (done.get(n) ?? 0) + (want.get(n) ?? 0);
    const full = items.every((i, n) => qAfter(n) >= mic(i.qty));
    const subtotal = minor(sale['subtotal'], d), discount = minor(sale['discount'], d), tax = minor(sale['tax'], d), total = minor(sale['total'], d);
    const paid = minor(sale['paid'] ?? sale['total'], d);
    const owed = Math.max(0, total - paid);
    const cum = (v6: number, all: boolean) => {
      if (all) return { sub: subtotal, disc: discount, tax, total, unpaid: owed, back: paid };
      const sub = Number(divRound(BigInt(v6), 1000000n));
      const disc = subtotal > 0 ? mulDiv(discount, v6, subtotal * 1e6) : 0;
      const tx = subtotal > 0 ? mulDiv(tax, v6, subtotal * 1e6) : 0;
      const tot = sub - disc + tx;
      const unpaid = Math.min(owed, Math.max(0, tot));
      return { sub, disc, tax: tx, total: tot, unpaid, back: Math.max(0, tot) - unpaid };
    };
    const A = cum(value(qBefore), false), B = cum(value(qAfter), full);
    const delta = (k: keyof typeof A) => (B[k] - A[k]) as Minor;

    const number = nextNumber(db, w, ctx.till, getRecord(db, 'branches', ctx.branchId), 'CN');
    const branchId = String(sale['branchId'] || ctx.branchId);
    const out: Record<string, unknown>[] = [];
    for (const [line, q] of [...want].sort((x, y) => x[0] - y[0])) {
      const item = items[line] as SaleItem;
      // what earlier returns of this line put back, per batch
      const back = new Map<string, number>();
      for (const r of rets) for (const i of (r['items'] as SaleItem[])) if (i['line'] === line) for (const a of i.alloc ?? []) back.set(a.batchId ?? '', (back.get(a.batchId ?? '') ?? 0) - mic(a.qty));
      const sources = (item.alloc?.length ? item.alloc : [{ batchId: null, qty: 0 }]).map((a) => {
        const k = a.batchId ?? '';
        const b = Math.min(mic(a.qty), back.get(k) ?? 0);
        back.set(k, (back.get(k) ?? 0) - b);
        return { ...a, left: mic(a.qty) - b };
      });
      const alloc: Alloc[] = [];
      let rest = q;
      for (const s of [...sources].reverse()) {
        if (rest <= 0) break;
        const take = Math.min(rest, s.left);
        if (take > 0) { alloc.push({ batchId: s.batchId ?? null, ...(s.batch ? { batch: s.batch } : {}), ...(s.expiry ? { expiry: s.expiry } : {}), qty: -take / 1e6 }); rest -= take; }
      }
      if (rest > 0) alloc.push({ batchId: sources.at(-1)?.batchId ?? null, qty: -rest / 1e6 });
      for (const a of alloc) putMovement(db, w, { productId: item.id, batchId: a.batchId, branchId, qty: mic(-a.qty) as Micro, type: 'Refund', ref: number, user: ctx.user.name });
      const { alloc: _old, ...rest2 } = item;
      out.push({ ...rest2, line, qty: -q / 1e6, alloc });
    }
    const neg = (m: Minor) => (m ? -major(m, d) : 0);
    const cn = putRecord(db, w, 'sales', {
      id: ctx.uid(), number, date: ctx.now, branchId, cashier: ctx.user.name,
      returnOf: saleId, returnOfNumber: sale['number'], type: sale['type'] || 'retail', customerId: sale['customerId'], customerName: sale['customerName'],
      items: out, subtotal: neg(delta('sub')), discount: neg(delta('disc')), tax: neg(delta('tax')), total: neg(delta('total')),
      paid: neg(delta('back')), tendered: neg(delta('back')), payment: sale['payment'], ...(sale['bankId'] ? { bankId: sale['bankId'] } : {}),
      status: 'completed', refundReason: reason.trim().slice(0, 240), ...(approvedBy ? { refundApprovedBy: approvedBy } : {}),
    });
    audit(db, w, ctx, 'Return', `${number} of ${String(sale['number'])}: ${out.map((i) => `${-Number(i['qty'])} × ${String(i['name'])}`).join(', ')} · ${toMajorText(delta('total'), d)} back · ${reason.trim()}`);
    return cn;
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

export const SETTINGS_FIELDS = ['name', 'address', 'phone', 'license', 'tin', 'receiptFooter', 'taxRate', 'taxInclusive', 'expiryWarnDays'] as const;
/** The pharmacy's details and receipt text (settings.manage). Other settings are kept as they are. */
export function saveSettings(db: Sql, ctx: Ctx, changes: Partial<Record<(typeof SETTINGS_FIELDS)[number], string | number | boolean>>): Rec {
  need(ctx, 'settings.manage');
  if (changes.name !== undefined && !String(changes.name).trim()) throw new Refused('The pharmacy needs a name.');
  if (changes.taxRate !== undefined && !(Number(changes.taxRate) >= 0 && Number(changes.taxRate) <= 100)) throw new Refused('VAT is between 0 and 100 %.');
  return transaction(db, () => {
    const old = getRecord(db, 'settings', 'main') ?? { id: 'main' };
    const pick = Object.fromEntries(Object.entries(changes).filter(([k]) => (SETTINGS_FIELDS as readonly string[]).includes(k)));
    const w = writer(ctx);
    const rec = putRecord(db, w, 'settings', { ...old, ...pick, id: 'main' });
    audit(db, w, ctx, 'Settings changed', Object.keys(pick).join(', '));
    return rec;
  });
}
