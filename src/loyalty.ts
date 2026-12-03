// Loyalty points and vouchers (29 Nov 2026, from the ugapos.com / poscream.com review; the owner's pick).
//
// Points: a registered client (never the walk-in) earns points on what they pay, `spend` shillings per point, and can
// spend them at the till, each point worth `worth` shillings off the sale, from `minRedeem` points up. The owner turns it
// off or sets the rates in Settings → Loyalty & vouchers (settings.loyalty). A client's points are never stored as a
// running figure (two tills offline would overwrite each other): each sale carries what it earned (`pointsEarned`) and
// spent (`rewards.points`), and the balance is their sum (src/balances.ts, kind 'points'), so it is exact on every
// device, also one keeping recent history. A refund takes the earned points back and gives the spent ones back.
//
// Vouchers (table `vouchers`): a code worth a fixed amount off one sale, until its expiry date. Issued and cancelled by
// someone with "Loyalty vouchers"; the till marks one used by the sale that took it (worker/policy.ts lets a seller do
// only that). A voucher is used once: whatever is left of its value when a sale is smaller is not kept.
//
// A sale's rewards come off before tax, like a discount, but are kept apart from the discount (`rewards`), so the
// role's discount ceiling and the discount report and checks see only discounts given by staff.
import { round } from './money.ts';
import type { Num, Sale, Settings } from './types.ts';

export type LoyaltyCfg = { on: boolean; spend: number; worth: number; minRedeem: number };
export type Voucher = { id?: string; code?: string; value?: Num; expiry?: string; customerId?: string; cancelled?: boolean; usedAt?: string; usedSaleId?: string; usedNumber?: string; deleted?: boolean; [field: string]: any };
type PointsEntry = { kind: 'points'; key: string; date: string; amount: number };
type Finding = { kind: 'reward'; detail: string; amount: number };

export const LOYALTY_DEFAULTS = { on: true, spend: 1000, worth: 10, minRedeem: 100 };

const pos = (v: unknown, d: number): number => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : d; };
/** The pharmacy's loyalty rules, with defaults for anything not set */
export function loyaltyOf(settings: Settings | null | undefined): LoyaltyCfg {
  const l = settings?.loyalty || {};
  return { on: l.on !== false, spend: pos(l.spend, LOYALTY_DEFAULTS.spend), worth: pos(l.worth, LOYALTY_DEFAULTS.worth), minRedeem: Math.max(1, Math.floor(pos(l.minRedeem, LOYALTY_DEFAULTS.minRedeem))) };
}

const isClient = (id: unknown): boolean => id != null && id !== '' && id !== 'walk-in';

/** Points a payment of `amount` earns (whole points; none for the walk-in client or with loyalty off) */
export function pointsFor(amount: Num, cfg: LoyaltyCfg | null | undefined, customerId: unknown = 'x'): number {
  if (!cfg?.on || !isClient(customerId)) return 0;
  return Math.max(0, Math.floor((Number(amount) || 0) / cfg.spend + 1e-9));
}

/** What `points` are worth off a sale */
export const pointsValue = (points: Num, cfg: LoyaltyCfg, decimals: Num = 0): number => round(Math.max(0, Math.floor(Number(points) || 0)) * cfg.worth, decimals);

/**
 * The most points this client may spend on a sale of `amount` (before rewards): no more than they have, no more than
 * the sale is worth, and none below the minimum.
 */
export function maxRedeem(balance: Num, amount: Num, cfg: LoyaltyCfg | null | undefined): number {
  if (!cfg?.on) return 0;
  const most = Math.min(Math.floor(Number(balance) || 0), Math.floor((Number(amount) || 0) / cfg.worth + 1e-9));
  return most >= cfg.minRedeem ? most : 0;
}

/** The shillings a sale's rewards took off (points and voucher) */
export const rewardOf = (sale: Sale | null | undefined): number => (Number(sale?.rewards?.pointsValue) || 0) + (Number(sale?.rewards?.voucherValue) || 0);

