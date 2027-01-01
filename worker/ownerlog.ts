// The owner console's own records (1.59, asked for by the owner on 1 Jan 2027):
//  • owner_log      everything done in the console: when, what, to which pharmacy, signed in how and from where
//  • usage_daily    about how many cloud requests each pharmacy made each day (1 request in SAMPLE is written, as SAMPLE)
//  • tenant_stats   the front page's counts, kept for a while so opening the console doesn't count every record again
// None of it is pharmacy data; no secret, password or key is ever written here.
export const OWNER_DDL: Record<string, string[]> = {
  owner_log: ['CREATE TABLE owner_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, tenant TEXT, name TEXT, action TEXT NOT NULL, details TEXT, via TEXT, ip TEXT, n INTEGER NOT NULL DEFAULT 1, before TEXT)',
    'CREATE INDEX owner_log_at ON owner_log(at)'],
  usage_daily: ['CREATE TABLE usage_daily (day TEXT NOT NULL, tenant TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, tenant, kind))'],
  tenant_stats: ['CREATE TABLE tenant_stats (tenant TEXT PRIMARY KEY, stats TEXT NOT NULL, at INTEGER NOT NULL)'],
};

/** One line in the owner's log. Never throws: what was done is done, whether or not it could be noted. */
export async function ownerLog(env: any, e: { id?: string; tenant?: string; name?: string; action: string; details?: string; via?: string; ip?: string; n?: number; before?: any }) {
  const cut = (v: any, max: number) => (v == null || v === '' ? null : String(v).slice(0, max));
  try {
    await env.DB.prepare(`INSERT INTO owner_log (id, at, tenant, name, action, details, via, ip, n, before) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
      ON CONFLICT(id) DO UPDATE SET n = n + excluded.n, at = excluded.at`)
      .bind(e.id || crypto.randomUUID(), new Date().toISOString(), cut(e.tenant, 60), cut(e.name, 80), String(e.action).slice(0, 80), cut(e.details, 500), cut(e.via, 30), cut(e.ip, 64), e.n ?? 1,
        e.before ? cut(JSON.stringify(e.before), 20000) : null).run();
  } catch (err: any) { console.warn('owner log not written', err.message); }
}

/** GET /api/owner/log?tenant=&before=<at> → the newest 100 lines */
export async function readOwnerLog(db: any, tenant: string, before: string) {
  const { results } = await db.prepare(`SELECT id, at, tenant, name, action, details, via, ip, n, before FROM owner_log WHERE (?1 = '' OR tenant = ?1) AND (?2 = '' OR at < ?2) ORDER BY at DESC LIMIT 101`).bind(tenant, before).all();
  const rows = (results || []).slice(0, 100);
  return { rows: rows.map((r: any) => ({ ...r, before: r.before || undefined })), more: (results || []).length > 100 };
}

const FIELD: Record<string, string> = { name: 'name', slug: 'web address', status: 'status', features: 'features', notes: 'notes', plan: 'plan', branding: 'logo and themes', settings: 'shared defaults' };
/** What a console request did, in words, or null when it is not worth a line (reads, the nightly job, previews) */
export function describe(parts: string[], method: string, body: any, was: any = {}) {
  if (method !== 'POST') return null;
  const [a, , sub, id, act] = parts;
  if (a === 'account') {
    if (body.password != null) return { action: 'Owner password changed' };
    return { action: 'Owner sign-in settings changed', details: Object.keys(body).filter((k) => !/secret/i.test(k)).join(', ') };
  }
  if (a === 'support') return { action: 'Support details changed' };
  if (a === 'restore') return body.part === 'records' ? { action: 'Whole-cloud backup put back', details: 'records', n: (body.rows || []).length } : { action: 'Whole-cloud backup put back', details: String(body.part || '') };
  if (a === 'move-to-turso') return { action: 'Database copied to Turso', details: String(body.step || 'records') };
  if (a !== 'tenants') return null;
  if (!parts[1]) return { action: 'Pharmacy created', details: String(body.slug || '') };
  if (!sub) {
    if (body.status && body.status !== was.status) return { action: body.status === 'suspended' ? 'Pharmacy suspended' : 'Pharmacy switched on again' };
    if (body.features) {
      const old = was.features || {}, changed = Object.keys(body.features).filter((k) => (old[k] !== false) !== (body.features[k] !== false));
      return { action: 'Features changed', details: changed.map((k) => `${k} ${body.features[k] === false ? 'off' : 'on'}`).join(', ') || 'nothing different' };
    }
    if (body.plan !== undefined) return { action: 'Plan changed', details: body.plan ? `${body.plan.name || 'plan'}, ${body.plan.currency || 'UGX'} ${body.plan.price || 0}, paid until ${body.plan.paidUntil || 'not set'}` : 'plan removed' };
    return { action: 'Pharmacy details changed', details: Object.keys(body).filter((k) => FIELD[k]).map((k) => FIELD[k]).join(', ') };
  }
  if (sub === 'delete') return { action: 'Pharmacy deleted' };
  if (sub === 'reset') return { action: 'Data erased', details: body.keepMedicines === false ? 'the medicines too' : 'medicines kept' };
  if (sub === 'rotate-key') return { action: 'New sync key issued' };
  if (sub === 'secrets') return { action: 'Payment, SMS or EFRIS keys changed', details: Object.keys(body).join(', ') };
  if (sub === 'test-sms') return { action: 'Test SMS sent' };
  if (sub === 'errors') return body.clear ? { action: 'Device errors cleared' } : null;
  if (sub === 'users') {
    if (act === 'delete') return { action: 'Person deleted', details: was.person || id };
    if (act === 'reset-2fa') return { action: 'Two-step sign-in reset for a person', details: was.person || id };
    const u = body.user || {};
    return { action: u.id ? 'Person changed' : 'Person added', details: `${u.name || u.email || u.id || ''}${u.role ? ` (${u.role})` : ''}${u.disabled ? ', disabled' : ''}${u.password ? ', new password' : ''}` };
  }
  if (sub === 'branches') return act === 'delete' ? { action: 'Branch deleted', details: was.branch || id } : { action: body.branch?.id ? 'Branch changed' : 'Branch added', details: String(body.branch?.name || '') };
  if (sub === 'records') {
    if (Array.isArray(body.records)) return { id: body.backup ? 'import:' + body.backup : undefined, action: 'Records imported', n: body.records.length };
    return { action: body.deleted ? 'Record deleted' : was.record ? 'Record changed' : 'Record added', details: `${body.t} ${body.id}`, before: was.record };
  }
  if (sub === 'payments') return act === 'void' ? { action: 'Payment cancelled', details: `${was.payment || id}: ${body.reason || ''}` } : { action: 'Payment recorded', details: `${body.currency || 'UGX'} ${body.amount}, ${body.method || ''}` };
  return null; // backup pages are noted by worker/ownerbackup.ts, once each
}

