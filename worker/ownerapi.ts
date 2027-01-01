// The owner console's routes: pharmacies, plans, staff, moves (split out of worker/index.ts, 2026-12; code unchanged)
import { EFRIS_FIELDS, efrisReady } from './efris.ts';
import { httpError, passwordFields, randomKey, DEFAULT_FEATURES, sha256, tenantById, writeLicense, slugify, serverWriteMany, checkSlug, safeEqual, json, brandingOf, MAIN, tenantUsers, publicUser, existingRec, endSessions, closeLive, ensureSchema } from './index.ts';
import { cleanPlan } from '../src/plan.ts';
import { ownerVia, ownerAccount } from './owner-auth.ts';
import { writesData, ownerApproved, OWNER_LAW } from './ownerlaw.ts';
import { backup, restore } from './backup.ts';
import { readSupport, saveSupport, planReminders, planOf } from './plans.ts';
import { uptimeCheck } from './uptime.ts';
import { sync } from './syncpush.ts';
import { alertRecipient, sendAlert } from './email.ts';
import { mtn, airtel, sendSms, providerEnv } from './momo.ts';
import { aiRoutes } from './ai-routes.ts';
import { validatePharmacyDefaults } from '../src/pharmacy-settings.ts';
import { withDatabase } from './database.ts';


// ---------- owner console (vendor) ----------
// Only the RxPOS owner (OWNER_KEY) creates pharmacies, their administrators and branches, sets their features and
// web address, and can open, edit, export, import, reset or delete any pharmacy's data.
const SECRET_FIELDS = ['MTN_SUBSCRIPTION_KEY', 'MTN_API_USER', 'MTN_API_KEY', 'MTN_ENV', 'MTN_TARGET', 'AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET', 'AIRTEL_ENV', 'AT_USERNAME', 'AT_API_KEY', 'AT_SENDER_ID', ...EFRIS_FIELDS];

const KEEP_ON_RESET = "('products','formulations','expenseCategories','license','roles','branches','users','settings')";

import { ownerLog, describe, readOwnerLog, readUsage, statsOf } from './ownerlog.ts';
import { backupStep, needCopy, listBackups, restoreStep } from './ownerbackup.ts';
import { listPayments, recordPayment, voidPayment } from './ownerpayments.ts';

const TABLE_RE = /^[A-Za-z]{2,30}$/;


/** A new pharmacy: its workspace, licence, branches, settings and first administrator (the owner console and worker/trial.ts) */
export async function createPharmacy(env: any, p: any) {
  const { name, slug } = p;
  const admin = p.admin || {};
  const email = String(admin.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, "Enter the administrator's email.");
  const pw = await passwordFields(env, admin.password || '');
  const key = randomKey();
  // The standard catalog is built into the apps (feature "catalog"), so nothing is copied: creating a pharmacy costs a few writes
  const features = JSON.stringify({ ...DEFAULT_FEATURES, ...(p.features || {}), ...(p.catalog === false ? { catalog: false } : {}) });
  await env.DB.prepare('INSERT INTO tenants (id, name, key_hash, features, notes, created_at, slug, plan) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?1, ?7)')
    .bind(slug, name, await sha256(key), features, String(p.notes || '').slice(0, 500), new Date().toISOString(), p.plan ? JSON.stringify(cleanPlan(p.plan)) : null).run();
  const t = await tenantById(env, slug);
  await writeLicense(env, t);
  const branches = [{ id: 'main', name: String(p.mainBranch || 'Main branch').slice(0, 60), address: String(p.address || '').slice(0, 120) },
    ...(Array.isArray(p.branches) ? p.branches : []).filter((b: any) => b?.name).slice(0, 20).map((b: any, i: string) => ({ id: 'br-' + slugify(b.name).slice(0, 20) + '-' + i, name: String(b.name).slice(0, 60), address: String(b.address || '').slice(0, 120) }))];
  const adminId = 'u-' + randomKey(10);
  await serverWriteMany(env, slug, [
    ...branches.map((b) => ({ t: 'branches', id: b.id, rec: b })),
    { t: 'settings', id: 'settings', rec: { name, address: String(p.address || ''), phone: String(p.phone || ''), currency: 'UGX', decimals: 0, locale: 'en-UG', timezone: 'Africa/Kampala' } },
    { t: 'users', id: adminId, rec: { name: String(admin.name || 'Administrator').slice(0, 80), email, phone: String(admin.phone || ''), role: 'admin', ...pw, mustChangePassword: !!admin.mustChange } },
    { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: p.by || 'RxPOS owner', action: 'Pharmacy created', details: `${name} · admin ${email}`, branchId: 'main' } },
  ]);
  return { t, key };
}