/** A sale's points entries for one client: earned − spent on the sale's day; a refund reverses them on its day */
export function pointsEntries(r: Sale | null | undefined): PointsEntry[] {
  if (!r || r.deleted || r.returnOf || !isClient(r.customerId)) return [];
  const earned = Math.floor(Number(r.pointsEarned) || 0), used = Math.floor(Number(r.rewards?.points) || 0);
  if (!earned && !used) return [];
  const out: PointsEntry[] = [{ kind: 'points', key: r.customerId, date: r.date || '', amount: earned - used }];
  if (r.status === 'refunded') out.push({ kind: 'points', key: r.customerId, date: r.refundedAt || r.date || '', amount: used - earned });
  return out.filter((e) => e.amount);
}

// ---- vouchers ----
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L: read out over the phone or typed from a slip
/** A new voucher code, e.g. "V-7KQ2MX" */
export function voucherCode(): string {
  const b = new Uint8Array(6);
  globalThis.crypto.getRandomValues(b);
  return 'V-' + [...b].map((x) => ALPHABET[x % ALPHABET.length]).join('');
}
/** A code as typed or scanned → its stored form: capitals, no spaces, "V-" in front */
export function normCode(c: unknown): string {
  const t = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!t) return '';
  return 'V-' + (t.startsWith('V') && t.length === 7 ? t.slice(1) : t);
}

/** 'used' | 'cancelled' | 'expired' | 'active' on day `day` (YYYY-MM-DD) */
export function voucherState(v: Voucher, day: string): 'used' | 'cancelled' | 'expired' | 'active' {
  if (v.usedAt || v.usedSaleId) return 'used';
  if (v.cancelled) return 'cancelled';
  if (v.expiry && String(v.expiry).slice(0, 10) < day) return 'expired';
  return 'active';
}

/** Find a voucher by its code and say whether it can be used today: { ok, voucher?, error? } */
export function checkVoucher(vouchers: Voucher[] | null | undefined, code: unknown, day: string): { ok: boolean; voucher?: Voucher; error?: string } {
  const c = normCode(code);
  if (!c) return { ok: false, error: 'Enter the voucher code' };
  const v = (vouchers || []).find((x) => !x.deleted && normCode(x.code) === c);
  if (!v) return { ok: false, error: `No voucher ${c}` };
  const st = voucherState(v, day);
  if (st === 'used') return { ok: false, voucher: v, error: `Voucher ${v.code} was already used${v.usedNumber ? ` (${v.usedNumber})` : ''}` };
  if (st === 'cancelled') return { ok: false, voucher: v, error: `Voucher ${v.code} was cancelled` };
  if (st === 'expired') return { ok: false, voucher: v, error: `Voucher ${v.code} expired on ${String(v.expiry).slice(0, 10)}` };
  if (!(Number(v.value) > 0)) return { ok: false, voucher: v, error: `Voucher ${v.code} has no value` };
  return { ok: true, voucher: v };
}

/** What a voucher's record says it is (the till may change nothing of it but its use) */
export const voucherView = (v: Voucher | null | undefined): string => JSON.stringify([String(v?.code ?? ''), Number(v?.value) || 0, String(v?.expiry ?? ''), String(v?.customerId ?? ''), !!v?.cancelled]);
/** The till marking an unused voucher used by a sale, and nothing else */
export const isUseOnly = (old: Voucher | null | undefined, rec: Voucher | null | undefined): boolean => !!old && !!rec && !old.usedAt && !old.usedSaleId && !!rec.usedAt && !!rec.usedSaleId && voucherView(old) === voucherView(rec);

/**
 * A sale's rewards, worked out at the till: the voucher's value and the points' value come off `amount` (subtotal −
 * discount), never more than it. → { points, pointsValue, voucherValue, total } (total = what both take off)
 */
