// Recording a sale (brief §4 and §6, matrix A1–A4, A13): the sale, its stock movements (first expiry first out), its
// receipt number and every outbox op are written in ONE transaction. A failure at any step stores nothing, so there is
// never a sale without its stock changes or the reverse. The same sale id twice (a double tap, a retry after a crash
// between commit and screen) records it once.
//
// What is written is the cloud's existing wire format (src/pages/POS.jsx, src/store.jsx move()), so the live cloud's
// write policy and the old app read it unchanged; amounts are worked out in integer minor units and only converted to
// the wire's major-unit numbers at the end.

import { transaction, type Sql } from './sql.ts';
import { getRecord, listRecords, putMovement, putRecord, stockByBatch, type Rec, type WriteCtx } from './records.ts';
import {
  add, lineTotal, sub, taxOf, toMajorText, ZERO, type Micro, type Minor, type RateBp,
} from '../domain/money.ts';
import { allocateFefo, type Allocation, type BatchStock } from '../domain/stock.ts';
import { can, type Role } from '../domain/permissions.ts';

export interface SaleLine {
  productId: string;
  name: string;
  price: Minor;
  qty: Micro;
  discount?: Minor;
  cost?: Minor;
  /** sell from expired batches: only with a pharmacist's reason (written to the audit log) */
  allowExpired?: { reason: string };
}

export type PaymentMethod = 'Cash' | 'Mobile Money' | 'Card' | 'Bank' | 'Credit';

export interface SaleInput {
  /** made by the till when the basket opens; the same id again is the same sale */
  id: string;
  type: 'retail' | 'wholesale';
  lines: readonly SaleLine[];
  discount?: Minor;
  payment: PaymentMethod;
  paid: Minor;
  tendered?: Minor;
  customerId?: string;
  customerName?: string;
}

export interface SaleCtx {
  user: { id: string; name: string; role: Pick<Role, 'id' | 'permissions'> };
  branchId: string;
  /** this device's till number from the cloud; without one a sale cannot be numbered (the rebuild never guesses) */
  till: number;
  decimals: number;
  tax?: { rate: RateBp; inclusive: boolean };
  /** YYYY-MM-DD in the pharmacy's time zone, for expiry */
  today: string;
  now: string;
  uid: () => string;
}

export class SaleRefused extends Error {
  override name = 'SaleRefused';
}

export interface SaleResult { sale: Rec; duplicate: boolean }

const major = (m: Minor, d: number) => Number(toMajorText(m, d));

