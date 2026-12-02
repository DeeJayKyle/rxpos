// What a sale comes to and how it is paid, worked out exactly as today's till does (src/pages/POS.jsx, lines from
// "const money =" to finalize()), with today's rule modules unchanged: lines rounded and summed (money.js), the
// discount capped, loyalty points and a voucher off before tax (loyalty.js), VAT per item (tax.js), the insurer's
// share (insurance.js), and the payment: one method by its type, or split over several (tenders.js).
//
// One function for both sides: the till shows these figures, and the data worker works them out again from the stored
// medicines, client, scheme and voucher before it saves the sale, so a screen can never save other figures.
import { cartSubtotal, round } from '../rules/money.js';
import { saleTax, categoryOf } from '../rules/tax.js';
import { applyRewards, pointsFor, loyaltyOf } from '../rules/loyalty.js';
import { copayOf } from '../rules/insurance.js';
import { SPLIT, settleSplit } from '../rules/tenders.js';
import { CASH } from '../rules/finance.js';

export type Rec = Record<string, unknown> & { id: string };
export interface PayMethod { id?: string; name: string; type: 'cash' | 'momo' | 'credit' | 'other' | string }

/** src/store.jsx DEFAULT_PAYMENT_METHODS */
export const DEFAULT_PAYMENT_METHODS: readonly PayMethod[] = [
  { id: 'cash', name: 'Cash', type: 'cash' },
  { id: 'momo', name: 'Mobile Money', type: 'momo' },
  { id: 'card', name: 'Card', type: 'other' },
  { id: 'bank', name: 'Bank Transfer', type: 'other' },
  { id: 'insurance', name: 'Insurance', type: 'other' },
  { id: 'credit', name: 'Credit', type: 'credit' },
];

/** The till's payment methods (Settings → Payment methods), Mobile Money left out when its feature is off */
export function methodsOf(settings: Record<string, unknown>, momoOn = true): PayMethod[] {
  const own = settings['paymentMethods'] as PayMethod[] | undefined;
  return (own?.length ? own : DEFAULT_PAYMENT_METHODS).filter((m) => m.type !== 'momo' || momoOn);
}

export interface PriceLine { id: string; price: number; qty: number; discount?: number }
export interface PriceInput {
  lines: readonly PriceLine[];
  products: ReadonlyMap<string, Record<string, unknown> | undefined>;
  settings: Record<string, unknown>;
  decimals: number;
  discount: number;
  customerId: string;
  /** the client's points now (store.jsx customerPoints) */
  pointsBalance: number;
  usePoints: number;
  voucher: Record<string, unknown> | null;
  scheme: Record<string, unknown> | null;
  methods: readonly PayMethod[];
  /** a method's name, or 'Split' */
  payment: string;
  /** Cash: what was given ('' = the exact amount); Credit: what is paid now */
  tendered: string | number;
  parts: readonly { method: string; amount: string | number; ref?: string }[];
}

export function priceSale(x: PriceInput) {
  const money = x.decimals;
  const subtotal = cartSubtotal(x.lines, money) as number;
  const disc = Math.max(0, Math.min(round(Number(x.discount) || 0, money) as number, subtotal));
  const loyalty = loyaltyOf(x.settings) as { on: boolean; spend: number; worth: number; minRedeem: number };
  const isMember = !!x.customerId && x.customerId !== 'walk-in';
  const ptsBalance = isMember && loyalty.on ? x.pointsBalance : 0;
  const rew = applyRewards({ amount: subtotal - disc, points: Math.min(x.usePoints, ptsBalance), voucher: x.voucher, cfg: loyalty, decimals: money }) as { points: number; pointsValue: number; voucherValue: number; total: number };
  const vat = saleTax(x.lines.map((l) => ({ ...l, taxCategory: categoryOf(x.products.get(l.id), x.settings) })), { discount: disc + rew.total, standardRate: Number(x.settings['taxRate']) || 0, decimals: money }) as
    { lines: { taxCategory: string; taxable: number; tax: number }[]; tax: number; breakdown: Record<string, unknown>[] };
  const tax = vat.tax;
  const total = round(subtotal - disc - rew.total + tax, money) as number;
  const split = x.scheme ? (copayOf(x.scheme, total, money) as { copay: number; insurer: number }) : null;
  const due = split ? split.copay : total;
  const earns = pointsFor(due, loyalty, x.customerId) as number;
  const typeOf = (name: string) => x.methods.find((m) => m.name === name)?.type || 'other';
  const ptype = x.payment === SPLIT ? 'split' : typeOf(x.payment);
  const bankOf = (type: string) => (type === 'cash' || type === 'credit' ? CASH : String(x.settings['nonCashBankId'] || CASH));
  const settled = ptype === 'split'
    ? (settleSplit(x.parts.map((p) => ({ ...p, type: typeOf(p.method), bankId: bankOf(typeOf(p.method)) })), due, money) as
      { ok: boolean; error?: string; payments: { method: string; type: string; amount: number; bankId?: string }[]; paid: number; tendered: number; change: number; credit: number })
    : null;
  const credit = ptype === 'credit';
  const paid = ptype === 'split' ? settled!.paid : credit ? Math.min(Number(x.tendered) || 0, due) : due;
  const tendered = ptype === 'cash' ? Number(x.tendered) || due : ptype === 'split' ? settled!.tendered : paid;
  const change = ptype === 'cash' && x.tendered !== '' ? (Number(x.tendered) || 0) - due : 0;
  const pay = ptype === 'split'
    ? { payments: settled!.payments, bankId: settled!.payments.find((p) => p.bankId)?.bankId || CASH }
    : { bankId: ptype === 'cash' || credit ? CASH : String(x.settings['nonCashBankId'] || CASH) };
  const onCredit = credit || (ptype === 'split' && (settled?.credit ?? 0) > 0);
  return { subtotal, disc, loyalty, isMember, ptsBalance, rew, vat, tax, total, split, due, earns, ptype, settled, paid, tendered, change, pay, onCredit };
}
export type Priced = ReturnType<typeof priceSale>;