export function applyRewards({ amount, points = 0, voucher = null, cfg, decimals = 0 }: { amount: Num; points?: Num; voucher?: Voucher | null; cfg?: LoyaltyCfg | null; decimals?: Num }): { points: number; pointsValue: number; voucherValue: number; total: number } {
  let left = Math.max(0, Number(amount) || 0);
  const voucherValue = voucher ? round(Math.min(Number(voucher.value) || 0, left), decimals) : 0;
  left -= voucherValue;
  const p = Math.min(Math.floor(Number(points) || 0), Math.floor(left / (cfg?.worth || 1) + 1e-9));
  const pv = p > 0 ? pointsValue(p, cfg!, decimals) : 0;
  return { points: p > 0 ? p : 0, pointsValue: pv, voucherValue, total: voucherValue + pv };
}

/**
 * The cloud's check of a sale's rewards (worker/anomalies.ts): the voucher it names exists, was not cancelled, used by
 * another sale or past its expiry, and is worth what came off; the points came off at no more than the pharmacy's
 * rate. ctx: { voucher (the stored record, null when unknown, undefined when not looked up), cfg (loyaltyOf) }.
 * → [{ kind: 'reward', detail, amount }]
 */
export function rewardFindings(sale: Sale | null | undefined, { voucher, cfg }: { voucher?: Voucher | null; cfg?: LoyaltyCfg | null } = {}): Finding[] {
  const out: Finding[] = [];
  const r = sale?.rewards;
  if (!r) return out;
  const vv = Number(r.voucherValue) || 0, pv = Number(r.pointsValue) || 0, pts = Number(r.points) || 0;
  const say = (detail: string, amount: number): number => out.push({ kind: 'reward', detail, amount: Math.max(0, Math.round(amount)) });
  if (vv > 0 && voucher !== undefined) {
    const code = r.voucherCode || voucher?.code || '';
    if (!voucher) say(`Voucher ${code} taken off (${vv}) is not one the pharmacy issued`, vv);
    else {
      if (vv > (Number(voucher.value) || 0) + 1) say(`Voucher ${code} is worth ${voucher.value} but ${vv} came off`, vv - (Number(voucher.value) || 0));
      if (voucher.cancelled) say(`Voucher ${code} was cancelled`, vv);
      if (voucher.usedSaleId && String(voucher.usedSaleId) !== String(sale!.id)) say(`Voucher ${code} was already used by ${voucher.usedNumber || 'another sale'}`, vv);
      if (voucher.expiry && String(voucher.expiry).slice(0, 10) < String(sale!.date || '').slice(0, 10)) say(`Voucher ${code} had expired (${String(voucher.expiry).slice(0, 10)})`, vv);
    }
  }
  if (pv > 0 && cfg && pv > pts * cfg.worth + 1) say(`${pts} points came off as ${pv}, more than ${pts * cfg.worth} at the pharmacy's rate`, pv - pts * cfg.worth);
  if ((pv > 0 || pts > 0) && (!sale!.customerId || sale!.customerId === 'walk-in')) say('Points spent on a walk-in sale', pv);
  return out;
}

/** A sale's rewards as receipt lines: [[label, amount taken off]] */
export function rewardLines(sale: Sale | null | undefined): [string, number][] {
  const r = sale?.rewards || {};
  return [
    ...(Number(r.pointsValue) > 0 ? [[`Loyalty points (${Number(r.points).toLocaleString('en-US')})`, Number(r.pointsValue)] as [string, number]] : []),
    ...(Number(r.voucherValue) > 0 ? [[`Voucher ${r.voucherCode || ''}`.trim(), Number(r.voucherValue)] as [string, number]] : []),
  ];
}
/** The receipt's points line, e.g. "Points earned: 12 · Points balance: 340" ('' when the sale has none) */
export function pointsLine(sale: Sale | null | undefined): string {
  if (sale?.pointsBalance == null && !sale?.pointsEarned) return '';
  return [sale!.pointsEarned ? `Points earned: ${Number(sale!.pointsEarned).toLocaleString('en-US')}` : '', sale!.pointsBalance != null ? `Points balance: ${Number(sale!.pointsBalance).toLocaleString('en-US')}` : ''].filter(Boolean).join(' · ');
}
