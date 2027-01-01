// A copy of one pharmacy, made by itself before the owner console erases, imports over or deletes it (1.59).
//   POST /api/owner/tenants/<id>/backup { reason }      → { id, done, records }   starts a copy, and writes its first page
//   POST /api/owner/tenants/<id>/backup { id }          → the next page, until done
//   GET  /api/owner/backups?tenant=<id>                 → the copies kept (all pharmacies without tenant; deleted ones too)
//   POST /api/owner/backups/<id>/restore { part }       → puts one page back; { part, parts, written } until the last
// The pages are gzip JSON in R2 (`owner-backups/<tenant>/<id>/<n>.json.gz`), 1,000 records each, so a big pharmacy
// stays inside the Worker's memory and time. Kept 90 days; of a deleted pharmacy 30 days, then gone for good.
// Chat attachments are not in them (the nightly whole-cloud backup has those). No payment, SMS or EFRIS key is kept.
import { ownerLog } from './ownerlog.ts';

export const BACKUP_DDL = ['CREATE TABLE owner_backups (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, name TEXT, reason TEXT, at INTEGER NOT NULL, records INTEGER NOT NULL DEFAULT 0, parts INTEGER NOT NULL DEFAULT 0, last_k TEXT, done INTEGER NOT NULL DEFAULT 0, tenant_row TEXT)',
  'CREATE INDEX owner_backups_tenant ON owner_backups(tenant, at)'];