/** A free web address made from the pharmacy's name: city-care, else city-care-x7k2 */
export async function freeSlug(env: any, name: string) {
  const base = slugify(name).slice(0, 32).replace(/-+$/, '') || 'pharmacy';
  if (base.length > 1 && !(await tenantById(env, base)) && (await checkSlug(env, base).catch(() => ''))) return base;
  for (;;) { const s = `${base}-${randomKey(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`; if (!(await tenantById(env, s)) && (await checkSlug(env, s).catch(() => ''))) return s; }
}


/** /api/owner/…: does it, then notes what was done in the owner's log (worker/ownerlog.ts) */
export async function owner(env: any, req: any, url: URL, body: any) {
  const was: any = {}; // who asked, and how things were before: filled in on the way
  const res = await ownerRoutes(env, req, url, body, was);
  if (res.ok && was.via) {
    const parts = url.pathname.split('/').slice(3).map(decodeURIComponent);
    const did = parts[0] === 'account' && parts[1] === 'two-step' ? null : describe(parts, req.method, body || {}, was);
    if (did) await ownerLog(env, { tenant: was.tenant, name: was.name, via: was.via, ip: was.ip, ...did });
  }
  return res;
}

async function ownerRoutes(env: any, req: any, url: URL, body: any, was: any) {
  if (!env.OWNER_KEY || env.OWNER_KEY.length < 20) throw httpError(503, 'The owner console is not enabled (OWNER_KEY secret missing).');
  const bearer = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const parts = url.pathname.split('/').slice(3).map(decodeURIComponent); // /api/owner/<...>
  // 2026-11 audit: a key for the nightly backup only (BACKUP_KEY, 32+ characters): it can download the backup and
  // record its heartbeat, nothing else, so the CI secret no longer opens the whole owner console
  const backupOnly = (env.BACKUP_KEY || '').length >= 32 && safeEqual(bearer, env.BACKUP_KEY);
  if (backupOnly && !((parts[0] === 'backup' && req.method === 'GET') || (parts[0] === 'heartbeat' && req.method === 'POST'))) throw httpError(403, 'The backup key can only download backups.');
  const via = backupOnly ? '' : await ownerVia(env, bearer, safeEqual);
  Object.assign(was, { via, ip: req.headers.get('CF-Connecting-IP') || '' });
  if (!backupOnly && !via) throw httpError(401, 'Owner sign-in expired or wrong. Sign in again.');
  const db = env.DB;
  // the owner's law (worker/ownerlaw.ts): no data written around the apps without the owner's approval
  if (writesData(parts, req.method) && !ownerApproved(req, env)) return json({ error: 'Not done: the owner has not approved this change. ' + OWNER_LAW, law: true }, 428);
  if (parts[0] === 'move-to-turso') return moveToTurso(env, req, body);
  if (parts[0] === 'backup' && req.method === 'GET') return backup(env, url, json);
  if (parts[0] === 'restore' && req.method === 'POST') return restore(env, body, json);
  // The nightly backup records a success heartbeat here; the watchdog emails the owner if it ever goes stale.
  if (parts[0] === 'heartbeat' && req.method === 'POST') {
    const beat = JSON.stringify({ at: new Date().toISOString(), bytes: Number(body?.bytes) || 0, records: Number(body?.records) || 0 });
    await db.prepare("INSERT INTO owner_config (k, v) VALUES ('backup', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(beat).run();
    return json({ ok: true });
  }
  if (parts[0] === 'account') return ownerAccount(env, req, url, body || {}, { json, via });
  const by = { via, ip: was.ip };
  // 1.59: everything done in the console, each pharmacy's share of the daily requests, and the copies kept
  if (parts[0] === 'log' && req.method === 'GET') return json(await readOwnerLog(db, url.searchParams.get('tenant') || '', url.searchParams.get('before') || ''));
  if (parts[0] === 'usage' && req.method === 'GET') return json(await readUsage(db));
  if (parts[0] === 'backups' && !parts[1] && req.method === 'GET') return json(await listBackups(db, url.searchParams.get('tenant') || ''));
  if (parts[0] === 'backups' && parts[2] === 'restore' && req.method === 'POST') return json(await restoreStep(env, parts[1], body || {}, by, { writeLicense, tenantById }));
  // the support details shown in every pharmacy's Get help sheet and in renewal reminders (worker/plans.ts)
  if (parts[0] === 'support' && req.method === 'GET') return json({ support: await readSupport(db) });
  if (parts[0] === 'support' && req.method === 'POST') return json({ support: await saveSupport(db, body || {}) });
  // tonight's renewal reminders, without sending (preview)
  if (parts[0] === 'renewals' && req.method === 'GET') return json({ reminders: await planReminders(env, { dry: true }) });
  if (parts[0] === 'uptime-test' && req.method === 'POST') return json(await uptimeCheck(env, { test: true, sync }));
  // stock review (27 Nov 2026): the weekly stock audit (.github/workflows/stock-audit.yml) emails its summary to the
  // owner through the same sender as every other alert. It reads nothing and writes no pharmacy data.
  if (parts[0] === 'stock-audit-mail' && req.method === 'POST') {
    const text = String(body?.text || '').slice(0, 100000), subject = String(body?.subject || 'RxPOS weekly stock audit').slice(0, 150);
    if (!text.trim()) return json({ error: 'Nothing to send' }, 400);
    const to = await alertRecipient(env);
    return json({ mailed: !!to && (await sendAlert(env, to, subject, text)), to: to ? to.replace(/^(.{2}).*@/, '$1***@') : '' });
  }
  // 16 Dec 2026: every pharmacy's devices seen in the last 14 days and the build each runs, for "Tills on an older
  // version" on the owner console's front page (reads only)
  if (parts[0] === 'devices' && req.method === 'GET') {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const { results } = await db.prepare('SELECT d.tenant, t.name, d.device, d.build, d.version, d.platform, d.who, d.last_at FROM device_builds d LEFT JOIN tenants t ON t.id = d.tenant WHERE d.last_at >= ?1 ORDER BY d.last_at DESC LIMIT 1000').bind(since).all();
    return json({ devices: results || [] });
  }
  // the counts are kept for 12 hours (worker/ownerlog.ts); ?fresh=1 and a pharmacy's own page count again
  const view = async (t: any, fresh = false) => {
    const stats = await statsOf(db, t.id, { fresh });
    const secrets = JSON.parse(t.secrets || '{}');
    return { id: t.id, slug: t.slug || t.id, name: t.name, status: t.status, notes: t.notes || '', plan: planOf(t), created: t.created_at, features: { ...DEFAULT_FEATURES, ...JSON.parse(t.features || '{}') }, branding: brandingOf(t),
      stats,
      payments: { mtn: t.id === MAIN ? mtn.enabled(env) : mtn.enabled(secrets), airtel: t.id === MAIN ? airtel.enabled(env) : airtel.enabled(secrets), sms: t.id === MAIN ? !!env.AT_API_KEY : !!secrets.AT_API_KEY, efris: efrisReady(t.id === MAIN ? env : secrets), efrisEnv: (t.id === MAIN ? env : secrets).EFRIS_ENV || 'test' } };
  };

  // ----- list & create -----
  if (parts[0] === 'tenants' && !parts[1] && req.method === 'GET') {
    const { results } = await db.prepare('SELECT * FROM tenants ORDER BY created_at').all();
    const fresh = url.searchParams.get('fresh') === '1';
    return json({ tenants: await Promise.all(results.map((t: any) => view(t, fresh))) });
  }
  if (parts[0] === 'tenants' && !parts[1] && req.method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return json({ error: 'Enter the pharmacy name.' }, 400);
    const slug = await checkSlug(env, String(body.slug || slugify(name)).trim().toLowerCase());
    if (await tenantById(env, slug)) return json({ error: 'That web address is already used.' }, 409);
    const { t, key } = await createPharmacy(env, { ...body, name, slug });
    Object.assign(was, { tenant: t.id, name: t.name });
    return json({ tenant: await view(t), syncKey: key });
  }

  const t = parts[1] && (await tenantById(env, parts[1]));
  if (parts[0] !== 'tenants' || !t) return json({ error: 'No such pharmacy.' }, 404);
  const sub = parts[2];
  Object.assign(was, { tenant: t.id, name: t.name, status: t.status, features: JSON.parse(t.features || '{}') });
  if (req.method === 'POST' && parts[4] === 'delete' && sub === 'users') was.person = (await existingRec(db, t.id, 'users', parts[3]))?.name;
  if (req.method === 'POST' && parts[4] === 'reset-2fa') was.person = (await existingRec(db, t.id, 'users', parts[3]))?.name;
  if (req.method === 'POST' && parts[4] === 'delete' && sub === 'branches') was.branch = (await existingRec(db, t.id, 'branches', parts[3]))?.name;
  // ----- a copy of this pharmacy, made before anything is erased, imported or deleted (worker/ownerbackup.ts) -----
  if (sub === 'backup' && req.method === 'POST') return json(await backupStep(env, t, body || {}, by));
  if (['reset', 'delete'].includes(sub) && req.method === 'POST' && body.confirm === (t.slug || t.id)) await needCopy(env, t, sub, body.backup);
  // ----- what this pharmacy paid (worker/ownerpayments.ts) -----
  if (sub === 'payments' && req.method === 'GET') return json(await listPayments(db, t.id));
  if (sub === 'payments' && req.method === 'POST') {
    const payment = parts[4] === 'void' ? await voidPayment(db, t, parts[3], body || {}) : await recordPayment(db, t, body || {});
    was.payment = `${payment.receipt}, ${payment.currency} ${payment.amount}`;
    const u = await tenantById(env, t.id);
    await writeLicense(env, u); // the pharmacy sees its new date at the next sync
    return json({ payment, plan: planOf(u) });
  }

  // ----- stock review (27 Nov 2026): the app version each device last synced with -----
  if (sub === 'devices' && req.method === 'GET') {
    const { results } = await db.prepare('SELECT device, build, version, platform, who, last_at FROM device_builds WHERE tenant = ?1 ORDER BY last_at DESC LIMIT 200').bind(t.id).all();
    return json({ devices: results || [] });
  }
  // ----- crash reports from this pharmacy's devices -----
  if (sub === 'errors' && req.method === 'GET') {
    const { results } = await db.prepare('SELECT k, message, stack, page, build, platform, kind, count, devices, first_at, last_at FROM client_errors WHERE tenant = ?1 ORDER BY last_at DESC LIMIT 200').bind(t.id).all();
    return json({ errors: results });
  }
  // the AI System Doctor on the owner's Device errors tab: the reported errors summarised in plain English
  if (sub === 'errors' && req.method === 'POST' && body?.diagnose) {
    if (!env.AI) return json({ error: 'AI is not set up on this cloud.' }, 503);
    const { results } = await db.prepare('SELECT message, stack, page, build, platform, kind, count, devices, last_at FROM client_errors WHERE tenant = ?1 ORDER BY last_at DESC LIMIT 20').bind(t.id).all();
    const reportedErrors = results.map((e: any) => ({ message: e.message, where: String(e.stack || '').split('\n').slice(0, 2).join(' | '), page: e.page, build: e.build, platform: e.platform, kind: e.kind, count: e.count, devices: e.devices, lastSeen: e.last_at }));
    return (await aiRoutes(env, '/api/ai/copilot', { mode: 'diagnose', telemetry: { reportedErrors } }, async () => true, json));
  }
  if (sub === 'errors' && req.method === 'POST' && body?.clear) {
    await db.prepare('DELETE FROM client_errors WHERE tenant = ?1' + (body.k ? ' AND k = ?2' : '')).bind(...[t.id, ...(body.k ? [String(body.k)] : [])]).run();
    await db.prepare('DELETE FROM client_error_devices WHERE tenant = ?1' + (body.k ? ' AND k = ?2' : '')).bind(...[t.id, ...(body.k ? [String(body.k)] : [])]).run();
    return json({ ok: true });
  }

  // ----- details -----
  if (!sub && req.method === 'GET') {
    const users = (await tenantUsers(env, t.id)).map(publicUser);
    const { results: br } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'branches' AND deleted = 0").bind(t.id).all();
    const { results: tables } = await db.prepare('SELECT t, COUNT(*) n FROM records WHERE tenant = ?1 AND deleted = 0 GROUP BY t ORDER BY t').bind(t.id).all();
    const settings = await existingRec(db, t.id, 'settings', 'settings');
    const { results: bankRows } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'banks' AND deleted = 0").bind(t.id).all();
    const { results: roleRows } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'roles' AND deleted = 0").bind(t.id).all();
    return json({ tenant: await view(t, true), users, branches: br.map((r: any) => JSON.parse(r.rec)), tables, settings, banks: bankRows.map((r: any) => JSON.parse(r.rec)), roles: roleRows.map((r: any) => JSON.parse(r.rec)) });
  }
  if (!sub && req.method === 'POST') {
    let pharmacySettings;
    if (body.settings) {
      try { pharmacySettings = validatePharmacyDefaults({ ...((await existingRec(db, t.id, 'settings', 'settings')) || {}), ...body.settings, name: body.name ?? body.settings.name ?? t.name }); }
      catch (e: any) { return json({ error: e.message }, 400); }
      if (pharmacySettings.nonCashBankId !== 'cash-drawer' && !(await existingRec(db, t.id, 'banks', pharmacySettings.nonCashBankId))) return json({ error: 'Choose an existing bank for non-cash sales.' }, 400);
    }
    const name = pharmacySettings?.name || (body.name != null ? String(body.name).trim().slice(0, 80) || t.name : t.name);
    const slug = body.slug != null && body.slug !== (t.slug || t.id) ? await checkSlug(env, String(body.slug).trim().toLowerCase(), t.id) : t.slug || t.id;
    const status = ['active', 'suspended'].includes(body.status) ? body.status : t.status;
    const features = body.features ? JSON.stringify({ ...JSON.parse(t.features || '{}'), ...body.features }) : t.features;
    const notes = body.notes != null ? String(body.notes).slice(0, 500) : t.notes;
    const plan = body.plan !== undefined ? (body.plan ? JSON.stringify(cleanPlan(body.plan)) : null) : t.plan ?? null;
    let branding = brandingOf(t);
    if (body.branding) {
      const b = body.branding;
      if (b.logo !== undefined) {
        if (b.logo && (!/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(b.logo) || b.logo.length > 200000)) return json({ error: 'The logo must be a PNG, JPG, WebP or SVG image under about 150 KB.' }, 400);
        branding.logo = b.logo || undefined;
      }
      if (b.themes !== undefined) {
        const list = Array.isArray(b.themes) ? b.themes.map(String).filter((x: string) => /^[a-z0-9-]{2,30}$/.test(x)).slice(0, 60) : [];
        if (list.length && list.length < 3) return json({ error: 'Allow at least 3 themes (or all).' }, 400);
        branding.themes = list.length ? list : undefined;
      }
      if (b.defaultTheme !== undefined) branding.defaultTheme = String(b.defaultTheme || '') || undefined;
      // 12 Dec 2026: a list saved since the extra themes came back (src/themes.ts allowedThemes); older lists keep to Clinic
      if (b.themesV !== undefined) branding.themesV = Number(b.themesV) === 2 ? 2 : undefined;
      branding = JSON.parse(JSON.stringify(branding));
    }
    await db.prepare('UPDATE tenants SET name = ?2, status = ?3, features = ?4, notes = ?5, slug = ?6, branding = ?7, plan = ?8 WHERE id = ?1').bind(t.id, name, status, features, notes, slug, JSON.stringify(branding), plan).run();
    const u = await tenantById(env, t.id);
    await writeLicense(env, u);
    if (pharmacySettings || name !== t.name) {
      const s = (await existingRec(db, t.id, 'settings', 'settings')) || {};
      await serverWriteMany(env, t.id, [{ t: 'settings', id: 'settings', rec: { ...s, ...pharmacySettings, name } }]);
    }
    return json({ tenant: await view(u) });
  }
  if (sub === 'delete' && req.method === 'POST') {
    if (body.confirm !== (t.slug || t.id)) return json({ error: `Type the web address "${t.slug || t.id}" to confirm.` }, 400);
    const r = await db.prepare('DELETE FROM records WHERE tenant = ?1').bind(t.id).run();
    await db.batch([
      db.prepare('DELETE FROM tenants WHERE id = ?1').bind(t.id),
      db.prepare("DELETE FROM login_fail WHERE email LIKE '%|' || ?1 || ':%'").bind(t.id),
      db.prepare("DELETE FROM reset_codes WHERE k LIKE ?1 || ':%'").bind(t.id),
      db.prepare('DELETE FROM tenant_counts WHERE tenant = ?1').bind(t.id),
      db.prepare('DELETE FROM tills WHERE tenant = ?1').bind(t.id),
    ]);
    await db.prepare('UPDATE owner_log SET before = NULL WHERE tenant = ?1').bind(t.id).run();
    // its chat attachments go too (personal data must not outlive the pharmacy)
    await db.batch([db.prepare('DELETE FROM file_chunks WHERE tenant = ?1').bind(t.id), db.prepare('DELETE FROM files WHERE tenant = ?1').bind(t.id), db.prepare('DELETE FROM file_uploads WHERE tenant = ?1').bind(t.id)]).catch(() => {});
    // 2026-11 audit: everything else kept per pharmacy goes too (two-step secrets, devices, crash reports, calls…)
    await db.batch(['twofa', 'sync_ops', 'client_errors', 'client_error_devices', 'snapshot_bounds', 'rtc', 'push_tokens', 'device_views', 'sign_ins', 'device_builds', 'ai_usage_daily', 'shift_cashups', 'tenant_stats'].map((x) => db.prepare(`DELETE FROM ${x} WHERE tenant = ?1`).bind(t.id))).catch((e: any) => console.warn('pharmacy clean-up incomplete', e.message));
    // 2026-11-17 audit: its ready-made downloads and brought-forward figures in R2 too. They were keyed by the pharmacy's
    // address, so a new pharmacy given the same address was served the deleted one's balances.
    if (env.APPS) {
      for (const prefix of [`windows/${t.id}/`, `snapshots/${t.id}/`]) {
        let cursor;
        do {
          const page: any = await env.APPS.list({ prefix, cursor, limit: 1000 });
          if (page.objects.length) await env.APPS.delete(page.objects.map((o: any) => o.key));
          cursor = page.truncated ? page.cursor : undefined;
        } while (cursor);
      }
    }
    return json({ ok: true, deleted: r.meta.changes || 0 });
  }
  if (sub === 'rotate-key' && req.method === 'POST') {
    if (t.id === MAIN) return json({ error: 'The main pharmacy key is the SYNC_KEY secret; change it with "wrangler secret put SYNC_KEY".' }, 400);
    const key = randomKey();
    await db.prepare('UPDATE tenants SET key_hash = ?2 WHERE id = ?1').bind(t.id, await sha256(key)).run();
    return json({ syncKey: key, note: 'The old key stops working now. Staff signed in with their own accounts are not affected.' });
  }
  if (sub === 'secrets' && req.method === 'POST') {
    if (t.id === MAIN) return json({ error: 'The main pharmacy uses the Cloudflare secrets (deploy\\setup-mobile-money.ps1).' }, 400);
    const cur = JSON.parse(t.secrets || '{}');
    // the console's own names for two of them: a secret's name is never in the app's code (scripts/secret-scan.mjs)
    for (const [from, to] of [['MTN_API_SECRET', 'MTN_API_KEY'], ['AIRTEL_SECRET', 'AIRTEL_CLIENT_SECRET']] as const) if (body[from] !== undefined) body[to] = body[from];
    for (const f of SECRET_FIELDS) if (body[f] !== undefined) { if (body[f] === '') delete cur[f]; else cur[f] = String(body[f]).trim(); }
    await db.prepare('UPDATE tenants SET secrets = ?2 WHERE id = ?1').bind(t.id, JSON.stringify(cur)).run();
    return json({ tenant: await view(await tenantById(env, t.id)) });
  }
  if (sub === 'test-sms' && req.method === 'POST') {
    const to = String(body.to || '').replace(/\D/g, '');
    if (to.length < 9) return json({ error: 'Enter the phone number to send the test to.' }, 400);
    const res = await sendSms(providerEnv(env, t), { to: [to.startsWith('0') ? '256' + to.slice(1) : to], message: `RxPOS test: SMS for ${t.name} is working.` });
    return res;
  }
  if (sub === 'reset' && req.method === 'POST') {
    if (body.confirm !== (t.slug || t.id)) return json({ error: `Type the web address "${t.slug || t.id}" to confirm.` }, 400);
    const now = new Date().toISOString();
    const keep = body.keepMedicines === false ? "('license','roles','branches','users','settings')" : KEEP_ON_RESET;
    const m = (await db.prepare('SELECT COALESCE(MAX(seq), 0) m FROM records').first('m')) || 0;
    const r = await db.prepare(`UPDATE records SET deleted = 1, rec = NULL, at = ?2, origin = 'reset', seq = seq + ?3 WHERE tenant = ?1 AND deleted = 0 AND t NOT IN ${keep}
      AND NOT (t = 'customers' AND id = 'walk-in') AND NOT (t = 'banks' AND id = 'cash-drawer')`).bind(t.id, now, m).run();
    await db.prepare('DELETE FROM tenant_stats WHERE tenant = ?1').bind(t.id).run();
    return json({ ok: true, cleared: r.meta.changes || 0 });
  }

  // ----- staff accounts (the owner creates each pharmacy's administrators) -----
  if (sub === 'users' && req.method === 'POST' && !parts[3]) {
    const u = body.user || {};
    const email = String(u.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Enter a valid email.' }, 400);
    const users = await tenantUsers(env, t.id);
    const id = String(u.id || 'u-' + randomKey(10));
    if (users.some((x: any) => x.email === email && x.id !== id)) return json({ error: 'Another user at this pharmacy has that email.' }, 409);
    const old = users.find((x: any) => x.id === id) || {};
    if (!old.id && !u.password) return json({ error: 'Set a password for the new user.' }, 400);
    const rec = { ...old, name: String(u.name || old.name || '').slice(0, 80), email, phone: String(u.phone ?? old.phone ?? ''), role: String(u.role || old.role || 'cashier'),
      branchId: u.branchId ?? old.branchId ?? '', disabled: !!u.disabled, ...(u.password ? { ...(await passwordFields(env, u.password)), mustChangePassword: !!u.mustChange, ...endSessions() } : {}) };
    await serverWriteMany(env, t.id, [{ t: 'users', id, rec }, { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: old.id ? 'User updated by owner' : 'User created by owner', details: `${rec.name} (${rec.role})`, branchId: 'main' } }]);
    if (rec.disabled || u.password) await closeLive(env, t.id, [id]);
    return json({ user: publicUser({ ...rec, id }) });
  }
  // 2026-11 audit: the way back in for an administrator who lost the phone with their authenticator app
  if (sub === 'users' && parts[4] === 'reset-2fa' && req.method === 'POST') {
    const u = (await tenantUsers(env, t.id)).find((x: any) => x.id === parts[3]);
    if (!u) return json({ error: 'No such user.' }, 404);
    await db.prepare('DELETE FROM twofa WHERE tenant = ?1 AND uid = ?2').bind(t.id, u.id).run();
    await serverWriteMany(env, t.id, [{ t: 'users', id: u.id, rec: { ...u, twoFactor: false } },
      { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: 'Two-step sign-in reset by owner', details: u.name || u.id, branchId: 'main' } }]);
    return json({ ok: true });
  }
  if (sub === 'users' && parts[4] === 'delete' && req.method === 'POST') {
    const gone = (await tenantUsers(env, t.id)).find((x: any) => x.id === parts[3]);
    await serverWriteMany(env, t.id, [{ t: 'users', id: parts[3], deleted: true }, { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: 'User deleted by owner', details: gone?.name || parts[3], branchId: 'main' } }]);
    await closeLive(env, t.id, [parts[3]]);
    return json({ ok: true });
  }

  // ----- branches -----
  if (sub === 'branches' && req.method === 'POST' && !parts[3]) {
    const b = body.branch || {};
    if (!String(b.name || '').trim()) return json({ error: 'Enter the branch name.' }, 400);
    const id = String(b.id || 'br-' + slugify(b.name).slice(0, 20) + '-' + randomKey(4).toLowerCase());
    const old = (await existingRec(db, t.id, 'branches', id)) || {};
    const rec = { ...old, name: String(b.name).trim().slice(0, 60), address: String(b.address ?? old.address ?? '').slice(0, 120), phone: String(b.phone ?? old.phone ?? ''), manager: String(b.manager ?? old.manager ?? ''),
      // step 7: the branch's code in document numbers (R-NTD-03-000412); empty = the first letters of its name
      code: String(b.code ?? old.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) };
    await serverWriteMany(env, t.id, [{ t: 'branches', id, rec }]);
    return json({ branch: { ...rec, id } });
  }
  if (sub === 'branches' && parts[4] === 'delete' && req.method === 'POST') {
    if (parts[3] === 'main') return json({ error: 'The main branch cannot be deleted.' }, 400);
    const gone = await existingRec(db, t.id, 'branches', parts[3]);
    await serverWriteMany(env, t.id, [{ t: 'branches', id: parts[3], deleted: true }, { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: 'Branch deleted by owner', details: gone?.name || parts[3], branchId: 'main' } }]);
    return json({ ok: true });
  }

  // ----- data browser: see and change any record -----
  if (sub === 'records' && req.method === 'GET') {
    const table = url.searchParams.get('t') || '';
    if (!TABLE_RE.test(table)) return json({ error: 'Choose a table.' }, 400);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const where = 'tenant = ?1 AND t = ?2 AND deleted = 0' + (q ? ' AND rec LIKE ?3' : '');
    const args = q ? [t.id, table, '%' + q + '%'] : [t.id, table];
    const total = await db.prepare(`SELECT COUNT(*) n FROM records WHERE ${where}`).bind(...args).first('n');
    const { results } = await db.prepare(`SELECT id, at, rec FROM records WHERE ${where} ORDER BY at DESC LIMIT 50 OFFSET ${offset}`).bind(...args).all();
    const rows = results.map((r: any) => `{"id":${JSON.stringify(r.id)},"at":${JSON.stringify(r.at)},"rec":${r.rec ?? 'null'}}`);
    return json(`{"total":${total || 0},"rows":[${rows.join(',')}]}`);
  }
  if (sub === 'records' && req.method === 'POST') {
    const items = (Array.isArray(body.records) ? body.records : [body]).filter((x: any) => x && TABLE_RE.test(x.t || '') && x.id != null && x.t !== 'license');
    if (!items.length) return json({ error: 'Nothing to save.' }, 400);
    if (Array.isArray(body.records) && items.length > 1) await needCopy(env, t, 'records', body.backup);
    // one record changed by hand: how it was is kept in the owner's log (never a person's account: it holds their password's hash)
    if (!Array.isArray(body.records) && items[0].t !== 'users') was.record = await existingRec(db, t.id, items[0].t, String(items[0].id));
    if (items.length > 500) return json({ error: 'Send at most 500 records at a time.' }, 413);
    for (const x of items) if (x.t === 'users' && x.rec?.password) { Object.assign(x.rec, await passwordFields(env, x.rec.password), endSessions()); delete x.rec.password; }
    const n = await serverWriteMany(env, t.id, items.map((x: any) => ({ t: x.t, id: x.id, rec: x.rec || {}, deleted: !!x.deleted })));
    return json({ ok: true, written: n });
  }
  if (sub === 'export' && req.method === 'GET') {
    const { results } = await db.prepare('SELECT t, rec FROM records WHERE tenant = ?1 AND deleted = 0 ORDER BY t').bind(t.id).all();
    const groups: Record<string, any> = {};
    for (const r of results) (groups[r.t] ??= []).push(r.rec);
    const settings = groups.settings?.[0] || '{}';
    delete groups.settings;
    const out = Object.entries(groups).map(([k, v]) => `${JSON.stringify(k)}:[${v.join(',')}]`);
    return json(`{${out.join(',')}${out.length ? ',' : ''}"settings":${settings},"_meta":{"pharmacy":${JSON.stringify(t.name)},"exportedAt":"${new Date().toISOString()}"}}`);
  }
  return json({ error: 'Not found' }, 404);
}


