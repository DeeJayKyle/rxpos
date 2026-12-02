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
// today's rules, unchanged (src/rules/README.md)
import { safetyCheck } from '../rules/clinical.js';
import { overLimit } from '../rules/credit.js';
import { cartSubtotal, round } from '../rules/money.js';
import { saleTax, categoryOf } from '../rules/tax.js';
import { balanceOf } from './ops.ts';

export interface SaleLine {
  productId: string;
  name: string;
  price: Minor;
  qty: Micro;
  discount?: Minor;
  cost?: Minor;
  /** sell from expired batches: only with a pharmacist's reason (written to the audit log) */
  allowExpired?: { reason: string };
  /** the batch a GS1 scan named: taken first when it is in stock (src/fefo.js preferFirst) */
  preferBatch?: string;
}

/** Controlled drugs register details (POS.jsx cdForm): asked once per sale that has a controlled medicine */
export interface ControlledDetails { patient: string; idNo: string; prescriber: string; prescriberReg: string; rxNo: string }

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
  controlled?: ControlledDetails;
  /** a major allergy or interaction (src/clinical.js) is charged only with the pharmacist's reason */
  safetyReason?: string;
  /** a credit sale over the client's limit: the reason, unless the user has Finance (src/credit.js) */
  creditOverReason?: string;
}

export interface SaleCtx {
  user: { id: string; name: string; role: Pick<Role, 'id' | 'permissions'> };
  branchId: string;
  /** this device's till number from the cloud; without one a sale cannot be numbered (the rebuild never guesses) */
  till: number;
  decimals: number;
  /** the pharmacy's VAT settings (settings.taxRate %, settings.defaultTaxCategory) for src/tax.js */
  vat?: { taxRate?: unknown; defaultTaxCategory?: unknown };
  /** YYYY-MM-DD in the pharmacy's time zone, for expiry */
  today: string;
  now: string;
  uid: () => string;
  /** the role's largest discount in % of the sale (src/access.js maxDiscountOf); null or absent: no limit */
  maxDiscountPct?: number | null;
}

export class SaleRefused extends Error {
  override name = 'SaleRefused';
  /** what the till must ask for before charging again (a reason, the register details) */
  readonly needs: 'controlled' | 'safetyReason' | 'creditOverReason' | undefined;
  constructor(message: string, needs?: 'controlled' | 'safetyReason' | 'creditOverReason') { super(message); this.needs = needs; }
}

export interface SaleResult { sale: Rec; duplicate: boolean }