const PAGE = 1000, FRESH_MS = 3600e3, KEEP_MS = 90 * 864e5, KEEP_DELETED_MS = 30 * 864e5;
const REASONS: Record<string, string> = { reset: 'before erasing data', import: 'before an import', delete: 'before deleting the pharmacy', restore: 'before putting a copy back', asked: 'asked for' };
const keyOf = (b: any, n: number) => `owner-backups/${b.tenant}/${b.id}/${String(n).padStart(5, '0')}.json.gz`;
const gzip = (text: string) => new Response(new Response(text).body!.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const gunzip = (buf: ArrayBuffer) => new Response(new Response(buf).body!.pipeThrough(new DecompressionStream('gzip'))).text();
const view = (b: any) => ({ id: b.id, tenant: b.tenant, name: b.name || b.tenant, reason: REASONS[b.reason] || b.reason, at: new Date(b.at).toISOString(), records: b.records, parts: b.parts, done: !!b.done });
const get = (db: any, id: string) => db.prepare('SELECT * FROM owner_backups WHERE id = ?1').bind(String(id || '')).first();
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

/** One page of a copy. Reads on from the last record written, so a lost reply only means asking again. */
export async function backupStep(env: any, t: any, body: any, who: any) {
  if (!env.APPS) throw fail(503, 'This cloud has no file storage for copies. Use Data → Export all to keep a copy first.');
  const db = env.DB;
  let b = body.id ? await get(db, body.id) : null;
  if (body.id && (!b || b.tenant !== t.id)) throw fail(404, 'No such copy.');
  if (!b) {
    const { secrets: _secrets, ...row } = t;
    b = { id: crypto.randomUUID(), tenant: t.id, name: t.name, reason: REASONS[body.reason] ? body.reason : 'asked', at: Date.now(), records: 0, parts: 0, last_k: '', done: 0 };
    await db.prepare('INSERT INTO owner_backups (id, tenant, name, reason, at, last_k, tenant_row) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)').bind(b.id, b.tenant, b.name, b.reason, b.at, '', JSON.stringify(row)).run();
  }
  if (b.done) return view(b);
  const { results } = await db.prepare('SELECT k, t, id, rec, at FROM records WHERE tenant = ?1 AND k > ?2 AND deleted = 0 ORDER BY k LIMIT ?3').bind(t.id, b.last_k || '', PAGE).all();
  if (results.length) await env.APPS.put(keyOf(b, b.parts), await gzip(JSON.stringify(results.map((r: any) => [r.t, r.id, r.rec, r.at]))));
  const done = results.length < PAGE ? 1 : 0;
  // the page counts only if this request is the one that moves the copy on (two at once write the same page)
  await db.prepare('UPDATE owner_backups SET records = records + ?2, parts = parts + ?3, last_k = ?4, done = ?5 WHERE id = ?1 AND parts = ?6 AND done = 0')
    .bind(b.id, results.length, results.length ? 1 : 0, results.at(-1)?.k ?? b.last_k, done, b.parts).run();
  const next = await get(db, b.id);
  if (next.done && done) await ownerLog(env, { ...who, id: 'backup:' + b.id, tenant: t.id, name: t.name, action: 'Copy made', details: `${REASONS[b.reason]}, ${next.records} records` });
  return view(next);
}

/** Refuses an erase or import without a finished copy of this pharmacy made within the hour. (A shop hub has no file
 *  storage; the throw-away test cloud is exempt except for a reset, so the suites can clean up.) */
export async function needCopy(env: any, t: any, sub: string, id: any) {
  if (!env.APPS || (env.TEST_CLOUD === '1' && sub !== 'reset')) return;
  const b = id ? await get(env.DB, id) : null;
  if (!b || b.tenant !== t.id || !b.done || Date.now() - b.at > FRESH_MS) throw fail(428, 'Not done: a copy of this pharmacy must be made first. Refresh the console and try again.');
}

export async function listBackups(db: any, tenant: string) {
  const { results } = await db.prepare(`SELECT b.*, EXISTS (SELECT 1 FROM tenants t WHERE t.id = b.tenant) here FROM owner_backups b WHERE b.done = 1 AND (?1 = '' OR b.tenant = ?1) ORDER BY b.at DESC LIMIT 200`).bind(tenant).all();
  return { backups: results.map((b: any) => ({ ...view(b), here: !!b.here, until: new Date(b.at + (b.here ? KEEP_MS : KEEP_DELETED_MS)).toISOString() })) };
}

/** One page put back. A record still exactly as it was is left alone; one erased or changed since goes back to how it
 *  was; one added since stays. Written as new changes, so every device receives them and every balance follows. */
export async function restoreStep(env: any, id: string, body: any, who: any, { writeLicense, tenantById }: any) {
  const db = env.DB, b = await get(db, id);
  if (!b || !b.done) throw fail(404, 'No such copy.');
  if (body.confirm !== b.tenant && body.confirm !== JSON.parse(b.tenant_row || '{}').slug) throw fail(400, 'Type the web address to confirm.');
  const part = Math.max(0, Math.floor(Number(body.part) || 0));
  let t = await tenantById(env, b.tenant);
  // another pharmacy given a deleted one's address never receives its records
  if (t && t.created_at !== JSON.parse(b.tenant_row || '{}').created_at) throw fail(409, `${b.tenant} is a different pharmacy now, so this copy can't be put back there.`);
  if (!t) {
    // a deleted pharmacy comes back suspended, so nothing syncs into it until all of it is there
    const r = JSON.parse(b.tenant_row || '{}');
    const taken = await db.prepare('SELECT 1 x FROM tenants WHERE slug = ?1 OR id = ?1').bind(r.slug || r.id).first();
    if (taken) throw fail(409, `The web address ${r.slug || r.id} is used by another pharmacy now.`);
    await db.prepare("INSERT INTO tenants (id, name, key_hash, features, status, secrets, notes, created_at, slug, branding, plan) VALUES (?1, ?2, ?3, ?4, 'suspended', '{}', ?5, ?6, ?7, ?8, ?9)")
      .bind(r.id, r.name, r.key_hash ?? null, r.features ?? '{}', r.notes ?? null, r.created_at ?? new Date().toISOString(), r.slug ?? null, r.branding ?? null, r.plan ?? null).run();
    t = await tenantById(env, b.tenant);
  }
  let written = 0;
  if (part < b.parts) {
    const o = await env.APPS?.get(keyOf(b, part));
    if (!o) throw fail(404, 'A part of this copy is missing. Nothing more was put back.');
    const rows = (JSON.parse(await gunzip(await o.arrayBuffer())) as any[]).filter(([table]) => table !== 'license');
    const now = new Date().toISOString();
    const put = db.prepare(`INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, 'server', (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
      ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = 0, at = excluded.at, origin = 'server', seq = excluded.seq WHERE records.deleted = 1 OR records.at IS NOT ?7`);
    const stmts = rows.map(([table, rid, rec, at]) => put.bind(b.tenant, table + '|' + rid, table, rid, JSON.stringify({ ...JSON.parse(rec || '{}'), id: String(rid), updatedAt: now }), now, at));
    for (let i = 0; i < stmts.length; i += 100) for (const r of await db.batch(stmts.slice(i, i + 100))) written += r.meta?.changes || 0;
  }
  const done = part + 1 >= b.parts;
  await ownerLog(env, { ...who, id: `restore:${b.id}:${String(body.run || '').slice(0, 40)}`, tenant: b.tenant, name: b.name, action: 'Copy put back', details: `the copy of ${new Date(b.at).toISOString().slice(0, 16).replace('T', ' ')} UTC`, n: written });
  if (done) {
    await db.prepare('DELETE FROM tenant_stats WHERE tenant = ?1').bind(b.tenant).run();
    await writeLicense(env, t);
  }
  return { part, parts: b.parts, written, done, status: t.status };
}

/** Nightly: copies past their time, and ones that were never finished */
export async function pruneBackups(env: any, now = Date.now()) {
  if (!env.APPS) return 0;
  const { results } = await env.DB.prepare(`SELECT b.* FROM owner_backups b WHERE b.at < ?1 OR (b.done = 0 AND b.at < ?2) OR (b.at < ?3 AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = b.tenant))`)
    .bind(now - KEEP_MS, now - 864e5, now - KEEP_DELETED_MS).all();
  for (const b of results) {
    const keys = Array.from({ length: b.parts + 1 }, (_, n) => keyOf(b, n));
    for (let i = 0; i < keys.length; i += 1000) await env.APPS.delete(keys.slice(i, i + 1000));
    await env.DB.prepare('DELETE FROM owner_backups WHERE id = ?1').bind(b.id).run();
  }
  return results.length;
}
