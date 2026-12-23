// Shift reports (11 Dec 2026, the owner: "after closing the shift, allow for auto generation of shift report that the
// user can view, download, print and access anytime. But the dispenser can't edit their shift. Only admin and
// pharmacist can do so").
//
// A closed shift keeps what happened in it (src/pages/Shifts.tsx shiftSummary, saved when it closes), so its report is
// made from the record alone and reads the same on any device, any day after. Whoever closes a shift sees its report
// straight away; every closed shift's report stays under Shifts → Report (print or PDF). A closed shift changes only
// with "Edit closed shifts" (src/access.ts; managers and pharmacists by default): the cloud refuses anyone else
// (worker/policy.ts), and each edit keeps what was there before, who changed it, when and why.

import { momoCashup, momoRows } from './cashup.ts';

export const NOTES = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];

/** Cash counted from the note counts (and the coins total) */
export const countedOf = (counts: any) => NOTES.reduce((a, n) => a + n * (Number(counts?.[n]) || 0), 0) + (Number(counts?.coins) || 0);

/** The lines of the drawer's cash, as on the open shift and the report */
export const cashRows = (c: any): [string, number][] => ([
  ['Opening float', c.float], ['Cash sales', c.sales], ['Cash refunds and returns', -(c.refunds + c.returns)],
  ['Debts paid in cash', c.debts], ['Paid in', c.paidIn], ['Paid out', -c.paidOut], ['Expenses and payments in cash', -c.spent],
] as [string, number][]).filter(([, v], i) => i < 2 || v);

/** May this person change this shift? Only a closed, counted shift, and only with "Edit closed shifts". */
export const canEditShift = (can: (p: string) => boolean, shift: any) => !!shift?.closedAt && !shift.rebuilt && can('shifts.edit');

/**
 * The report of a closed shift: [label, value, emphasis?] rows. showMoney false (no "See the cash expected in the
 * drawer"): the shift's money, the expected cash and the difference are left out (roles review, 30 Nov 2026), so the
 * report holds the sales count and what was counted.
 */
export function shiftReportRows(shift: any, fmt: (n: any) => string, showMoney: boolean): [string, string, boolean?][] {
  const s = shift.summary || {};
  const rows: [string, string, boolean?][] = [];
  if (!showMoney) {
    rows.push([`Sales`, String(s.count ?? 0)]);
    rows.push(['Opening float', fmt(shift.float || 0)]);
    rows.push(shift.rebuilt ? ['Cash count', 'none (rebuilt from sales)'] : ['Counted cash', fmt(shift.counted || 0), true]);
    return [...rows, ...momoRows(shift.momo, fmt, false)];
  }
  rows.push([`Sales (${s.count ?? 0})`, fmt(s.total || 0)]);
  for (const [k, v] of Object.entries(s.byMethod || {})) rows.push([`  ${k}`, fmt(v)]);
  rows.push(['On credit', fmt(s.credit || 0)]);
  if (s.insured > 0) rows.push(['Billed to insurers', fmt(s.insured)]);
  rows.push(['Discounts', fmt(s.discounts || 0)]);
  rows.push([`Refunds (${s.refunds || 0})`, fmt(s.refundTotal || 0)]);
  if (s.cash) for (const [k, v] of cashRows(s.cash)) rows.push([k, fmt(v)]);
  else rows.push(['Opening float', fmt(shift.float || 0)]);
  rows.push(['Expected cash', fmt(shift.expected || 0)]);
  if (shift.rebuilt) rows.push(['Cash count', 'none (rebuilt from sales)']);
  else {
    rows.push(['Counted cash', fmt(shift.counted || 0)]);
    rows.push([shift.variance === 0 ? 'BALANCED' : shift.variance > 0 ? 'OVER' : 'SHORT', fmt(Math.abs(shift.variance || 0)), true]);
  }
  rows.push(...momoRows(shift.momo, fmt, true));
  return rows;
}

/** The edits made to a closed shift, newest last, as lines for the report */
export const editLines = (shift: any, fmt: (n: any) => string, showMoney: boolean) => (shift.edits || []).map((e: any) =>
  `Edited by ${e.by} on ${String(e.at).slice(0, 16).replace('T', ' ')}: ${e.reason}${showMoney ? ` (count was ${fmt(e.counted || 0)})` : ''}${e.note !== undefined && e.note !== shift.note ? ` (note was "${e.note || ''}")` : ''}`);

/**
 * A closed shift after an edit of its cash count and note. Expected cash and the sales stay as saved at the close;
 * what was counted and the difference follow the new count. What it was before goes into `edits`.
 */
export function editedShift(shift: any, { counts, note, reason, momo }: any, by: string, at: string) {
  if (!shift?.closedAt) throw new Error('Only a closed shift can be edited');
  if (!String(reason || '').trim()) throw new Error('Say why the shift is changed');
  const counted = countedOf(counts);
  const was = { at, by, reason: String(reason).trim().slice(0, 200), counted: shift.counted, counts: shift.counts, note: shift.note, ...(shift.momo ? { momo: shift.momo } : {}) };
  const again = shift.momo ? { momo: momoCashup({ mtn: shift.momo.mtn?.expected, airtel: shift.momo.airtel?.expected, unknown: shift.momo.unknown }, momo || { mtn: shift.momo.mtn?.counted, airtel: shift.momo.airtel?.counted }) } : {};
  return { ...shift, ...again, counts, counted, variance: counted - (shift.expected || 0), note: String(note ?? '').trim().slice(0, 300), edits: [...(shift.edits || []), was] };
}
