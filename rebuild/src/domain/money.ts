// Money in integer minor units (ADR-0001 §3). No floating point touches a stored amount.
//
// A pharmacy's currency has `decimals` minor digits (UGX: 0, so one minor unit is one shilling). Every amount is a
// safe integer count of minor units. Quantities may be fractional (a split pack, a measured liquid), so they are
// carried as integer micro-units (1 unit = 1,000,000 micro) and products are taken in BigInt.
//
// Rounding is the existing app's rule (src/money.js): half away from zero, once per line and once per tax, so a sale
// and its refund round to the same magnitude.

/** An amount in minor units (a safe integer) */
export type Minor = number & { readonly __minor: unique symbol };
/** A quantity in micro-units (a safe integer, 1 unit = 1_000_000) */
export type Micro = number & { readonly __micro: unique symbol };

export const QTY_SCALE = 1_000_000n;
const MAX_DECIMALS = 4;

export class MoneyError extends Error {
  override name = 'MoneyError';
}

function safe(n: bigint, what: string): number {
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER)) throw new MoneyError(`${what} is too large`);
  return Number(n);
}

/** Integer division of a by b (b > 0), rounded half away from zero */
export function divRound(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new MoneyError('Division by a non-positive number');
  const neg = a < 0n;
  const abs = neg ? -a : a;
  const q = abs / b;
  const r = abs % b;
  const up = r * 2n >= b ? q + 1n : q;
  return neg ? -up : up;
}

function checkDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) throw new MoneyError(`Unsupported currency decimals: ${decimals}`);
}

/** Parse a decimal string exactly ("1250", "-3.5", "0.125") into an integer at `scale` digits, half away from zero */
function parseScaled(text: string, scale: number, what: string): bigint {
  const s = text.trim();
  const m = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new MoneyError(`Not a number: ${what} "${text}"`);
  const [, sign, whole = '0', frac = ''] = m;
  const digits = BigInt(whole + frac.padEnd(scale, '0').slice(0, scale));
  const rest = frac.slice(scale);
  const roundUp = rest.length > 0 && rest.charCodeAt(0) >= 53; // first dropped digit >= '5'
  const v = digits + (roundUp ? 1n : 0n);
  return sign === '-' ? -v : v;
}

/** An amount typed or stored in major units ("1,250" is not accepted: callers strip grouping) */
export function toMinor(major: string | number, decimals: number): Minor {
  checkDecimals(decimals);
  const text = typeof major === 'number' ? numberText(major) : major;
  return safe(parseScaled(text, decimals, 'amount'), 'Amount') as Minor;
}

/** A quantity in units (may be fractional) */
export function toMicro(qty: string | number): Micro {
  const text = typeof qty === 'number' ? numberText(qty) : qty;
  return safe(parseScaled(text, 6, 'quantity'), 'Quantity') as Micro;
}

/** Shortest exact decimal text of a JS number (rejects NaN and infinities) */
function numberText(n: number): string {
  if (!Number.isFinite(n)) throw new MoneyError(`Not a finite number: ${n}`);
  // toPrecision(15) drops binary noise (0.1 + 0.2 → "0.300000000000000"), then trailing zeros are removed
  const t = Math.abs(n) >= 1e21 ? n.toString() : Number(n.toPrecision(15)).toString();
  if (/e/i.test(t)) return n.toFixed(Math.min(20, Math.max(0, -Math.floor(Math.log10(Math.abs(n))) + 15)));
  return t;
}

/** Minor units back to a major-unit decimal string, exactly ("1250", "12.50") */
export function toMajorText(amount: Minor, decimals: number): string {
  checkDecimals(decimals);
  const neg = amount < 0;
  const abs = BigInt(Math.abs(amount)).toString().padStart(decimals + 1, '0');
  const txt = decimals ? `${abs.slice(0, -decimals)}.${abs.slice(-decimals)}` : abs;
  return neg ? `-${txt}` : txt;
}

export const add = (...xs: Minor[]): Minor => safe(xs.reduce((a, x) => a + BigInt(x), 0n), 'Sum') as Minor;
export const sub = (a: Minor, b: Minor): Minor => safe(BigInt(a) - BigInt(b), 'Difference') as Minor;
export const neg = (a: Minor): Minor => (a === 0 ? 0 : -a) as Minor;
export const ZERO = 0 as Minor;

/** price × qty, rounded once to minor units */
export function times(price: Minor, qty: Micro): Minor {
  return safe(divRound(BigInt(price) * BigInt(qty), QTY_SCALE), 'Line amount') as Minor;
}

/** A line's net after its amount discount. Never negative (src/money.js lineTotal). */
export function lineTotal(line: { price: Minor; qty: Micro; discount?: Minor }): Minor {
  const net = BigInt(price(line)) * BigInt(line.qty) - BigInt(line.discount ?? 0) * QTY_SCALE;
  return safe(net <= 0n ? 0n : divRound(net, QTY_SCALE), 'Line total') as Minor;
}
const price = (l: { price: Minor }): Minor => l.price;

/** The cart's subtotal: the sum of each line's rounded net */
export function cartSubtotal(lines: readonly { price: Minor; qty: Micro; discount?: Minor }[]): Minor {
  return add(...lines.map(lineTotal));
}

/** A tax rate in basis points (18% = 1800) */
export type RateBp = number & { readonly __bp: unique symbol };
export function rateBp(percent: string | number): RateBp {
  const v = parseScaled(typeof percent === 'number' ? numberText(percent) : percent, 2, 'tax rate');
  if (v < 0n || v > 100_00n) throw new MoneyError(`Tax rate out of range: ${percent}`);
  return Number(v) as RateBp;
}

/** Tax on a net amount, rounded once. inclusive: the net already contains the tax (it is extracted). */
export function taxOf(net: Minor, rate: RateBp, inclusive = false): Minor {
  if (!rate) return ZERO;
  const r = BigInt(rate);
  const t = inclusive ? divRound(BigInt(net) * r, 10_000n + r) : divRound(BigInt(net) * r, 10_000n);
  return safe(t, 'Tax') as Minor;
}

/** Price of one sub-unit when a pack of `perPack` is split, rounded to minor units */
export function unitPrice(packPrice: Minor, perPack: number): Minor {
  const n = Number.isInteger(perPack) && perPack > 0 ? BigInt(perPack) : 1n;
  return safe(divRound(BigInt(packPrice), n), 'Unit price') as Minor;
}

/**
 * Split an amount across weights so the parts add up exactly to the amount (largest remainder; ties to the earlier
 * part). Used for a sale discount's share per line and an insurer/patient split.
 */
export function allocate(amount: Minor, weights: readonly number[]): Minor[] {
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) throw new MoneyError('Weights must be non-negative integers');
  const total = weights.reduce((a, w) => a + BigInt(w), 0n);
  if (total === 0n) return weights.map(() => ZERO);
  const a = BigInt(amount);
  const sign = a < 0n ? -1n : 1n;
  const abs = a * sign;
  const base = weights.map((w) => (abs * BigInt(w)) / total);
  let left = abs - base.reduce((x, y) => x + y, 0n);
  const order = weights
    .map((w, i) => ({ i, rem: (abs * BigInt(w)) % total }))
    .sort((x, y) => (x.rem === y.rem ? x.i - y.i : x.rem > y.rem ? -1 : 1));
  for (const { i } of order) {
    if (left <= 0n) break;
    base[i] = (base[i] ?? 0n) + 1n;
    left -= 1n;
  }
  return base.map((b) => safe(b * sign, 'Share') as Minor);
}
