// The 21:00 jobs, one pharmacy at a time, with retries (1 Dec 2026 audit, 17 Nov audit P2-9).
//
// The evening summaries and the scheduled Excel reports went through every pharmacy in one run. A run cut short by
// Cloudflare's limits, or a refused email (Brevo down for a minute), left the later pharmacies without their email and
// nothing tried again. Now each pharmacy's summary, and each report schedule, is one item in `nightly_runs` for that
// day: the 18:00 UTC run starts them and the 5-minute runs until 20:00 UTC pick up whatever is not done.
//
// - A try is counted BEFORE the item runs, so an item whose run was cut short counts too (no endless loop): at most
//   MAX_TRIES tries per item and day.
// - An item started less than BUSY_MS ago is left alone, so two runs (18:00 and its 5-minute twin) never send it twice.
// - Only a failure where nothing was sent is tried again: an email that reached some addresses is not re-sent to them.

export const NIGHTLY_DDL = 'CREATE TABLE nightly_runs (job TEXT NOT NULL, day TEXT NOT NULL, k TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, error TEXT, at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (job, day, k))';
export const MAX_TRIES = 3;
export const BUSY_MS = 8 * 60_000;

/** Is this UTC time inside the catch-up window (after the 18:00 run, before 20:00)? */
export const inCatchUp = (at: Date) => at.getUTCHours() === 19 || (at.getUTCHours() === 18 && at.getUTCMinutes() >= 10);

/**
 * The record of one job's items for one day. start(k) → true when the item should run now (and counts the try);
 * finish(k, ok, error) records how it went.
 */
export function nightlyLedger(db: any, job: string, day: string, { now = () => Date.now() }: Record<string, any> = {}) {
  return {
    async start(k: any) {
      const t = now();
      const r = await db.prepare(`INSERT INTO nightly_runs (job, day, k, tries, at) VALUES (?1, ?2, ?3, 1, ?4)
        ON CONFLICT (job, day, k) DO UPDATE SET tries = tries + 1, at = ?4 WHERE ok = 0 AND tries < ?5 AND at < ?6`)
        .bind(job, day, String(k), t, MAX_TRIES, t - BUSY_MS).run();
      return Number(r?.meta?.changes || 0) > 0;
    },
    async finish(k: any, ok: any, error = '') {
      await db.prepare('UPDATE nightly_runs SET ok = ?4, error = ?5, at = ?6 WHERE job = ?1 AND day = ?2 AND k = ?3')
        .bind(job, day, String(k), ok ? 1 : 0, String(error || '').slice(0, 300), now()).run();
    },
  };
}

/** Worth trying again: it failed and nothing reached anyone (a partly sent email is not re-sent) */
export const tryAgain = ({ error, sent = 0, smsSent = 0, thrown = false }: any) => thrown || (!!error && !sent && !smsSent && /^Brevo|SMS|fetch|network|timed? ?out/i.test(String(error)));