// ---------- one-time copy of the whole cloud from D1 to Turso (owner only, in steps of 500 records) ----------
async function moveToTurso(env: any, req: any, body: any) {
  if (!env.TURSO_URL || !env.TURSO_AUTH_TOKEN) return json({ error: 'Add the TURSO_URL and TURSO_AUTH_TOKEN secrets first.' }, 400);
  const src = env.D1, dst = withDatabase({ ...env, DB_BACKEND: 'turso' }).DB;
  await ensureSchema(dst);
  const count = async (db: any) => ({
    tenants: await db.prepare('SELECT COUNT(*) n FROM tenants').first('n'),
    records: await db.prepare('SELECT COUNT(*) n FROM records').first('n'),
    maxSeq: (await db.prepare('SELECT MAX(seq) m FROM records').first('m')) || 0,
  });
  if (req.method === 'GET') return json({ d1: await count(src), turso: await count(dst), using: env.DB_BACKEND === 'turso' ? 'turso' : 'd1' });
  if (body.step === 'tenants') {
    const { results } = await src.prepare('SELECT * FROM tenants').all();
    await dst.batch(results.map((t: any) => dst.prepare('INSERT OR REPLACE INTO tenants (id, name, key_hash, features, status, secrets, notes, created_at, slug, branding, plan) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)')
      .bind(t.id, t.name, t.key_hash, t.features, t.status, t.secrets, t.notes, t.created_at, t.slug, t.branding ?? null, t.plan ?? null)));
    return json({ copied: results.length, done: true });
  }
  const after = Number(body.after) || 0;
  const { results } = await src.prepare('SELECT tenant, k, t, id, rec, deleted, at, seq, origin FROM records WHERE seq > ?1 ORDER BY seq LIMIT 500').bind(after).all();
  if (results.length) await dst.batch(results.map((r: any) => dst.prepare('INSERT OR REPLACE INTO records (tenant, k, t, id, rec, deleted, at, seq, origin) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
    .bind(r.tenant, r.k, r.t, r.id, r.rec, r.deleted, r.at, r.seq, r.origin)));
  return json({ copied: results.length, last: results.at(-1)?.seq ?? after, done: results.length < 500 });
}