export function branchCode(branch: Rec | undefined): string {
  const own = String(branch?.['code'] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (own) return own;
  const fromName = String(branch?.['name'] ?? '').toUpperCase().normalize('NFKD').replace(/[^A-Z0-9]/g, '').slice(0, 3);
  return fromName || 'BR';
}

/** The live app's document kinds (src/docnumbers.js DOC_KINDS) */
export type DocKind = 'R' | 'PF' | 'GRN' | 'PO' | 'TR' | 'SC' | 'RT' | 'CN';

/** Next document number on this till, counted in the same transaction (src/docnumbers.js nextNumber, same format) */
export function nextNumber(db: Sql, w: WriteCtx, till: number, branch: Rec | undefined, kind: DocKind = 'R'): string {
  const id = `till-${till}`;
  const cur = getRecord(db, 'counters', id) ?? { id, till };
  const n = (Number(cur[kind]) || 0) + 1;
  putRecord(db, w, 'counters', { ...cur, [kind]: n });
  return `${kind}-${branchCode(branch)}-${String(till).padStart(2, '0')}-${String(n).padStart(6, '0')}`;
}

function batchesOf(db: Sql, productId: string, branchId: string): BatchStock[] {
  const stock = stockByBatch(db, productId, branchId);
  return listRecords(db, 'batches')
    .filter((b) => b['productId'] === productId)
    .map((b) => ({ id: b.id, batch: String(b['batch'] ?? ''), expiry: String(b['expiry'] ?? ''), qty: (stock.get(b.id) ?? 0) as Micro }))
    .sort((a, b) => (a.expiry || '9999-99-99').localeCompare(b.expiry || '9999-99-99'));
}

export function recordSale(db: Sql, ctx: SaleCtx, input: SaleInput): SaleResult {
  const sellPerm = input.type === 'wholesale' ? 'pos.wholesale' : 'pos.sell';
  if (!can(ctx.user.role, sellPerm)) throw new SaleRefused(`${ctx.user.name} may not sell ${input.type}.`);
  if (!input.lines.length) throw new SaleRefused('The basket is empty.');
  if (!(ctx.till > 0)) throw new SaleRefused('This device has no till number yet: connect once so the cloud can give it one.');
  for (const l of input.lines) {
    if (!(l.qty > 0)) throw new SaleRefused(`${l.name}: the quantity must be more than 0.`);
    if (l.price < 0) throw new SaleRefused(`${l.name}: the price cannot be negative.`);
    if (l.allowExpired && !l.allowExpired.reason.trim()) throw new SaleRefused(`${l.name}: selling expired stock needs a reason.`);
  }

  return transaction(db, () => {
    const existing = getRecord(db, 'sales', input.id);
    if (existing) return { sale: existing, duplicate: true };

    const w: WriteCtx = { txn: ctx.uid(), at: ctx.now, uid: ctx.uid };
    const nets = input.lines.map((l) => lineTotal({ price: l.price, qty: l.qty, ...(l.discount ? { discount: l.discount } : {}) }));
    const subtotal = add(...nets);
    const discount = input.discount ?? ZERO;
    if (discount < 0 || discount > subtotal) throw new SaleRefused('The discount must be between 0 and the subtotal.');
    if (discount > 0 && !can(ctx.user.role, 'pos.discount')) throw new SaleRefused(`${ctx.user.name} may not give discounts.`);
    const afterDiscount = sub(subtotal, discount);
    const tax = ctx.tax ? taxOf(afterDiscount, ctx.tax.rate, ctx.tax.inclusive) : ZERO;
    const total = ctx.tax && !ctx.tax.inclusive ? add(afterDiscount, tax) : afterDiscount;
    if (input.paid < 0 || input.paid > total) throw new SaleRefused('The amount paid must be between 0 and the total.');
    if (input.paid < total && input.payment !== 'Credit') throw new SaleRefused('Only a credit sale may be paid less than its total.');

    // stock: first expiry first out, across lines of the same medicine (a used-map like POS.jsx `take`)
    const used = new Map<string, number>();
    const allocs: Allocation[][] = input.lines.map((l) => {
      const list = batchesOf(db, l.productId, ctx.branchId).map((b) => ({ ...b, qty: (b.qty - (used.get(b.id) ?? 0)) as Micro }));
      const a = allocateFefo(list, l.qty, ctx.today, !!l.allowExpired);
      for (const x of a) if (x.batchId) used.set(x.batchId, (used.get(x.batchId) ?? 0) + x.qty);
      return a;
    });

    const number = nextNumber(db, w, ctx.till, getRecord(db, 'branches', ctx.branchId));
    const d = ctx.decimals;
    const items = input.lines.map((l, k) => ({
      id: l.productId, name: l.name, price: major(l.price, d), qty: l.qty / 1e6,
      ...(l.cost !== undefined ? { cost: major(l.cost, d) } : {}),
      ...(l.discount ? { discount: major(l.discount, d) } : {}),
      alloc: (allocs[k] ?? []).map((a) => ({ batchId: a.batchId, qty: a.qty / 1e6, batch: a.batch, expiry: a.expiry })),
    }));
    const sale = putRecord(db, w, 'sales', {
      id: input.id, number, date: ctx.now, type: input.type, branchId: ctx.branchId, items,
      subtotal: major(subtotal, d), discount: major(discount, d), tax: major(tax, d), total: major(total, d),
      payment: input.payment, paid: major(input.paid, d), tendered: major(input.tendered ?? input.paid, d),
      customerId: input.customerId ?? '', customerName: input.customerName ?? 'Walk-in Customer',
      cashier: ctx.user.name, createdBy: ctx.user.id, status: 'completed',
    });

    input.lines.forEach((l, k) => {
      for (const a of allocs[k] ?? []) {
        putMovement(db, w, { productId: l.productId, batchId: a.batchId, branchId: ctx.branchId, qty: -a.qty as Micro, type: 'Sale', ref: number, user: ctx.user.name });
      }
    });

    const audit = (action: string, details: string) => putRecord(db, w, 'audit', {
      id: ctx.uid(), date: ctx.now, user: ctx.user.name, userId: ctx.user.id, action, details, branchId: ctx.branchId,
    });
    if (discount > 0) audit('Discount given', `${number}: ${toMajorText(discount, d)}`);
    const expired = input.lines.filter((l) => l.allowExpired);
    if (expired.length) audit('Expired stock sold', `${number}: ${expired.map((l) => `${l.name} (${l.allowExpired?.reason})`).join('; ')}`);

    return { sale, duplicate: false };
  });
}