// ---------- each pharmacy's share of the daily allowance ----------
export const SAMPLE = 10;
const KINDS: [RegExp, string][] = [[/^\/api\/(sync|snapshot|balances|history)/, 'sync'], [/^\/api\/live/, 'live'], [/^\/api\/(files|upload)/, 'files'], [/^\/api\/(ai|gemini)/, 'ai'], [/^\/api\/(login|token|password|2fa|logout|sessions)/, 'sign-in']];
export const usageKind = (path: string) => KINDS.find(([re]) => re.test(path))?.[1] || 'other';
/** Counts one request in SAMPLE, as SAMPLE: right on average, and a tenth of the writes. Cloudflare's day is UTC. */
export async function countUse(env: any, tenant: string, path: string, random = Math.random) {
  const every = Math.max(1, Number(env.USAGE_SAMPLE) || SAMPLE);
  if (random() * every >= 1) return false;
  await env.DB.prepare('INSERT INTO usage_daily (day, tenant, kind, n) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(day, tenant, kind) DO UPDATE SET n = n + excluded.n')
    .bind(new Date().toISOString().slice(0, 10), tenant || '', usageKind(path), every).run().catch((e: any) => console.warn('usage not counted', e.message));
  return true;
}
/** GET /api/owner/usage → the last 14 days, per pharmacy and kind ('' = not signed in: sign-in pages, checks, this console) */
export async function readUsage(db: any, now = Date.now()) {
  const since = new Date(now - 13 * 864e5).toISOString().slice(0, 10);
  const { results } = await db.prepare('SELECT day, tenant, kind, n FROM usage_daily WHERE day >= ?1').bind(since).all();
  return { today: new Date(now).toISOString().slice(0, 10), limit: 100000, rows: results || [] };
}
/** Nightly: usage older than 90 days */
export const pruneUsage = (db: any, now = Date.now()) => db.prepare('DELETE FROM usage_daily WHERE day < ?1').bind(new Date(now - 90 * 864e5).toISOString().slice(0, 10)).run();

// ---------- the front page's counts ----------
export const STATS_MS = 12 * 3600e3;
const COUNT = `SELECT COUNT(*) n, MAX(at) last, SUM(t = 'products' AND deleted = 0) products, SUM(t = 'users' AND deleted = 0) users, SUM(t = 'sales' AND deleted = 0) sales, SUM(t = 'branches' AND deleted = 0) branches
  FROM records WHERE tenant = ?1`;
/** A pharmacy's counts: kept ones while they are under 12 hours old, unless fresh ones are asked for. The last
 *  activity is always the newest record's (one indexed read), so "quiet for 7 days" is never out of date, and the
 *  sales to check are counted each time (only their own few rows are read). */
export async function statsOf(db: any, tenant: string, { fresh = false, now = Date.now() } = {}) {
  const row = fresh ? null : await db.prepare('SELECT stats, at FROM tenant_stats WHERE tenant = ?1').bind(tenant).first();
  let stats = null, at = now;
  if (row && now - row.at < STATS_MS) { try { stats = JSON.parse(row.stats); at = row.at; } catch { stats = null; } }
  if (!stats) {
    const s = await db.prepare(COUNT).bind(tenant).first();
    stats = { records: s.n || 0, products: s.products || 0, users: s.users || 0, sales: s.sales || 0, branches: s.branches || 0, lastActivity: s.last || null };
    at = now;
    await db.prepare('INSERT INTO tenant_stats (tenant, stats, at) VALUES (?1, ?2, ?3) ON CONFLICT(tenant) DO UPDATE SET stats = ?2, at = ?3').bind(tenant, JSON.stringify(stats), now).run().catch(() => {});
  } else {
    const seen = await db.prepare('SELECT at FROM records WHERE tenant = ?1 ORDER BY seq DESC LIMIT 1').bind(tenant).first('at');
    if (seen && seen > (stats.lastActivity || '')) stats.lastActivity = seen;
  }
  const anomalies = await db.prepare("SELECT COUNT(*) n FROM records WHERE tenant = ?1 AND t = 'anomalies' AND deleted = 0 AND COALESCE(json_extract(rec, '$.reviewed'), 0) = 0").bind(tenant).first('n');
  return { ...stats, anomalies: anomalies || 0, countedAt: new Date(at).toISOString() };
}
