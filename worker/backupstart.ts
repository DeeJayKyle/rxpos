// The nightly backup started on time (1.42, review item 11).
//
// The backup itself is the "Nightly cloud backup" GitHub Action (.github/workflows/backup.yml): it downloads the cloud,
// encrypts it and keeps it in R2. Its own schedule (22:41 UTC) was queued by GitHub for 3 to 19 hours every night in
// Nov and Dec 2026, so some nights had no backup for over a day. A run started on request (workflow_dispatch) starts
// within seconds, so the cloud's own 5-minute timer asks GitHub for it at 22:40 UTC (01:40 in Uganda). Tries again every
// 5 minutes until 23:00 if GitHub refuses; the Action's schedule stays as the fallback and skips itself when this run
// already happened. Needs the cloud secret GITHUB_BACKUP_TOKEN (a fine-grained token: this repository, Actions: write);
// without it nothing changes.

/** Is this UTC time in the window when the cloud starts the backup (22:40–22:59)? */
export const inBackupWindow = (at: Date) => at.getUTCHours() === 22 && at.getUTCMinutes() >= 40;

const KEY = 'backup_started';

/** Ask GitHub to run the backup now, once a night. Returns what happened, for the log. */
export async function startBackup(env: any, db: any, { now = new Date(), fetch: get = globalThis.fetch }: { now?: Date, fetch?: typeof fetch } = {}) {
  if (!env.GITHUB_BACKUP_TOKEN) return { skipped: 'no GITHUB_BACKUP_TOKEN' };
  const day = now.toISOString().slice(0, 10);
  const last = await db.prepare('SELECT v FROM owner_config WHERE k = ?1').bind(KEY).first('v');
  if (last === day) return { skipped: 'already started', day };
  const repo = env.GITHUB_REPO || 'DeeJayKyle/rxpos';
  const r = await get(`https://api.github.com/repos/${repo}/actions/workflows/backup.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GITHUB_BACKUP_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'rxpos-cloud', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (r.status !== 204) return { error: `GitHub answered ${r.status}`, day }; // tried again by the next 5-minute run
  await db.prepare('INSERT INTO owner_config (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2').bind(KEY, day).run();
  return { started: day };
}