const major = (m: Minor, d: number) => Number(toMajorText(m, d));
const major_ = major;
const toMinorN = (v: number, d: number) => Math.round(v * 10 ** d) as Minor;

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
    // money as today's till works it out (src/pages/POS.jsx with src/money.js and src/tax.js, unchanged): each line
    // rounded, the discount capped at the subtotal, VAT per item by each medicine's tax category, added to the price
    const d0 = ctx.decimals, f = 10 ** d0;
    const products = input.lines.map((l) => getRecord(db, 'products', l.productId));
    const wire = input.lines.map((l, k) => ({ price: l.price / f, qty: l.qty / 1e6, ...(l.discount ? { discount: l.discount / f } : {}), taxCategory: categoryOf(products[k], ctx.vat ?? {}) as string }));
    const subMajor = cartSubtotal(wire, d0) as number;
    const askedDisc = (input.discount ?? 0) / f;
    if (askedDisc < 0) throw new SaleRefused('The discount must be between 0 and the subtotal.');
    const discMajor = Math.max(0, Math.min(round(askedDisc, d0) as number, subMajor));
    const vat = saleTax(wire, { discount: discMajor, standardRate: Number(ctx.vat?.taxRate) || 0, decimals: d0 }) as { lines: { taxCategory: string; tax: number }[]; tax: number; breakdown: Rec[] };
    const totalMajor = round(subMajor - discMajor + vat.tax, d0) as number;
    const subtotal = toMinorN(subMajor, d0), discount = toMinorN(discMajor, d0), tax = toMinorN(vat.tax, d0), total = toMinorN(totalMajor, d0);
    if (discount > 0 && !can(ctx.user.role, 'pos.discount')) throw new SaleRefused(`${ctx.user.name} may not give discounts.`);
    // step 20: the role's discount ceiling (POS.jsx checkout, same rule and words)
    const maxDisc = ctx.maxDiscountPct;
    if (maxDisc != null && discMajor > 0 && subMajor > 0 && (discMajor / subMajor) * 100 > maxDisc + 1e-9) {
      throw new SaleRefused(`Your role may give at most ${maxDisc}% discount (${toMajorText(toMinorN(Math.floor((subMajor * maxDisc) / 100), d0), d0)} on this sale)`);
    }
    if (input.paid < 0 || input.paid > total) throw new SaleRefused('The amount paid must be between 0 and the total.');
    if (input.paid < total && input.payment !== 'Credit') throw new SaleRefused('Only a credit sale may be paid less than its total.');

    // the medicines as recorded (read above), not as the till says: controlled, Rx, generic, for the checks below
    const customer = input.customerId ? getRecord(db, 'customers', input.customerId) : undefined;
    if (input.payment === 'Credit' && (!input.customerId || input.customerId === 'walk-in')) throw new SaleRefused('Select a registered customer for a credit sale');
    const cdLines = input.lines.filter((_, k) => !!products[k]?.['controlled']);
    let controlled: ControlledDetails | undefined;
    if (cdLines.length) {
      const c = input.controlled;
      const t = (v: unknown) => String(v ?? '').trim();
      if (!c || !t(c.patient) || !t(c.idNo) || !t(c.prescriber) || !t(c.rxNo)) {
        throw new SaleRefused(`${cdLines.map((l) => l.name).join(', ')}: controlled drugs need the patient, their ID or phone, the prescriber and the prescription number for the register.`, 'controlled');
      }
      controlled = { patient: t(c.patient), idNo: t(c.idNo), prescriber: t(c.prescriber), prescriberReg: t(c.prescriberReg), rxNo: t(c.rxNo) };
    }
    // clinical safety (src/clinical.js, unchanged): a major finding needs the pharmacist's reason
    const safety = safetyCheck(input.lines.map((l, k) => ({ id: l.productId, name: l.name, ...(products[k] ?? {}) })), products.filter(Boolean), customer ?? null) as { level: string; findings: { level: string; text: string }[] };
    const majors = safety.findings.filter((f) => f.level === 'major').map((f) => f.text);
    if (majors.length && (input.safetyReason ?? '').trim().length < 3) throw new SaleRefused(majors.join('\n'), 'safetyReason');
    // credit limit (src/credit.js, unchanged): over it, Finance goes on, anyone else gives a reason
    let creditOver: { limit: number; owed: number; adds: number; finance?: true; reason?: string } | undefined;
    if (input.payment === 'Credit' && customer) { // the limit is the client's record's (none on this device: no limit, as live)
      const d0 = ctx.decimals;
      const over = overLimit({ limit: customer['creditLimit'], owed: balanceOf(db, 'customer', customer.id, d0) / 10 ** d0, total: major_(total, d0), tendered: major_(input.paid, d0) }) as { limit: number; owed: number; adds: number } | null;
      if (over && can(ctx.user.role, 'finance')) creditOver = { ...over, finance: true };
      else if (over) {
        const reason = (input.creditOverReason ?? '').trim();
        if (reason.length < 3) throw new SaleRefused(`${String(customer['name'])} owes ${toMajorText(toMinorN(over.owed, d0), d0)}. This sale adds ${toMajorText(toMinorN(over.adds, d0), d0)} on credit, over the limit of ${toMajorText(toMinorN(over.limit, d0), d0)}. Why sell on credit anyway? The reason is recorded in the audit log and the owner is told.`, 'creditOverReason');
        creditOver = { ...over, reason };
      }
    }

    // stock: first expiry first out, across lines of the same medicine (a used-map like POS.jsx `take`)
    const used = new Map<string, number>();
    const allocs: Allocation[][] = input.lines.map((l) => {
      const all = batchesOf(db, l.productId, ctx.branchId);
      const ordered = l.preferBatch ? [...all.filter((b) => b.id === l.preferBatch), ...all.filter((b) => b.id !== l.preferBatch)] : all;
      const list = ordered.map((b) => ({ ...b, qty: (b.qty - (used.get(b.id) ?? 0)) as Micro }));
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
      ...(products[k]?.['controlled'] ? { controlled: true } : {}),
      taxCategory: vat.lines[k]!.taxCategory, tax: vat.lines[k]!.tax,
      alloc: (allocs[k] ?? []).map((a) => ({ batchId: a.batchId, qty: a.qty / 1e6, batch: a.batch, expiry: a.expiry })),
    }));
    const sale = putRecord(db, w, 'sales', {
      id: input.id, number, date: ctx.now, type: input.type, branchId: ctx.branchId, items,
      subtotal: major(subtotal, d), discount: major(discount, d), tax: major(tax, d), total: major(total, d),
      payment: input.payment, paid: major(input.paid, d), tendered: major(input.tendered ?? input.paid, d),
      customerId: input.customerId || 'walk-in', customerName: input.customerName ?? 'Walk-in Customer',
      cashier: ctx.user.name, createdBy: ctx.user.id, status: 'completed',
      taxRate: Number(ctx.vat?.taxRate) || 0, taxBreakdown: vat.breakdown,
      bankId: 'cash-drawer', // src/finance.js CASH: cash and credit go to the till drawer; other accounts follow with Finance parity
      ...(controlled ? { controlled } : {}),
      ...(input.lines.some((l) => l.allowExpired) ? { expiredOverride: true } : {}),
      ...(creditOver ? { creditOver } : {}),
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
    if (creditOver) audit('Credit limit exceeded', `${number}: ${String(sale['customerName'])} owed ${toMajorText(toMinorN(creditOver.owed, d), d)}, + ${toMajorText(toMinorN(creditOver.adds, d), d)} on credit, limit ${toMajorText(toMinorN(creditOver.limit, d), d)}${creditOver.reason ? ' · ' + creditOver.reason : ''}`);
    const expired = input.lines.filter((l) => l.allowExpired);
    if (expired.length) audit('Expired stock sold', `${number}: ${expired.map((l) => `${l.name} (${l.allowExpired?.reason})`).join('; ')}`);

    if (majors.length) audit('Clinical warning overridden', `${number}: ${majors.join('; ')} · ${(input.safetyReason ?? '').trim()}`);
    return { sale, duplicate: false };
  });
}
