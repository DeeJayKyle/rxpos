// Mobile money at cash-up (23 Dec 2026): when a shift closes, the cashier types the MTN MoMo and Airtel Money totals
// from the till's phones, the same way the cash is counted: before seeing what the sales say. Each network's difference
// is saved on the shift ({ momo: { mtn: { expected, counted, variance }, airtel: … } }), goes into the audit log and
// the shift report, and reaches the owner's evening summary (worker/cashups.ts).
import { isSplit, tendersOf } from './tenders.ts';

export const NETWORKS: [('mtn' | 'airtel'), string][] = [['mtn', 'MTN MoMo'], ['airtel', 'Airtel Money']];
const MAIN = 'main';
const num = (v: any) => Number(v) || 0;

/** Does this pharmacy take mobile money at all? */
export const takesMomo = (settings: any) => !settings?.paymentMethods?.length || settings.paymentMethods.some((m: any) => m.type === 'momo');

/** A mobile money tender's network: the payment's own, else the method's name ("Airtel Money"), else not known */
const networkOf = (sale: any, method: string) => {
  const p = String(sale.momo?.provider || '').toLowerCase();
  if (p === 'mtn' || p === 'airtel') return p;
  return /airtel/i.test(method) ? 'airtel' : /mtn/i.test(method) ? 'mtn' : 'unknown';
};

/** The mobile money of one sale by network: { mtn, airtel, unknown } (negative for a return) */
export function momoOf(sale: any, settings: any): Record<string, number> {
  const out: Record<string, number> = { mtn: 0, airtel: 0, unknown: 0 };
  const type = (name: string) => settings?.paymentMethods?.find((m: any) => m.name === name)?.type || (/mobile money|momo|airtel/i.test(name) ? 'momo' : 'other');
  for (const t of tendersOf(sale)) if ((isSplit(sale) && t.type === 'momo') || type(t.method) === 'momo') out[networkOf(sale, t.method)]! += t.amount;
  return out;
}

/** What each network should show for a shift: its sales, less what was refunded or returned in it */
export function momoExpected(db: any, shift: any, end: string): { mtn: number; airtel: number; unknown: number } {
  const branch = shift.branchId || MAIN, out = { mtn: 0, airtel: 0, unknown: 0 };
  const inTime = (d: any) => String(d || '') >= shift.openedAt && String(d || '') <= end;
  const add = (s: any, sign: number) => { const m = momoOf(s, db.settings); out.mtn += sign * m.mtn!; out.airtel += sign * m.airtel!; out.unknown += sign * m.unknown!; };
  for (const s of db.sales || []) {
    if ((s.branchId || MAIN) !== branch) continue;
    if (s.cashier === shift.user && inTime(s.date)) add(s, 1); // a return is a sale with negative amounts
    if (s.status === 'refunded' && s.refundedBy === shift.user && inTime(s.refundedAt)) add(s, -1);
  }
  return out;
}

/** The momo part of a closed shift. typed: { mtn, airtel } as entered; an empty box is "not counted", never 0 */
export function momoCashup(expected: any, typed: any) {
  const part = (k: string) => {
    const blank = typed?.[k] === undefined || typed?.[k] === null || String(typed[k]).trim() === '';
    const counted = blank ? null : num(typed[k]);
    return { expected: num(expected?.[k]), counted, variance: counted === null ? null : counted - num(expected?.[k]) };
  };
  return { mtn: part('mtn'), airtel: part('airtel'), ...(num(expected?.unknown) ? { unknown: num(expected.unknown) } : {}) };
}

/** Is there anything to say about mobile money on this shift? */
export const hasMomo = (momo: any) => !!momo && (NETWORKS.some(([k]) => momo[k]?.expected || momo[k]?.counted != null) || !!momo.unknown);

/** "MTN MoMo: expected …, counted …, short …" for the audit log */
export const momoAudit = (momo: any, fmt: (n: any) => string) => NETWORKS.filter(([k]) => momo?.[k]?.expected || momo?.[k]?.counted != null).map(([k, label]) => {
  const p = momo[k];
  return `${label}: expected ${fmt(p.expected)}, ${p.counted === null ? 'not counted' : `counted ${fmt(p.counted)}, ${p.variance === 0 ? 'balanced' : `${p.variance > 0 ? 'over' : 'short'} ${fmt(Math.abs(p.variance))}`}`}`;
}).join('; ');

/** The lines of the shift report. showMoney false: only what was counted (as with the cash) */
export function momoRows(momo: any, fmt: (n: any) => string, showMoney: boolean): [string, string, boolean?][] {
  if (!hasMomo(momo)) return [];
  const rows: [string, string, boolean?][] = [];
  for (const [k, label] of NETWORKS) {
    const p = momo[k];
    if (!p || (!p.expected && p.counted === null)) continue;
    if (!showMoney) { rows.push([`Counted ${label}`, p.counted === null ? 'not counted' : fmt(p.counted)]); continue; }
    rows.push([`Expected ${label}`, fmt(p.expected)], [`Counted ${label}`, p.counted === null ? 'not counted' : fmt(p.counted)]);
    if (p.counted !== null) rows.push([`${label} ${p.variance === 0 ? 'balanced' : p.variance > 0 ? 'over' : 'short'}`, fmt(Math.abs(p.variance))]);
  }
  if (showMoney && momo.unknown) rows.push(['Mobile money, network not recorded', fmt(momo.unknown)]);
  return rows;
}
