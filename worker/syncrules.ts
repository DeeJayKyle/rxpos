// Rules of the cloud's /api/sync loop (worker/index.ts sync) that need nothing but the change itself: taken out of
// the loop (1 Dec 2026 audit) so each can be read and tested on its own. Checked strictly (tsconfig.strict.json).
import { LOCKED_TABLES, DOCUMENT_MOVES, inClosedDay } from '../src/dayclose.ts';
import { sameRecord } from '../src/fieldmerge.ts';
import { isRefundOnly } from './policy.ts';

/** 1.3 how far ahead of server time a device's clock may be before it is clamped */
export const CLOCK_SKEW_MS = 5 * 60000;

/**
 * The time a change is stored under: the device's time, never more than CLOCK_SKEW_MS ahead of the server (a wrong
 * or future-dated clock would otherwise win last-writer-wins for good), always canonical ISO (rows are ordered by
 * comparing it as text, so "Jan 1 2000" would sort after every ISO time), and the server's time when it can't be read.
 * @param {unknown} at the change's `at` as the device sent it
 * @param {number} [now] server time (ms)
 * @returns {string}
 */
export function storedAt(at: unknown, now: number = Date.now()): string {
  const ms = Date.parse(String(at));
  return new Date(Math.min(Number.isFinite(ms) ? ms : now, now + CLOCK_SKEW_MS)).toISOString();
}

/**
 * Step 18: a closed day's records can't be changed or deleted; something new dated in it (a till that sold offline and
 * reconnects later) is kept and flagged for the owner. Since 1.63 (the owner's choice, 2 Jan 2027) its sales can't be
 * refunded or returned in part either, until an administrator reopens the day. An app from before 1.60 (its changes carry
 * no `g`) can't take a refused refund back with its stock, so what it sends is still kept and flagged.
 * @param {{ t: string, deleted?: boolean, rec?: any }} ch the change
 * @param {any} old the stored record (null/undefined when there is none)
 * @param {any} closed the pharmacy's closed days (src/dayclose.ts closedSet); falsy when none are closed
 * @param {(r: any) => string} localDay a record's day in the pharmacy's time
 * @param {any} [of] for a credit note: the stored sale it returns part of
 * @returns {'refuse' | 'closed-refund' | 'late' | null} refuse it, accept it and flag it, or nothing to do
 */
export function closedDayVerdict(ch: any, old: any, closed: any, localDay: (r: any) => string, of: any = null): 'refuse' | 'closed-refund' | 'late' | null {
  if (!closed || !LOCKED_TABLES.has(ch.t)) return null;
  const { rec } = ch, whole = typeof ch.g === 'string' && !!ch.g;
  if (ch.t === 'sales' && !ch.deleted && !old && rec?.returnOf && of && inClosedDay(of, closed, localDay)) return whole ? 'refuse' : 'closed-refund';
  /** @param {any} r */
  const bare = (r: any) => { const { updatedAt: _u, _f, ...x } = r || {}; return x; };
  if (old && inClosedDay(old, closed, localDay)) {
    const same = !ch.deleted && !!rec && sameRecord(bare(old), bare({ ...rec, id: old.id ?? rec.id }));
    const refund = ch.t === 'sales' && !ch.deleted && !!rec && isRefundOnly(old, rec);
    if (!same && !refund) return 'refuse';
    return refund ? (whole ? 'refuse' : 'closed-refund') : null;
  }
  if (!ch.deleted && rec && inClosedDay(rec, closed, localDay)) {
    if (old) return 'refuse'; // an open day's record moved back into a closed day
    return ch.t === 'movements' && DOCUMENT_MOVES.has(rec.type) ? null : 'late';
  }
  return null;
}
