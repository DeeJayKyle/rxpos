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
import { formatMoney } from '../rules/money.js';
import { schemeChoices } from '../rules/insurance.js';
import { checkVoucher, pointsEntries } from '../rules/loyalty.js';
import { SPLIT } from '../rules/tenders.js';
import { priceSale, methodsOf, type PayMethod } from './pricing.ts';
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
  /** sold by a pack (strip, box… src/packs.js): qty stays in stock units, a whole number of packs, and `price` stays
   *  the unit price (the pack's ÷ its size); the item records the pack as today's till does (POS.jsx finalize) */
  pack?: { name: string; size: number };
}

/** Controlled drugs register details (POS.jsx cdForm): asked once per sale that has a controlled medicine */
export interface ControlledDetails { patient: string; idNo: string; prescriber: string; prescriberReg: string; rxNo: string }

/** A payment method's name from Settings → Payment methods (src/store.jsx DEFAULT_PAYMENT_METHODS), or 'Split' */
export type PaymentMethod = string;

export interface SaleInput {
  /** made by the till when the basket opens; the same id again is the same sale */
  id: string;
  type: 'retail' | 'wholesale';
  lines: readonly SaleLine[];
  discount?: Minor;
  payment: PaymentMethod;
  /** a credit sale: what is paid now (the rest goes on the client's account). Otherwise worked out (the amount due). */
  paid?: Minor;
  /** cash: what the client gave (absent: the exact amount) */
  tendered?: Minor;
  /** a split payment: the parts as typed, in the currency (src/tenders.js settleSplit) */
  parts?: { method: string; amount: number; ref?: string }[];
  /** loyalty points to spend (src/loyalty.js), and a voucher by its code */
  usePoints?: number;
  voucherCode?: string;
  /** an insured sale: the scheme ('insurerId|schemeId', src/insurance.js schemeChoices) and the member number */
  insurance?: { key: string; memberNo: string };
  proformaId?: string;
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
  /** the pharmacy's settings record (VAT, loyalty, payment methods, accounts, currency); absent in old tests: none */
  settings?: Record<string, unknown>;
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
    if (l.pack) {
      const size = Number(l.pack.size);
      if (!String(l.pack.name ?? '').trim() || !Number.isInteger(size) || size < 2) throw new SaleRefused(`${l.name}: a pack holds 2 or more units.`);
      if ((l.qty / 1e6) % size !== 0) throw new SaleRefused(`${l.name}: sold by the ${l.pack.name.toLowerCase()}, so a whole number of them (${size} each).`);
    }
  }
  if ((input.discount ?? 0) < 0) throw new SaleRefused('The discount must be between 0 and the subtotal.');

  return transaction(db, () => {
    const existing = getRecord(db, 'sales', input.id);
    if (existing) return { sale: existing, duplicate: true };

    const w: WriteCtx = { txn: ctx.uid(), at: ctx.now, uid: ctx.uid };
    const settings = ctx.settings ?? {};
    const d = ctx.decimals, f = 10 ** d;
    const fmt = (n: number) => formatMoney(n, { currency: String(settings['currency'] ?? ''), decimals: d, locale: String(settings['locale'] || 'en-UG') }) as string;
    // what the till says, checked against what this device holds: the medicines, the client, the scheme, the voucher
    const products = input.lines.map((l) => getRecord(db, 'products', l.productId));
    const customerId = input.customerId || 'walk-in';
    const customer = customerId !== 'walk-in' ? getRecord(db, 'customers', customerId) : undefined;
    const customerName = String(customer?.['name'] ?? input.customerName ?? 'Walk-in Customer');
    const methods = methodsOf(settings);
    if (input.payment !== SPLIT && !methods.some((m) => m.name === input.payment)) throw new SaleRefused(`${input.payment} is not one of this pharmacy's payment methods.`);
    let insured: { insurer: Rec; scheme: Rec } | null = null;
    if (input.insurance?.key) {
      const choice = (schemeChoices(listRecords(db, 'insurers')) as { key: string; insurer: Rec; scheme: Rec }[]).find((c) => c.key === input.insurance!.key);
      if (!choice) throw new SaleRefused('That insurance scheme is not on this device (or was archived).');
      insured = choice;
    }
    let voucher: Rec | null = null;
    if (input.voucherCode) {
      const r = checkVoucher(listRecords(db, 'vouchers'), input.voucherCode, ctx.today) as { ok: boolean; error?: string; voucher?: Rec };
      if (!r.ok) throw new SaleRefused(`${String(r.error)}. Remove it from the sale and charge again.`);
      if (r.voucher!['customerId'] && r.voucher!['customerId'] !== customerId) throw new SaleRefused(`Voucher ${String(r.voucher!['code'])} is for ${String(getRecord(db, 'customers', String(r.voucher!['customerId']))?.['name'] ?? 'another client')}: choose that client first`);
      voucher = r.voucher!;
    }
    const unitPrice = (l: SaleLine) => l.price / f;
    const pointsBalance = customer ? listRecords(db, 'sales').filter((x) => x['customerId'] === customer.id).flatMap((x) => pointsEntries(x) as { amount: number }[]).reduce((a, e) => a + e.amount, 0) : 0;
    const P = priceSale({
      lines: input.lines.map((l) => ({ id: l.productId, price: unitPrice(l), qty: l.qty / 1e6, ...(l.discount ? { discount: l.discount / f } : {}) })),
      products: new Map(input.lines.map((l, k) => [l.productId, products[k]])), settings, decimals: d, discount: (input.discount ?? 0) / f,
      customerId, pointsBalance, usePoints: Math.max(0, Math.floor(input.usePoints ?? 0)), voucher, scheme: insured?.scheme ?? null, methods,
      payment: input.payment, tendered: input.payment === SPLIT ? '' : typeOfMethod(methods, input.payment) === 'credit' ? (input.paid ?? 0) / f : input.tendered !== undefined ? input.tendered / f : '',
      parts: (input.parts ?? []).map((p) => ({ method: p.method, amount: p.amount, ...(p.ref ? { ref: p.ref } : {}) })),
    });
    if ((input.usePoints ?? 0) > 0 && P.rew.points < Math.floor(input.usePoints ?? 0)) throw new SaleRefused(`${customerName} has ${P.ptsBalance} points: fewer than the ${Math.floor(input.usePoints ?? 0)} asked for.`);

    // checkout's checks, in today's order and words (POS.jsx checkout)
    if (P.ptype === 'split' && !P.settled!.ok) throw new SaleRefused(String(P.settled!.error));
    if (P.onCredit && customerId === 'walk-in') throw new SaleRefused('Select a registered customer for a credit sale');
    if (settings['clientCapture'] === 'required' && customerId === 'walk-in') throw new SaleRefused('Choose or add the client for this sale');
    if (insured && customerId === 'walk-in') throw new SaleRefused('Choose the insured client for this sale');
    if (insured && !input.insurance!.memberNo.trim()) throw new SaleRefused(`Enter the client's ${String(insured.insurer['name'])} member number`);
    if (P.ptype === 'cash' && input.tendered !== undefined && P.change < 0) throw new SaleRefused(`Amount tendered is less than ${P.split ? 'the client pays' : 'the total'}`);
    if (P.disc > 0 && !can(ctx.user.role, 'pos.discount')) throw new SaleRefused(`${ctx.user.name} may not give discounts.`);
    const maxDisc = ctx.maxDiscountPct;
    if (maxDisc != null && P.disc > 0 && P.subtotal > 0 && !input.proformaId && (P.disc / P.subtotal) * 100 > maxDisc + 1e-9)
      throw new SaleRefused(`Your role may give at most ${maxDisc}% discount (${fmt(Math.floor((P.subtotal * maxDisc) / 100))} on this sale)`);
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
    // clinical safety (src/clinical.js): a major finding needs the pharmacist's reason
    const safety = safetyCheck(input.lines.map((l, k) => ({ id: l.productId, name: l.name, ...(products[k] ?? {}) })), products.filter(Boolean), customer ?? null) as { level: string; findings: { level: string; text: string }[] };
    const majors = safety.findings.filter((x) => x.level === 'major').map((x) => x.text);
    if (majors.length && (input.safetyReason ?? '').trim().length < 3) throw new SaleRefused(majors.join('\n'), 'safetyReason');
    // credit limit (src/credit.js): over it, Finance goes on, anyone else gives a reason
    let creditOver: { limit: number; owed: number; adds: number; finance?: true; reason?: string } | undefined;
    if (P.onCredit && customer) {
      const over = overLimit({ limit: customer['creditLimit'], owed: balanceOf(db, 'customer', customer.id, d) / f, total: P.due, tendered: P.ptype === 'split' ? P.settled!.paid : P.paid }) as { limit: number; owed: number; adds: number } | null;
      if (over && can(ctx.user.role, 'finance')) creditOver = { ...over, finance: true };
      else if (over) {
        const reason = (input.creditOverReason ?? '').trim();
        if (reason.length < 3) throw new SaleRefused(`${customerName} owes ${fmt(over.owed)}. This sale adds ${fmt(over.adds)} on credit, over the limit of ${fmt(over.limit)}. Why sell on credit anyway? The reason is recorded in the audit log and the owner is told.`, 'creditOverReason');
        creditOver = { ...over, reason };
      }
    }

    // stock: first expiry first out, across lines of the same medicine (POS.jsx finalize `take`)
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
    const items = input.lines.map((l, k) => ({
      taxCategory: P.vat.lines[k]!.taxCategory, tax: P.vat.lines[k]!.tax,
      id: l.productId, name: l.name, price: unitPrice(l), ...(l.cost !== undefined ? { cost: l.cost / f } : {}), qty: l.qty / 1e6,
      ...(l.discount ? { discount: l.discount / f } : {}),
      ...(products[k]?.['controlled'] ? { controlled: true } : {}),
      ...(l.pack ? { pack: { name: l.pack.name, size: Number(l.pack.size), count: l.qty / 1e6 / Number(l.pack.size), price: unitPrice(l) * Number(l.pack.size) } } : {}),
      alloc: (allocs[k] ?? []).map((a) => ({ batchId: a.batchId, qty: a.qty / 1e6, batch: a.batch, expiry: a.expiry })),
    }));
    const rew = P.rew;
    const sale = putRecord(db, w, 'sales', {
      id: input.id, number, date: ctx.now, type: input.type, branchId: ctx.branchId,
      items, subtotal: P.subtotal, discount: P.disc, tax: P.tax, taxRate: Number(settings['taxRate']) || 0, taxBreakdown: P.vat.breakdown, total: P.total, payment: input.payment, paid: P.paid,
      tendered: P.tendered, ...P.pay,
      customerId, customerName, cashier: ctx.user.name, createdBy: ctx.user.id, status: 'completed',
      ...(input.proformaId ? { proformaId: input.proformaId } : {}), ...(controlled ? { controlled } : {}), ...(input.lines.some((l) => l.allowExpired) ? { expiredOverride: true } : {}),
      ...(P.split && insured ? { insurance: { insurerId: insured.insurer.id, insurer: insured.insurer['name'], schemeId: insured.scheme.id, scheme: insured.scheme['name'], memberNo: input.insurance!.memberNo.trim(), share: P.split.insurer } } : {}),
      ...(creditOver ? { creditOver } : {}),
      ...(rew.total > 0 ? { rewards: { ...(rew.points ? { points: rew.points, pointsValue: rew.pointsValue } : {}), ...(voucher && rew.voucherValue ? { voucherId: voucher.id, voucherCode: voucher['code'], voucherValue: rew.voucherValue } : {}) } } : {}),
      ...(P.earns > 0 ? { pointsEarned: P.earns } : {}), ...(P.isMember && P.loyalty.on && (P.earns || rew.points || P.ptsBalance) ? { pointsBalance: P.ptsBalance - rew.points + P.earns } : {}),
    });

    if (voucher && rew.voucherValue) putRecord(db, w, 'vouchers', { ...voucher, usedAt: sale['date'], usedSaleId: sale.id, usedNumber: number, usedBy: ctx.user.name });
    input.lines.forEach((l, k) => {
      for (const a of allocs[k] ?? []) {
        putMovement(db, w, { productId: l.productId, batchId: a.batchId, branchId: ctx.branchId, qty: -a.qty as Micro, type: 'Sale', ref: number, user: ctx.user.name });
      }
    });
    if (input.proformaId) {
      const pf = getRecord(db, 'proformas', input.proformaId);
      if (pf) putRecord(db, w, 'proformas', { ...pf, status: 'Converted', saleNumber: number });
    }

    const audit = (action: string, details: string) => putRecord(db, w, 'audit', {
      id: ctx.uid(), date: ctx.now, user: ctx.user.name, userId: ctx.user.id, action, details, branchId: ctx.branchId,
    });
    if (P.disc > 0) audit('Discount given', `${number}: ${fmt(P.disc)}`);
    if (rew.points) audit('Loyalty points spent', `${number}: ${customerName}, ${rew.points} points = ${fmt(rew.pointsValue)}`);
    if (voucher && rew.voucherValue) audit('Voucher used', `${number}: ${String(voucher['code'])}, ${fmt(rew.voucherValue)}`);
    if (creditOver) audit('Credit limit exceeded', `${number}: ${customerName} owed ${fmt(creditOver.owed)}, + ${fmt(creditOver.adds)} on credit, limit ${fmt(creditOver.limit)}${creditOver.reason ? ' · ' + creditOver.reason : ''}`);
    const expired = input.lines.filter((l) => l.allowExpired);
    if (expired.length) audit('Expired stock sold', `${number}: ${expired.map((l) => `${l.name} (${l.allowExpired?.reason || 'no reason given'})`).join('; ')}`);
    if (majors.length) audit('Clinical warning overridden', `${number}: ${majors.join('; ')} · ${(input.safetyReason ?? '').trim()}`);
    return { sale, duplicate: false };
  });
}

const typeOfMethod = (methods: readonly PayMethod[], name: string) => methods.find((m) => m.name === name)?.type || 'other';
