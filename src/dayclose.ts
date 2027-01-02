// Closing a day (workplan step 18). An admin or manager closes a day for a branch; after that its money and stock
// records can't be changed or deleted from any device (the cloud refuses it). Owner's choices:
//   - something NEW dated in a closed day (a till that sold offline and reconnects later) is kept and flagged in
//     "Sales to check" as recorded after the day was closed, so no real sale is lost;
//   - a sale from a closed day can't be refunded or returned in part either (the owner, 2 Jan 2027; before that it was
//     allowed and flagged): an administrator reopens the day first;
//   - reopening a day needs an administrator and a reason, and is audited.
// A close also keeps a frozen copy of the day's totals, so the closed figures stay on record whatever happens later.
// Used by the React app, the cloud (worker/index.ts) and, in Dart, rxpos_flutter/lib/core/rules/day_close.dart.

/** Records a closed day protects. A stock movement that belongs to a document (a sale, a delivery…) follows it. */
export const LOCKED_TABLES = new Set(['sales', 'expenses', 'payments', 'bankTx', 'purchases', 'supplierReturns', 'movements', 'cashMoves']);
/** Movements with their own document: flagged through that document, not one by one */
export const DOCUMENT_MOVES = new Set(['Sale', 'Sale edit', 'Refund', 'Purchase', 'Purchase edit', 'Supplier return', 'Transfer in', 'Transfer out']);

import { totalByMethod } from './tenders.ts';
import { dayCash } from './cashmoves.ts';
import type { Db, DayOf, Sale } from './types.ts';

type Dated = { date?: unknown; branchId?: string | null; [field: string]: any } | null | undefined;
type DayCloseRec = { day?: string; branchId?: string | null; open?: boolean; [field: string]: any };

const MAIN = 'main';
export const closeId = (branchId: string | null | undefined, day: string): string => `${branchId || MAIN}:${day}`;

/** 1.57: a whole month locked at once. It is a close whose `day` is the month ('2026-11'), so the cloud, the rules and an
 *  administrator's unlock are exactly those of a closed day. */
export const isMonth = (day: unknown) => /^\d{4}-\d{2}$/.test(String(day || ''));

/** The set of closed `${branch}:${day}` keys from the dayCloses records (a reopened day is open again) */
export const closedSet = (closes: (DayCloseRec | null | undefined)[] | null | undefined): Set<string> => new Set((closes || []).filter((c) => c && c.day && !c.open).map((c) => closeId(c!.branchId, c!.day!)));

/**
 * The day a record belongs to: its `date` (an ISO time or a plain YYYY-MM-DD). dayOf turns a time into a local day
 * (the device's own on a device, Uganda time in the cloud). Null when the record has no date.
 */
export function recordDay(rec: Dated, dayOf: DayOf): string | null {
  const d = rec?.date;
  if (!d) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? String(d) : dayOf(d);
}

/** Is this record in a closed day? */
export const inClosedDay = (rec: Dated, closed: Set<string>, dayOf: DayOf): boolean => {
  const day = recordDay(rec, dayOf);
  return !!day && (closed.has(closeId(rec!.branchId, day)) || closed.has(closeId(rec!.branchId, day.slice(0, 7))));
};

/**
 * The day's totals at closing, kept on the close record: sales, by payment method (a split sale under each part),
 * refunds, returns of part of a sale (src/returns.ts, negative, on their own day), expenses, and the day's cash in and
 * out of the drawers (src/cashmoves.ts: `cash.net` is what the drawers should hold on top of their floats)
 */
export function daySnapshot(db: Db, branchId: string | null | undefined, day: string, dayOf: DayOf) {
  const at = (r: NonNullable<Dated>): boolean => (r.branchId || MAIN) === (branchId || MAIN) && recordDay(r, dayOf) === day;
  const all: Sale[] = (db.sales || []).filter(at);
  const sales = all.filter((s) => !s.returnOf), returns = all.filter((s) => s.returnOf);
  const done = [...sales.filter((s) => s.status !== 'refunded'), ...returns];
  const byPayment: Record<string, number> = {};
  for (const s of done) for (const [k, v] of totalByMethod(s)) byPayment[k || 'Other'] = (byPayment[k || 'Other'] || 0) + (Number(v) || 0);
  return {
    sales: sales.length - sales.filter((s) => s.status === 'refunded').length,
    total: done.reduce((a, s) => a + (Number(s.total) || 0), 0),
    byPayment,
    refunded: sales.filter((s) => s.status === 'refunded').length,
    ...(returns.length ? { returns: returns.length } : {}),
    expenses: (db.expenses || []).filter(at).reduce((a: number, e: { amount?: unknown }) => a + (Number(e.amount) || 0), 0),
    cash: dayCash(db, branchId, day, dayOf),
  };
}
