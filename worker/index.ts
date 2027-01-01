// RxPOS cloud on Cloudflare Workers (free plan) + D1 — multi-pharmacy ("tenant") edition.
//   /api/sync              offline-first sync, per pharmacy (same protocol as server/hub.mjs)
//   /api/login             staff sign in with their RxPOS email + password (+ pharmacy code if the email is used at several)
//   /api/password/forgot   send a 6-digit reset code by email (Brevo, works with Gmail addresses) or SMS
//   /api/password/reset    set a new password with that code
//   /api/config            which integrations are switched on for this pharmacy
//   /api/pay/*             MTN MoMo + Airtel Money "request to pay" with THIS pharmacy's own merchant keys; every request
//                          is kept in the cloud and settled by callback or reconciliation too (worker/payments.ts)
//   /api/sms               SMS via Africa's Talking
//   /api/owner/*           owner console (vendor, web only): create pharmacies with their admin, web address, branches,
//                          features and keys; open, edit, export, import, reset or delete any pharmacy's data
//   /api/pharmacy/:slug    public name of the pharmacy at a web address (rxposug.com/<slug>)
//   /api/calendar/...ics   private calendar feed (events, refills due, expiring stock) for Google/Outlook/phones
// Everything else is the web app, served from ./dist.
//
// Secrets: SYNC_KEY (the original "main" pharmacy), OWNER_KEY (owner console), optional BREVO_API_KEY + BREVO_SENDER_EMAIL
// (+ BREVO_SENDER_NAME) for password emails, and payment/SMS keys for the main pharmacy (MTN_*, AIRTEL_*, AT_*).
// Other pharmacies' payment/SMS keys are stored per pharmacy (owner console → client → Payments & SMS).
import { appFile } from './appfiles.ts';
import { sync } from './syncpush.ts';
import CATALOG from '../src/data/catalog.json' with { type: 'json' };
import { withDatabase } from './database.ts';
import { ownerAuthRoutes, getConfig, ownerMainLogin, ownerMainFail } from './owner-auth.ts';
import { EPOCH_SQL, epochKey } from './backup.ts';
import { inBackupWindow, startBackup } from './backupstart.ts';
import { scrubText, scrubPage } from './crashscrub.ts';
import { uptimeCheck } from './uptime.ts';
import { watchdog } from './watchdog.ts';
import { dailySummaries, morningLowStock, eatDay } from './summary.ts';
import { monthlyReports, monthlyDue, lastMonth } from './monthly.ts';
import { planReminders, planOf, readSupport } from './plans.ts';

import { lowStockTexts } from './lowstock.ts';
import { scheduledReports } from './reports.ts';
import { NIGHTLY_DDL, nightlyLedger, inCatchUp } from './nightly.ts';
import { dailyStockCsv, catalogCost } from './dailystock.ts';




import { twoStepDdl, twoStepOf, totpCheck, markUsed, twoStepRoutes, looksLikeRecovery, useRecoveryCode } from './twostep.ts';
import { tokenSecret, purposeLabel } from './secret.ts';


import { DEFAULT_ROLES, roleIds, roleKey, upgradeRole } from '../src/access.ts';
import { readView, widestView, legacyView } from './policy.ts';
import { verify as verifyPassword, hashNew, upgrade as upgradeHash } from './passwords.ts';
import { waitFor, waitText, WINDOW_MS, STEPS } from './throttle.ts';
import { snapshotList, snapshotChunk, pruneSnapshots } from './snapshot.ts';
import { dmHidden } from './policy.ts';
import { hideFields } from './costs.ts';
import { clearanceRule, clearancePrice } from '../src/clearance.ts';
import { balancesAt, validWindow, pruneWindows } from './window.ts';
import { keeps as keepsInWindow, WINDOWED } from '../src/historywindow.ts';
import { efrisRoutes } from './efris.ts';
import { OWNER_LAW } from './ownerlaw.ts';
import { sendAlert, alertRecipient } from './email.ts';

import { readJsonBody } from './body.ts';
import { GEMINI_DDL, geminiOn, pruneAi } from './gemini.ts';
import { CASHUP_DDL } from './cashups.ts';
import { TRIAL_DDL, trialRoutes } from './trial.ts';
import { OWNER_DDL, countUse, pruneUsage } from './ownerlog.ts';
import { BACKUP_DDL, pruneBackups } from './ownerbackup.ts';
import { BILLING_DDL, billingRoutes, billingCallback, reconcileInvoices } from './billing.ts';
import { PAY_DDL, recordRequest, getRow, applyStatus, openPayments, settle as settlePayment, callbackUrl, handleCallback, reconcile as reconcilePayments, verifyNow, pendingPayments } from './payments.ts';
import { sendSms, providerEnv, PROVIDERS, mtn, airtel } from './momo.ts';
import { pruneUploads, downloadFile, uploadChunk } from './files.ts';
import { callSetup, rtc } from './calls.ts';
import { healthAlerts, ai } from './ai-models.ts';
import { calendarSig, calendarFeed } from './calendarfeed.ts';
import { freeSlug, createPharmacy, owner } from './ownerapi.ts';
import { forgotPassword, resetPassword, resetWithGoogle } from './passwordreset.ts';
export { pruneUploads } from './files.ts';
// The built-in roles (cashier, dispenser, pharmacist, manager) live only in the app; they aren't stored as records.
// The server needs their permissions too, so a permission check doesn't wrongly refuse a built-in role (1.1/1.9).
const DEFAULT_ROLE_PERMS = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.id, new Set<any>(r.permissions)]));

export const PAGE = 2500; // records per sync reply for apps that don't ask (before the faster sync, SYNC-SPEED-PLAN.md)
// Faster sync, stage 2 (docs/SYNC-SPEED-PLAN.md): what a full download may leave for after the core. The core is
// everything else: medicines, batches, every stock movement (stock is their sum), clients, suppliers, staff, money
// records, and every sale a client's debt, an insurer's share or today's cash-up needs: sales to a named client,
// unpaid or insured sales, and sales from the last days (?6, the cutoff the app sends). A deleted record is core.
// Same rule in rxpos_flutter (it only sends the phase; the cloud decides).
const HISTORY_TABLES = ['audit', 'messages', 'events', 'chatReads', 'chatMarks', 'chatPins', 'quizResults', 'tempLogs', 'anomalies'];
export const HISTORY_SQL = `t IN (${HISTORY_TABLES.map((x) => `'${x}'`).join(', ')}) OR (t = 'sales' AND deleted = 0
  AND COALESCE(NULLIF(json_extract(rec, '$.customerId'), ''), 'walk-in') = 'walk-in'
  AND json_extract(rec, '$.insurance') IS NULL
  AND COALESCE(json_extract(rec, '$.paid'), json_extract(rec, '$.total'), 0) >= COALESCE(json_extract(rec, '$.total'), 0)
  AND COALESCE(json_extract(rec, '$.date'), '') < ?6)`;
export const MAX_PAGE = 10000; // what an app may ask for with `limit` (stage 1: fewer round trips; about 250 KB compressed)
export const MAX_PUSH = 500;
const TOKEN_DAYS = 30; // the old long pass, still given to apps from before sign-in renewal (they ask without `session: 2`)
// 2026-11-26 (sign-in audit): an app that renews its sign-in gets a short pass and a renewal key. The pass works for
// ACCESS_MINUTES; the renewal key (one use: each renewal hands out the next one) for REFRESH_IDLE_DAYS without use and
// REFRESH_MAX_DAYS at most after the password, and it ends at once on sign-out, a new password or "sign out everywhere".
const ACCESS_MINUTES = 15;
const REFRESH_IDLE_DAYS = 14;
const REFRESH_MAX_DAYS = 30;
export const MAIN = 'main';
// Tables only some roles may change; the server enforces it whatever a device sends
export const GUARDED: Record<string, any> = { users: 'users.manage', roles: 'users.manage', settings: 'settings.manage',
  employees: 'payroll', attendance: 'payroll', salaryAdvances: 'payroll', payrolls: 'payroll', reportSchedules: 'settings.manage' };
// Salaries and staff records: only people who may run the payroll download them (others never get the rows)
const PAYROLL_TABLES = new Set<any>(['employees', 'attendance', 'salaryAdvances', 'payrolls']);
// Only the RxPOS owner (owner console) may change these: the licence/features and the pharmacy's branches
export const SERVER_ONLY = new Set<any>(['license', 'branches']);
// Append-only tables (1.1): the server accepts new rows but never an update or a delete, so an audit trail, a stock
// movement or a controlled-drug entry cannot be rewritten or erased from a device. Corrections are new rows (a
// reversing movement, a fresh audit line). `tempLogs` and `sales` stay editable — the app has a Delete-reading
// button and an "Edit past sales" permission, so forcing them append-only would break shipped features.
export const INSERT_ONLY = new Set<any>(['audit', 'movements', 'controlled', 'priceChanges']);
export const MAX_REC_BYTES = 256 * 1024; // one record's JSON (file chunks are stored elsewhere); rejects absurd payloads
export const MAX_TENANT_RECORDS = 2_000_000; // a safety ceiling per pharmacy so one device can't fill the database
// step 15: the ceiling is checked against a cached count: a push adds its new records to it, a real COUNT(*) runs at
// most once an hour, and always before anything is refused (so a stale or high count can never refuse wrongly).
const COUNT_TTL_MS = 3600e3;
export async function recordCount(db: any, tenant: any, { exact = false }: Record<string, any> = {}) {
  if (!exact) {
    const row = await db.prepare('SELECT n, at FROM tenant_counts WHERE tenant = ?1').bind(tenant).first();
    if (row && Date.now() - row.at < COUNT_TTL_MS) return row.n;
  }
  const n = (await db.prepare('SELECT COUNT(*) n FROM records WHERE tenant = ?1').bind(tenant).first('n')) || 0;
  await db.prepare('INSERT INTO tenant_counts (tenant, n, at) VALUES (?1, ?2, ?3) ON CONFLICT(tenant) DO UPDATE SET n = ?2, at = ?3').bind(tenant, n, Date.now()).run();
  return n;
}

export const existingRec = async (db: any, tenant: any, t: string, id: string) => {
  const row = await db.prepare('SELECT rec FROM records WHERE tenant = ?1 AND k = ?2 AND deleted = 0').bind(tenant, t + '|' + id).first();
  return row ? JSON.parse(row.rec || 'null') : null;
};

// Password secrets live only on the server (0.2). Devices receive user records without them, so a lost device — or a
// copy of its stored data — no longer exposes every staff member's password hash. A device still verifies its own
// users offline with a device-bound verifier it keeps locally (src/offline.ts), never with these synced fields.
// sessionsFrom / sessionKeep / revoked (2026-11 audit): which sign-ins still count; kept on the server like the hash
export const USER_SECRETS = ['hash', 'salt', 'algo', 'iter', 'sessionsFrom', 'sessionKeep', 'revoked'];
// Strip the secrets from a stored record's JSON before it is sent to a device (users only; everything else untouched).
const stripUserSecrets = (t: string, recJson: string | null, view = 'all', uid = '') => {
  if (recJson == null) return 'null';
  recJson = hideFields(t, recJson, view, uid); // 2026-12 audit: cost prices and staff emails, per role
  if (t !== 'users') return recJson;
  try { const o = JSON.parse(recJson); for (const f of USER_SECRETS) delete o[f]; return JSON.stringify(o); } catch { return recJson; }
};

/** Anyone may update their own user record (e.g. change their password), but never their role, status, branch or email. */
export async function ownProfileEdit(db: any, tenant: any, who: any, ch: any) {
  if (!who.uid || String(ch.id) !== String(who.uid) || ch.deleted || !ch.rec) return false;
  const old = await existingRec(db, tenant, 'users', ch.id);
  if (!old) return false;
  const same = (f: string) => JSON.stringify(old[f] ?? null) === JSON.stringify(ch.rec[f] ?? null);
  return ['role', 'roles', 'disabled', 'branchId', 'branchIds', 'email'].every(same);
}

/**
 * Who may touch administrator accounts:
 *  - Creating a new admin, or promoting someone to admin: the RxPOS owner only (via the pharmacy sync key). A
 *    pharmacy — even its own admin — cannot mint admins.
 *  - Editing, disabling, deleting, demoting or re-hashing an EXISTING admin: an admin (or the owner) only, never a
 *    staff member who merely has users.manage. (An admin editing their own record is an admin writer, so it is allowed.)
 */
export async function adminChangeRefused(db: any, tenant: any, ch: any, who: any) {
  const old = await existingRec(db, tenant, 'users', ch.id);
  const ownerWrite = !!who?.viaKey;
  const makingAdmin = !ch.deleted && ch.rec?.role === 'admin' && old?.role !== 'admin';
  if (makingAdmin) return !ownerWrite; // only the owner creates or promotes admins
  if (old?.role === 'admin') return !(ownerWrite || who?.role === 'admin'); // changing an existing admin needs an admin
  return false;
}

// keyed by the database (or, for Turso, whose client is made per request, by its URL: db.schemaKey)
const schemaReady = new Map<any, any>();
/**
 * Create whatever tables/indexes are missing. It only reads when everything exists, so it costs no D1 writes
 * (the free plan allows 100,000 row writes a day, and every index multiplies the cost of each record write).
 */
export function ensureSchema(db: any) {
  const key = db.schemaKey || db;
  if (!schemaReady.has(key)) schemaReady.set(key, (async () => {
    const { results } = await db.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index')").all();
    const have = new Map<any, any>(results.map((r: any) => [r.name, r.sql || '']));
    const ddl = [];
    if (!have.has('records')) ddl.push(`CREATE TABLE records (tenant TEXT NOT NULL, k TEXT NOT NULL, t TEXT NOT NULL, id TEXT NOT NULL, rec TEXT,
      deleted INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, seq INTEGER NOT NULL, origin TEXT, PRIMARY KEY (tenant, k))`);
    if (!have.has('records_seq')) ddl.push('CREATE INDEX records_seq ON records(tenant, seq)');
    if (!have.has('records_t')) ddl.push('CREATE INDEX records_t ON records(tenant, t)');
    if (!have.has('records_gseq')) ddl.push('CREATE INDEX records_gseq ON records(seq)'); // fast MAX(seq) on every write
    // Sign-in from the main page (no pharmacy chosen) looks up a user across every tenant, which records_t (led by
    // tenant) can't serve — without this it full-scans the whole table and times out once the data grows. A PARTIAL
    // index holds only the handful of user rows, so it stays tiny and only costs a write when a user row changes.
    if (!have.has('records_users')) ddl.push("CREATE INDEX records_users ON records(tenant) WHERE t = 'users'");
    if (have.has('records_type')) ddl.push('DROP INDEX records_type'); // not worth its write cost
    // Reports, the daily sheet and the day summary pick sales, expenses and stock movements by date. Without these two
    // expression indexes each of those reads walks every row of that kind the pharmacy ever saved (item 25 of 1.42).
    if (!have.has('records_date')) ddl.push("CREATE INDEX records_date ON records(tenant, t, json_extract(rec, '$.date'))");
    if (!have.has('records_refunded')) ddl.push("CREATE INDEX records_refunded ON records(tenant, t, json_extract(rec, '$.refundedAt'))");
    if (!have.has('tenants')) ddl.push(`CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE, features TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active', secrets TEXT NOT NULL DEFAULT '{}', notes TEXT, created_at TEXT NOT NULL, slug TEXT, branding TEXT, plan TEXT)`);
    else {
      if (!/\bslug\b/.test(have.get('tenants'))) ddl.push('ALTER TABLE tenants ADD COLUMN slug TEXT');
      if (!/\bbranding\b/.test(have.get('tenants'))) ddl.push('ALTER TABLE tenants ADD COLUMN branding TEXT'); // logo and allowed themes, set by the owner
      if (!/\bplan\b/.test(have.get('tenants'))) ddl.push('ALTER TABLE tenants ADD COLUMN plan TEXT'); // the plan and paid-until date, set by the owner (worker/plans.ts)
    }
    if (!have.has('tenants_slug')) ddl.push('CREATE UNIQUE INDEX tenants_slug ON tenants(slug)');
    if (!have.has('client_errors')) ddl.push('CREATE TABLE client_errors (tenant TEXT NOT NULL, k TEXT NOT NULL, message TEXT, stack TEXT, page TEXT, build INTEGER, platform TEXT, kind TEXT, count INTEGER NOT NULL DEFAULT 1, devices INTEGER NOT NULL DEFAULT 1, first_at TEXT, last_at TEXT, PRIMARY KEY (tenant, k))'); // crash reports from devices (src/crash.ts)
    // 2026-11-17 audit P2-10: which devices (by sign-in pass, hashed) reported each error, so "devices" counts devices, not reports
    if (!have.has('client_error_devices')) ddl.push('CREATE TABLE client_error_devices (tenant TEXT NOT NULL, k TEXT NOT NULL, dev TEXT NOT NULL, PRIMARY KEY (tenant, k, dev))');
    if (!have.has('twofa')) ddl.push(twoStepDdl); // two-step sign-in secrets (worker/twostep.ts), never synced
    else if (!/\brecovery\b/.test(have.get('twofa'))) ddl.push('ALTER TABLE twofa ADD COLUMN recovery TEXT'); // 2026-11 audit: recovery codes
    // 1.6 sync protocol 2: op ids already applied, so a request repeated after a lost reply is applied once
    if (!have.has('sync_ops')) ddl.push('CREATE TABLE sync_ops (tenant TEXT NOT NULL, op TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (tenant, op))');
    if (!have.has('snapshot_bounds')) ddl.push('CREATE TABLE snapshot_bounds (tenant TEXT PRIMARY KEY, v TEXT NOT NULL)'); // faster sync stage 3 (worker/snapshot.ts)
    if (!have.has('login_fail')) ddl.push('CREATE TABLE login_fail (email TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL DEFAULT 0)');
    // step 6: wrong passwords per account across every address (worker/throttle.ts), a slowdown rather than a lock
    // step 7: each device's till number in its pharmacy, for document numbers like R-NTD-03-000412 (src/docnumbers.ts)
    if (!have.has('tills')) ddl.push('CREATE TABLE tills (tenant TEXT NOT NULL, device TEXT NOT NULL, n INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (tenant, device))');
    // step 15: each pharmacy's record count, cached (a COUNT(*) read every one of its rows on every push)
    if (!have.has('tenant_counts')) ddl.push('CREATE TABLE tenant_counts (tenant TEXT PRIMARY KEY, n INTEGER NOT NULL, at INTEGER NOT NULL)');
    if (!have.has('login_throttle')) ddl.push('CREATE TABLE login_throttle (k TEXT PRIMARY KEY, n INTEGER NOT NULL, last_at INTEGER NOT NULL)');
    if (!have.has('rtc')) ddl.push('CREATE TABLE rtc (id INTEGER PRIMARY KEY AUTOINCREMENT, tenant TEXT NOT NULL, to_uid TEXT NOT NULL, from_uid TEXT NOT NULL, from_name TEXT, type TEXT NOT NULL, call_id TEXT NOT NULL, data TEXT, at INTEGER NOT NULL)');
    if (!have.has('rtc_to')) ddl.push('CREATE INDEX rtc_to ON rtc(tenant, to_uid, id)'); // instant look-up of calls waiting for a person
    // the Android phones each person is signed in on, so a call rings them even with the app closed (worker/callpush.ts)
    if (!have.has('push_tokens')) ddl.push('CREATE TABLE push_tokens (token TEXT PRIMARY KEY, tenant TEXT NOT NULL, uid TEXT NOT NULL, platform TEXT, at INTEGER NOT NULL)');
    if (!have.has('push_tokens_to')) ddl.push('CREATE INDEX push_tokens_to ON push_tokens(tenant, uid)');
    if (!have.has('file_chunks')) ddl.push('CREATE TABLE file_chunks (tenant TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (tenant, id, n))');
    if (!have.has('files')) ddl.push('CREATE TABLE files (tenant TEXT NOT NULL, id TEXT NOT NULL, name TEXT, type TEXT, size INTEGER, chunks INTEGER, by_uid TEXT, at INTEGER, sha256 TEXT, PRIMARY KEY (tenant, id))');
    // 2026-11 audit: each file's SHA-256 (added: older files have none), and uploads still arriving, with their sender
    else if (!/\bsha256\b/.test(have.get('files'))) ddl.push('ALTER TABLE files ADD COLUMN sha256 TEXT');
    if (!have.has('file_uploads')) ddl.push('CREATE TABLE file_uploads (tenant TEXT NOT NULL, id TEXT NOT NULL, by_uid TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL, type TEXT NOT NULL, next INTEGER NOT NULL, got INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (tenant, id))');
    if (!have.has('owner_config')) ddl.push('CREATE TABLE owner_config (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    // 2026-11 audit: who synced from which device, so a shared till keeps what each of its users needs (deviceView)
    if (!have.has('device_views')) ddl.push('CREATE TABLE device_views (tenant TEXT NOT NULL, device TEXT NOT NULL, uid TEXT NOT NULL, view TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (tenant, device, uid))');
    // 2026-11-26: Mobile Money requests kept in the cloud, so a payment is never lost with the till (worker/payments.ts)
    if (!have.has('pay_requests')) ddl.push(...PAY_DDL);
    // 2026-11-26: each renewable sign-in (sid) and the hash of its current and previous renewal key (never the key)
    // stock review (27 Nov 2026): the app version each device last synced with, for the owner console
    if (!have.has('device_builds')) ddl.push('CREATE TABLE device_builds (tenant TEXT NOT NULL, device TEXT NOT NULL, build INTEGER, version TEXT, platform TEXT, who TEXT, last_at TEXT NOT NULL, PRIMARY KEY (tenant, device))');
    if (!have.has('sign_ins')) ddl.push('CREATE TABLE sign_ins (sid TEXT PRIMARY KEY, tenant TEXT NOT NULL, uid TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, cur TEXT NOT NULL, prev TEXT, revoked INTEGER NOT NULL DEFAULT 0)');
    // 1 Dec 2026 audit: the 21:00 jobs per pharmacy, with retries (worker/nightly.ts)
    if (!have.has('nightly_runs')) ddl.push(NIGHTLY_DDL);
    if (!have.has('reset_codes')) ddl.push('CREATE TABLE reset_codes (k TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL DEFAULT 0)');
    // 23 Dec 2026 (migrations/0004_ai_cashups_billing.sql): the AI's shared medicine cache and daily fair use, shift
    // cash-ups for the owner's summary, plan renewals, and which trials were started (hashes only)
    for (const [t, sql] of Object.entries(GEMINI_DDL)) if (!have.has(t)) ddl.push(sql);
    if (!have.has('shift_cashups')) ddl.push(...CASHUP_DDL);
    if (!have.has('subscription_invoices')) ddl.push(...BILLING_DDL);
    else if (!/\bmethod\b/.test(have.get('subscription_invoices'))) ddl.push('ALTER TABLE subscription_invoices ADD COLUMN method TEXT', 'ALTER TABLE subscription_invoices ADD COLUMN note TEXT');
    // 1.59: the owner console's log, usage per pharmacy, kept counts and copies made before an erase
    for (const [t, sql] of Object.entries(OWNER_DDL)) if (!have.has(t)) ddl.push(...sql);
    if (!have.has('owner_backups')) ddl.push(...BACKUP_DDL);
    if (!have.has('trials')) ddl.push(TRIAL_DDL);
    // dropping an old index is optional: never let it block the API (e.g. when the daily write limit is reached)
    for (const sql of ddl) await db.prepare(sql).run().catch((e: any) => { if (!sql.startsWith('DROP')) throw e; });
  })().catch((e) => { schemaReady.delete(key); throw e; }));
  return schemaReady.get(key);
}

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Owner-Approved',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400', // browsers remember the permission check for a day: one round trip less per sync
};
export const json = (body: any, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors } });
export const httpError = (status: number, message: string | undefined) => Object.assign(new Error(message), { status });

// ---------- crypto helpers ----------
export const te = new TextEncoder();
export const b64url = (buf: any) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export const hex = (buf: any) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s: string | undefined) => hex(await crypto.subtle.digest('SHA-256', te.encode(s)));
export const randomKey = (n = 28) => b64url(crypto.getRandomValues(new Uint8Array(32))).replace(/[-_]/g, '').slice(0, n);
export const safeEqual = (a: string, b: string) => { const x = te.encode(String(a)), y = te.encode(String(b)); return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y); };
// Refuses to build a signing key without a strong secret, so tokens can never be forged against a missing/weak one.
// The purpose is mixed into the key so a signature for one use (a sign-in token) can't be replayed as another
// (a live-connection ticket). (1.2)
export const hmacKey = (env: any, purpose = 'token') => crypto.subtle.importKey('raw', te.encode(purposeLabel(purpose) + tokenSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

async function signToken(env: any, payload: any) {
  const body = b64url(te.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), te.encode(body));
  return 'u.' + body + '.' + b64url(sig);
}
async function readToken(env: any, token: any) {
  const [, body, sig] = token.split('.');
  if (!body || !sig) return null;
  if (!(await crypto.subtle.verify('HMAC', await hmacKey(env), fromB64url(sig), te.encode(body)))) return null;
  const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
  return p.exp > Date.now() ? p : null;
}

// Short-lived ticket for the live WebSocket (1.2): the long-lived sign-in token stays out of the ws:// URL (and so out
// of proxy/server access logs and history). Signed with the 'live' key, valid for two minutes.
const LIVE_TICKET_MS = 120000;
async function signTicket(env: any, payload: any) {
  const body = b64url(te.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env, 'live'), te.encode(body));
  return body + '.' + b64url(sig);
}
async function readTicket(env: any, ticket: string) {
  const [body, sig] = String(ticket || '').split('.');
  if (!body || !sig) return null;
  if (!(await crypto.subtle.verify('HMAC', await hmacKey(env, 'live'), fromB64url(sig), te.encode(body)))) return null;
  const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
  return p.exp > Date.now() ? p : null;
}

// Password hashing and checks: worker/passwords.ts (step 5: constant-time, rounds from PBKDF2_ITER, re-hash on sign-in)

// ---------- tenants ----------
export const DEFAULT_FEATURES = { catalog: true, branches: true, wholesale: true, proformas: true, prescriptions: true, finance: true, reports: true, reminders: true,
  chat: true, labels: true, import: true, reorder: true, transfers: true, momo: true, drugInfo: true, shifts: true,
  promos: true, hourly: true, calendar: true, weather: true, ai: true, aiPremium: true, cashierDesk: false };
/** Which web app a pharmacy uses: always the React app ('classic'), the owner's decision (25 Nov 2026: the Flutter app is
 *  retired, archive/README.md). A browser still on the old Flutter web app is sent to it at sign-in. A stored
 *  features.newApp is no longer read. */
const webAppOf: (tenant?: any) => string = () => 'classic';

/** The original single-pharmacy deployment becomes tenant "main", keyed by the SYNC_KEY secret. */
let mainChecked = false; // once per Worker instance; writes only if the main pharmacy's sync key changed
async function ensureMainTenant(env: any) {
  if (!env.SYNC_KEY || mainChecked) return;
  const h = await sha256(env.SYNC_KEY);
  const cur = await env.DB.prepare("SELECT key_hash FROM tenants WHERE id = 'main'").first('key_hash');
  // Never re-creates "main": if the owner deleted it, it stays deleted (pharmacies are created in the owner console)
  if (cur && cur !== h) await env.DB.prepare("UPDATE tenants SET key_hash = ?1 WHERE id = 'main'").bind(h).run();
  mainChecked = true;
}
export const tenantById = (env: any, id: string) => env.DB.prepare('SELECT * FROM tenants WHERE id = ?1').bind(id).first();
/** A pharmacy by its web address (slug) or its code */
const tenantByCode = (env: any, code: string) => env.DB.prepare('SELECT * FROM tenants WHERE slug = ?1 OR id = ?1 ORDER BY slug = ?1 DESC LIMIT 1').bind(code).first();
export const slugify = (s: string) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const RESERVED = new Set<any>(['api', 'owner', 'assets', 'index', 'sw', 'manifest', 'favicon', 'admin', 'login', 'app', 'www']);

/** → { tenant, role, name, uid } for a valid pharmacy sync key or staff token; null otherwise */
async function authenticate(req: Request, env: any) {
  const got = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!got) return null;
  let who = null;
  let pass = null;
  if (got.startsWith('u.')) {
    const p = await readToken(env, got).catch(() => null);
    if (p) { who = { tenant: p.tn || MAIN, role: p.role, name: p.name, uid: p.sub, sig: sigOf(got), sid: p.sid || '', from: p.from }; pass = p; }
  } else {
    const t = await env.DB.prepare('SELECT id FROM tenants WHERE key_hash = ?1').bind(await sha256(got)).first();
    if (t) who = { tenant: t.id, role: 'admin', name: 'sync key', viaKey: true };
  }
  if (!who) return null;
  const t = await tenantById(env, who.tenant);
  if (!t) return null;
  if (t.status !== 'active') throw httpError(403, 'This pharmacy account is suspended. Please contact your RxPOS provider.');
  // A staff token only counts while that person still exists (and isn't disabled) in this pharmacy: removed staff are
  // signed out at once, and a device from a deleted pharmacy can't push its old data into a new one with the same address
  if (who.uid) {
    const u = await env.DB.prepare('SELECT rec FROM records WHERE tenant = ?1 AND k = ?2 AND deleted = 0').bind(who.tenant, 'users|' + who.uid).first();
    const rec = u ? JSON.parse(u.rec || '{}') : null;
    if (!rec || rec.disabled) return null;
    // 2026-11 audit: a password reset, "sign out everywhere" or a sign-out ends sign-in passes issued before it
    if (!sessionOk(rec, pass, who.sig)) return null;
    // 1.2 trust the role on the user record, not the one baked into the token: a demotion takes effect on the next
    // request instead of lingering until the token expires. (This record is already read for the disabled check.)
    if (rec.role) who.role = roleKey(rec); // all of the person's roles
  }
  return { ...who, tenantRow: t };
}

/** A built-in catalog medicine this pharmacy never stored: its cost and prices as the catalog has them */
const CATALOG_COL = Object.fromEntries(CATALOG.columns.map((c, i) => [c, i]));
export function catalogProduct(id: string) {
  const row: any = /^cat-\d+$/.test(String(id)) ? CATALOG.rows[Number(String(id).slice(4)) - 1] : null;
  if (!row) return null;
  // as the apps build it (src/store.tsx baseProduct)
  const price = row[CATALOG_COL.price], wholesale = row[CATALOG_COL.wholesale] || price;
  return { price, wholesale, cost: row[CATALOG_COL.cost] || Math.round(wholesale * 0.8) };
}

/** Every permission of this role in this pharmacy, read once: a Set, or 'all' for an administrator */
export async function permsOf(env: any, tenant: any, role: string) {
  if (role === 'admin') return 'all';
  const ids = roleIds(role);
  if (ids.length > 1) { // a person with several roles may do what any of them allows
    const each: any[] = await Promise.all(ids.map((id) => permsOf(env, tenant, id)));
    return new Set<any>(each.flatMap((s) => (s === 'all' ? [] : [...s])));
  }
  const r = await env.DB.prepare('SELECT rec FROM records WHERE tenant = ?1 AND k = ?2 AND deleted = 0').bind(tenant, 'roles|' + role).first();
  let rec;
  try { rec = upgradeRole(r?.rec ? JSON.parse(r.rec) : null); } catch { rec = null; }
  if (Array.isArray(rec?.permissions)) return new Set<any>(rec.permissions);
  return DEFAULT_ROLE_PERMS[role] || new Set<any>();
}
/** 2026-11 audit: which tables this person receives (worker/policy.ts READ_GROUPS); the pharmacy key gets everything */
const viewFor = async (env: any, who: any) => readView(who.viaKey ? 'all' : await permsOf(env, who.tenant, who.role));

// 2026-11 audit: a device's view is the widest of the people who synced from it in the offline window, so a shared
// till keeps what its manager needs offline while a cashier's own phone only gets the cashier's tables. Devices the
// cloud already served before this rule (they registered a till number before it began) keep the old view for 30
// days, so no record they already expected stops arriving at once.
const DEVICE_VIEW_DAYS = 30; // src/offline.ts OFFLINE_DAYS
let viewsSince: number | null = null; // when this rule began on this database (owner_config 'views_since'), read once per instance
export async function deviceView(env: any, who: any, deviceId: any, mine: any) {
  if (who.viaKey || !who.uid || !deviceId) return mine;
  const db = env.DB, dev = String(deviceId).slice(0, 80), now = Date.now();
  if (viewsSince === null) {
    await db.prepare("INSERT INTO owner_config (k, v) VALUES ('views_since', ?1) ON CONFLICT(k) DO NOTHING").bind(String(now)).run().catch(() => {});
    viewsSince = Number(await db.prepare("SELECT v FROM owner_config WHERE k = 'views_since'").first('v')) || now;
  }
  const { results } = await db.prepare('SELECT uid, view, at FROM device_views WHERE tenant = ?1 AND device = ?2').bind(who.tenant, dev).all();
  const rows = results || [];
  const own = rows.find((r: any) => r.uid === who.uid);
  // written when it changes, and at most once a day otherwise (a sync every 10 s must not cost a write each time)
  if (!own || own.view !== mine.key || now - own.at > 864e5) {
    await db.prepare('INSERT INTO device_views (tenant, device, uid, view, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(tenant, device, uid) DO UPDATE SET view = ?4, at = ?5')
      .bind(who.tenant, dev, who.uid, mine.key, now).run().catch((e: any) => console.warn('device view not saved', e.message));
  }
  const recent = rows.filter((r: any) => r.uid !== who.uid && now - r.at < DEVICE_VIEW_DAYS * 864e5).map((r: any) => r.view);
  const v = widestView([mine.key, ...recent]);
  if (now - viewsSince < DEVICE_VIEW_DAYS * 864e5) {
    const at = await db.prepare('SELECT at FROM tills WHERE tenant = ?1 AND device = ?2').bind(who.tenant, dev).first('at');
    if (at && Date.parse(at) < viewsSince) return widestView([v.key, legacyView(mine.key).key]);
  }
  return v;
}

// ---------- revocable sign-ins (2026-11 audit) ----------
// A pass used to count for 30 days whatever happened: a new password or a sign-out left every old pass working.
// The user record now carries, on the server only (USER_SECRETS): sessionsFrom (passes issued before it are over),
// sessionKeep (the one pass that made the change and stays, e.g. the device where the person changed their own
// password) and revoked (passes signed out one by one, until they would have expired anyway).
/** A short, stable name for one pass: the first 22 characters of its signature (not enough to forge anything) */
const sigOf = (token: any) => String(token || '').split('.')[2]?.slice(0, 22) || '';
/** When a pass was issued; passes from before 2026-11 carry no iat, so it is worked out from their expiry */
const issuedAt = (p: any) => Number(p?.iat) || (Number(p?.exp) || 0) - TOKEN_DAYS * 864e5;
export function sessionOk(rec: any, p: any, sig: string | undefined) {
  if (!p) return true; // the pharmacy key: not a person's pass
  // a renewable sign-in (sid) counts from when the password was typed, whatever pass of it this is
  const kept = !!rec.sessionKeep && (rec.sessionKeep === sig || (!!p.sid && rec.sessionKeep === 'sid:' + p.sid));
  if (rec.sessionsFrom && (p.sid && p.from ? Number(p.from) : issuedAt(p)) < Number(rec.sessionsFrom) && !kept) return false;
  if (Array.isArray(rec.revoked) && rec.revoked.some((x: any) => x && (x.s === sig || (!!p.sid && x.sid === p.sid)))) return false;
  return true;
}
/** What stays when a person ends their other sign-ins: this sign-in (renewable) or this pass (an old long one) */
export const keepOf = (who: any) => (who.sid ? 'sid:' + who.sid : who.sig || '');

// ---------- renewable sign-ins (2026-11-26) ----------
const newRefresh = (sid: string) => 'r.' + sid + '.' + b64url(crypto.getRandomValues(new Uint8Array(32)));
const sidOfRefresh = (r: string) => { const m = /^r\.([A-Za-z0-9_-]{8,64})\.[A-Za-z0-9_-]{20,}$/.exec(String(r || '')); return m ? m[1] : ''; };
/** A short pass for a renewable sign-in. `from`: when the password was typed (a new password or sign-out everywhere ends it) */
const shortPass = (env: any, u: any, tenant: any, sid: string, from: number) => signToken(env, { sub: u.id, tn: tenant, name: u.name, role: u.role, sid, from, iat: Date.now(), exp: Date.now() + ACCESS_MINUTES * 60000 });
/** Start a renewable sign-in after the password (and two-step code) was right → { token, refresh, sid, exp } */
async function startSignIn(env: any, u: any, tenant: any, from = Date.now()) {
  const sid = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const refresh = newRefresh(sid), now = Date.now();
  await env.DB.prepare('INSERT INTO sign_ins (sid, tenant, uid, created, last, cur) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(sid, tenant, u.id, from, now, await sha256(refresh)).run();
  return { token: await shortPass(env, u, tenant, sid, from), refresh, sid, exp: now + ACCESS_MINUTES * 60000 };
}
/** POST /api/token/refresh { refresh } → a new short pass and the next renewal key; the one sent is used up.
 *  { refresh, end: true } ends that sign-in instead.
 *  An app from before renewal sends its old long pass instead (Authorization, no refresh): it is swapped once for a
 *  renewable sign-in and the old pass ends. */
async function renewSignIn(env: any, req: any, body: any) {
  const now = Date.now();
  const refresh = String(body.refresh || '');
  if (!refresh) {
    const got = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const who: any = got.startsWith('u.') ? await authenticate(req, env) : null;
    if (!who?.uid || who.sid) return json({ error: 'Sign in again.' }, 401);
    const u = await existingRec(env.DB, who.tenant, 'users', who.uid);
    if (!u) return json({ error: 'Sign in again.' }, 401);
    const p = await readToken(env, got).catch(() => null);
    const out = await startSignIn(env, u, who.tenant, issuedAt(p));
    const live = (Array.isArray(u.revoked) ? u.revoked : []).filter((x: any) => x && x.exp > now).slice(-199);
    await serverWrite(env, who.tenant, 'users', who.uid, { ...u, revoked: [...live, { s: who.sig, exp: Number(p?.exp) || now + TOKEN_DAYS * 864e5 }] });
    return json(out);
  }
  const sid = sidOfRefresh(refresh);
  const row = sid && (await env.DB.prepare('SELECT * FROM sign_ins WHERE sid = ?1').bind(sid).first());
  if (!row || row.revoked) return json({ error: 'This sign-in has ended. Sign in again.' }, 401);
  const h = await sha256(refresh);
  if (!safeEqual(h, row.cur)) {
    // an older key of this sign-in: another window of the same app renewed a moment ago (it holds the new key), or
    // the key was copied and used elsewhere. A minute's grace for the first; after that the whole sign-in ends.
    if (row.prev && safeEqual(h, row.prev) && now - Number(row.last) < 60000) return json({ error: 'Already renewed on this device.', renewed: true }, 409);
    if (row.prev && safeEqual(h, row.prev)) await env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE sid = ?1').bind(sid).run();
    return json({ error: 'This sign-in has ended. Sign in again.' }, 401);
  }
  if (body.end) { // the device signs this sign-in out (another person signed in on it with their password)
    await env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE sid = ?1').bind(sid).run();
    return json({ ok: true });
  }
  if (now - Number(row.last) > REFRESH_IDLE_DAYS * 864e5 || now - Number(row.created) > REFRESH_MAX_DAYS * 864e5) {
    await env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE sid = ?1').bind(sid).run();
    return json({ error: 'This sign-in has expired. Sign in again with your password.' }, 401);
  }
  const t = await tenantById(env, row.tenant);
  if (!t || t.status !== 'active') return json({ error: 'This pharmacy account is suspended. Please contact your RxPOS provider.' }, 403);
  const u = await existingRec(env.DB, row.tenant, 'users', row.uid);
  if (!u || u.disabled || !sessionOk(u, { sid, from: row.created, iat: row.created }, '')) {
    await env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE sid = ?1').bind(sid).run();
    return json({ error: 'This sign-in has ended. Sign in again.' }, 401);
  }
  const next = newRefresh(sid);
  // compare-and-set on the current key: two renewals with the same key can't both win
  const r = await env.DB.prepare('UPDATE sign_ins SET prev = cur, cur = ?2, last = ?3 WHERE sid = ?1 AND cur = ?4 AND revoked = 0').bind(sid, await sha256(next), now, row.cur).run();
  if (!(r.meta?.changes > 0)) return json({ error: 'Already renewed on this device.', renewed: true }, 409);
  return json({ token: await shortPass(env, u, row.tenant, sid, Number(row.created)), refresh: next, sid, exp: now + ACCESS_MINUTES * 60000 });
}
/** The user's fields that end every pass issued until now, except `keep` (a pass's sigOf) */
export const endSessions = (keep = '') => ({ sessionsFrom: Date.now(), sessionKeep: keep || undefined, revoked: [] });
/** End renewable sign-ins in the sign_ins table too (their renewal keys stop at once), all of a person's but `keepSid` */
const endSignIns = (env: any, tenant: any, uid: any, keepSid = '') => env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE tenant = ?1 AND uid = ?2 AND sid != ?3').bind(tenant, uid, keepSid).run()
  .catch((e: any) => console.warn('sign-ins not ended', e.message));
/** 2026-11-17 audit: end these people's open live connections (calls, change pushes); never fails the caller */
export const closeLive = (env: any, tenant: any, uids: any) => (env.HUB && uids.length ? env.HUB.get(env.HUB.idFromName(tenant)).fetch('https://hub/close', { method: 'POST', body: JSON.stringify({ uids }), signal: AbortSignal.timeout(5000) })
  .catch((e: any) => console.warn('closing live connections failed', e.message)) : null);

/** Has this person any one of these permissions? (one read of the role) */
export const anyPerm = async (env: any, who: any, list: any[]) => { if (who.viaKey) return true; const p = await permsOf(env, who.tenant, who.role); return p === 'all' || list.some((x: any) => p.has(x)); };

/** Does this role (in this pharmacy) have the permission? Admin always does. */
export async function roleCan(env: any, tenant: any, role: string, perm: string): Promise<boolean> {
  if (role === 'admin') return true;
  const ids = roleIds(role);
  if (ids.length > 1) return (await Promise.all(ids.map((id) => roleCan(env, tenant, id, perm)))).some(Boolean);
  const r = await env.DB.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'roles' AND id = ?2 AND deleted = 0").bind(tenant, role).first();
  const rec = upgradeRole(r?.rec ? JSON.parse(r.rec) : null); // a role saved before 30 Nov 2026 reads its new switches (src/access.ts)
  // A stored (customised) role wins; otherwise fall back to the built-in role's permissions.
  if (rec?.permissions) return rec.permissions.includes(perm);
  return DEFAULT_ROLE_PERMS[role]?.has(perm) || false;
}

/** Write a record from the server (license, password reset, owner actions) so devices pick it up on their next sync. */
export async function serverWrite(env: any, tenant: any, t: string, id: string, rec: any, deleted = false) {
  const at = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'server', (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
    ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = excluded.deleted, at = excluded.at, origin = 'server', seq = excluded.seq`)
    .bind(tenant, t + '|' + id, t, id, deleted ? null : JSON.stringify({ ...rec, id, updatedAt: at }), deleted ? 1 : 0, at).run();
}
export const brandingOf = (t: any) => { try { return JSON.parse(t.branding || '{}'); } catch { return {}; } };
export const writeLicense = (env: any, t: any) => serverWrite(env, t.id, 'license', 'license', { tenant: t.id, name: t.name, status: t.status, features: { ...DEFAULT_FEATURES, ...JSON.parse(t.features || '{}') }, branding: brandingOf(t), plan: planOf(t) });

// ---------- login & password recovery ----------
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
// step 6 (worker/throttle.ts): the per-account slowdown. Keyed by pharmacy and email/username whether or not such an
// account exists, so the answer never tells anyone which accounts are real.
const throttleRow = (env: any, k: string) => env.DB.prepare('SELECT n, last_at FROM login_throttle WHERE k = ?1').bind(k).first();
// 2026-11-17 audit: one statement per wrong try (a read-then-write lost the count under concurrent tries), and while an
// account is slowed down each try claims its slot by moving last_at (compare-and-set), so a burst gets one try per slot
const throttleFail = (env: any, k: string) => env.DB.prepare(`INSERT INTO login_throttle (k, n, last_at) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET
  n = CASE WHEN ?2 - last_at > ?3 THEN 1 ELSE n + 1 END, last_at = ?2`).bind(k, Date.now(), WINDOW_MS).run();
const throttleClaim = async (env: any, k: string, row: any) => {
  if (!row || Date.now() - Number(row.last_at) > WINDOW_MS || Number(row.n) < STEPS[STEPS.length - 1][0]) return true; // not slowed down
  const r = await env.DB.prepare('UPDATE login_throttle SET last_at = ?3 WHERE k = ?1 AND last_at = ?2').bind(k, row.last_at, Date.now()).run();
  return (r.meta?.changes || 0) > 0; // another try took this slot first
};
export const throttleClear = (env: any, ...keys: string[]) => env.DB.batch(keys.map((k) => env.DB.prepare('DELETE FROM login_throttle WHERE k = ?1').bind(k)));
const slowedDown = (ms: number) => json({ error: `Too many wrong passwords for this account. Try again in ${waitText(ms)}, or use "Forgot password".`, retryAfter: Math.ceil(ms / 1000) }, 429);
/** Daily: forget finished locks, part-counts of wrong tries and old slowdowns (both tables grew forever before) */
export async function pruneSignInTables(db: any) {
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM login_fail WHERE until = 0 OR until < ?1').bind(now),
    db.prepare('DELETE FROM login_throttle WHERE last_at < ?1').bind(now - 24 * 3600e3),
    db.prepare('DELETE FROM sign_ins WHERE revoked = 1 OR last < ?1 OR created < ?2').bind(now - REFRESH_IDLE_DAYS * 864e5, now - REFRESH_MAX_DAYS * 864e5),
  ]);
}

// A person signs in with their email, or with a username their pharmacy gave them. A username is matched only inside
// its own pharmacy (two shops may each have a "mary"), so it always comes with a pharmacy code.
const identOf = (s: any) => String(s || '').trim().toLowerCase().slice(0, 200);
const userMatches = (u: any, ident: string) => u && !u.disabled && (identOf(u.email) === ident || (u.username && identOf(u.username) === ident));

async function findUsers(env: any, ident: string, tenant: string) {
  const q = tenant
    ? env.DB.prepare("SELECT tenant, rec FROM records WHERE t = 'users' AND deleted = 0 AND tenant = ?1").bind(tenant)
    : env.DB.prepare("SELECT tenant, rec FROM records WHERE t = 'users' AND deleted = 0");
  const { results } = await q.all();
  return results.map((r: any) => ({ tenant: r.tenant, u: JSON.parse(r.rec) })).filter((x: any) => userMatches(x.u, ident));
}

export async function pickUser(env: any, body: any) {
  const email = identOf(body.email);
  const code = body.tenant ? String(body.tenant).trim().toLowerCase() : '';
  const tenant = code ? (await tenantByCode(env, code))?.id || code : '';
  if (email && !email.includes('@') && !tenant) throw httpError(400, 'Enter your pharmacy name or code together with your username.');
  const found = await findUsers(env, email, tenant);
  if (found.length > 1) throw httpError(409, 'This email is used at more than one pharmacy. Enter your pharmacy code to continue.');
  return { email, tenant: found[0]?.tenant || tenant || MAIN, match: found[0] };
}

async function login(env: any, body: any, ip: string | undefined) {
  // The owner can sign in here too (main page, no pharmacy chosen): owner email + owner password → owner console
  if (!body.tenant) {
    const own = await ownerMainLogin(env, body.email, body.password, ip);
    if (own) {
      const res = await pharmacyLogin(env, body, own.match ? own.token : null, ip);
      if ((res.status === 401 || res.status === 429) && own.owner && !own.locked) await ownerMainFail(env, ip); // wrong owner password and no staff account opened either
      if (res.status === 401 && own.locked) return json({ error: 'Too many wrong passwords. Owner sign-in is locked for a few minutes; use the master key on the owner page.' }, 429);
      return res;
    }
  }
  return pharmacyLogin(env, body, null, ip);
}

/** Staff sign-in. ownerToken: set when the same email + password is also the owner's (then the owner console is offered). */
async function pharmacyLogin(env: any, body: any, ownerToken: string | null, ip = 'noip') {
  // a manager approving on a till that isn't told staff emails (worker/costs.ts): the account by its id
  if (!body.email && body.uid && body.tenant) {
    const t = await tenantByCode(env, String(body.tenant).trim().toLowerCase());
    const u = t ? await existingRec(env.DB, t.id, 'users', String(body.uid)) : null;
    body = { ...body, email: u?.email || u?.username || 'uid:' + String(body.uid).slice(0, 80) };
  }
  const OWNER_CHOICE = { code: '__owner__', name: 'RxPOS owner', role: 'owner' };
  // One email at several pharmacies and no pharmacy chosen: the password decides which accounts are theirs, and if it
  // opens more than one the person picks the pharmacy. Nothing is revealed before the password is right.
  if (!body.tenant && String(body.email || '').includes('@')) {
    const email0 = String(body.email || '').trim().toLowerCase().slice(0, 200);
    const found = await findUsers(env, email0, '');
    if (found.length > 1) {
      const key = ip + '|*:' + email0;
      const fail = await env.DB.prepare('SELECT n, until FROM login_fail WHERE email = ?1').bind(key).first();
      if (fail && fail.until > Date.now()) {
        const mins = Math.ceil((fail.until - Date.now()) / 60000);
        return json({ error: `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? '' : 's'}, or use "Forgot password".` }, 429);
      }
      const slowKey = '*:' + email0, slow = await throttleRow(env, slowKey);
      if ((waitFor(slow) || !(await throttleClaim(env, slowKey, slow))) && !ownerToken) return slowedDown(waitFor(slow) || 60000);
      const ok = [];
      for (const f of found.slice(0, 10)) if (await verifyPassword(f.u, String(body.password || ''))) ok.push(f);
      if (!ok.length && ownerToken) return json({ owner: { token: ownerToken } });
      if (!ok.length) {
        await throttleFail(env, slowKey);
        const n = (fail && fail.until <= Date.now() && fail.until > 0 ? 0 : fail?.n || 0) + 1;
        const until = n >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0;
        await env.DB.prepare('INSERT INTO login_fail (email, n, until) VALUES (?1, ?2, ?3) ON CONFLICT(email) DO UPDATE SET n = ?2, until = ?3').bind(key, until ? 0 : n, until).run();
        return json({ error: until ? `Too many wrong passwords. Sign-in is locked for ${LOCK_MINUTES} minutes.` : `Wrong email or password (${MAX_FAILS - n} attempt${MAX_FAILS - n === 1 ? '' : 's'} left before a ${LOCK_MINUTES}-minute lock).` }, until ? 429 : 401);
      }
      if (fail) await env.DB.prepare('DELETE FROM login_fail WHERE email = ?1').bind(key).run();
      if (slow) await throttleClear(env, slowKey);
      const choices = [];
      for (const f of ok) {
        const t = await tenantById(env, f.tenant);
        if (t && t.status === 'active') choices.push({ code: t.slug || t.id, name: t.name, role: f.u.role || '' });
      }
      if (!choices.length && !ownerToken) return json({ error: 'This pharmacy account is suspended. Please contact your RxPOS provider.' }, 403);
      if (ownerToken) return json({ choose: [...choices.sort((a, b) => a.name.localeCompare(b.name)), OWNER_CHOICE], ownerToken });
      if (choices.length > 1) return json({ choose: choices.sort((a, b) => a.name.localeCompare(b.name)) });
      body = { ...body, tenant: choices[0].code };
    }
  }
  const { email, tenant, match } = await pickUser(env, body);
  const lockKey = ip + '|' + tenant + ':' + email;
  // 2026-11-17 audit: a try is reserved (counted) before the password is checked, in one statement, so concurrent
  // tries can't all pass a lock check made on a stale count; the count is cleared when the sign-in succeeds
  const fail = await env.DB.prepare(`INSERT INTO login_fail (email, n, until) VALUES (?1, 1, 0) ON CONFLICT(email) DO UPDATE SET
    n = CASE WHEN until > 0 AND until <= ?2 THEN 1 ELSE n + 1 END, until = CASE WHEN until > 0 AND until <= ?2 THEN 0 ELSE until END RETURNING n, until`).bind(lockKey, Date.now()).first();
  if (fail.until <= Date.now() && fail.n > MAX_FAILS) { fail.until = Date.now() + LOCK_MINUTES * 60000; await env.DB.prepare('UPDATE login_fail SET n = 0, until = ?2 WHERE email = ?1').bind(lockKey, fail.until).run(); }
  if (fail.until > Date.now()) {
    if (ownerToken) return json({ owner: { token: ownerToken } }); // staff account locked, but this is the owner's correct password
    const mins = Math.ceil((fail.until - Date.now()) / 60000);
    return json({ error: `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? '' : 's'}, or use "Forgot password".` }, 429);
  }
  const slowKey = tenant + ':' + email, slow = await throttleRow(env, slowKey);
  if ((waitFor(slow) || !(await throttleClaim(env, slowKey, slow))) && !ownerToken) return slowedDown(waitFor(slow) || 60000);
  if (!match || !(await verifyPassword(match.u, String(body.password || '')))) {
    if (ownerToken) return json({ owner: { token: ownerToken } }); // it is the owner's password: straight to the owner console
    await throttleFail(env, slowKey);
    const n = fail.n; // this try was counted when it was reserved
    const until = n >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0;
    if (until) await env.DB.prepare('UPDATE login_fail SET n = 0, until = ?2 WHERE email = ?1').bind(lockKey, until).run();
    return json({ error: until ? `Too many wrong passwords. Sign-in is locked for ${LOCK_MINUTES} minutes.` : `Wrong email or password (${MAX_FAILS - n} attempt${MAX_FAILS - n === 1 ? '' : 's'} left before a ${LOCK_MINUTES}-minute lock).` }, until ? 429 : 401);
  }
  const t = await tenantById(env, match.tenant);
  if (!t || t.status !== 'active') return ownerToken ? json({ owner: { token: ownerToken } }) : json({ error: 'This pharmacy account is suspended. Please contact your RxPOS provider.' }, 403);
  // the same email and password is also the owner's: let them choose the pharmacy or the owner console
  if (ownerToken) return json({ choose: [{ code: t.slug || t.id, name: t.name, role: match.u.role || '' }, OWNER_CHOICE], ownerToken });
  const u = match.u;
  // two-step sign-in: the password was right; now the code from the person's authenticator app
  const tf = await twoStepOf(env, match.tenant, u.id);
  if (tf?.enabled) {
    if (!body.otp) return json({ twoFactor: true });
    // 2026-11 audit: a one-time recovery code works instead of the app's code (and is used up)
    const recovery = looksLikeRecovery(body.otp);
    const step = recovery ? ((await useRecoveryCode(env, match.tenant, u.id, tf, body.otp)) ? 0 : -1) : await totpCheck(tf.secret, body.otp, tf.last_step);
    if (step < 0) {
      await throttleFail(env, slowKey); // a wrong two-step code counts like a wrong password
      const n = fail.n; // a wrong two-step code uses up the try reserved above
      const until = n >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0;
      if (until) await env.DB.prepare('UPDATE login_fail SET n = 0, until = ?2 WHERE email = ?1').bind(lockKey, until).run();
      return json({ twoFactor: true, error: until ? `Too many wrong codes. Sign-in is locked for ${LOCK_MINUTES} minutes.` : 'That code is not right. Type the newest code from your authenticator app.' }, until ? 429 : 401);
    }
    if (recovery) await serverWrite(env, match.tenant, 'audit', crypto.randomUUID(), { date: new Date().toISOString(), user: u.name, action: 'Signed in with a two-step recovery code', details: '', branchId: 'main' });
    else await markUsed(env, match.tenant, u.id, step);
  }
  await env.DB.prepare('DELETE FROM login_fail WHERE email = ?1').bind(lockKey).run(); // only once the code is right too
  if (slow) await throttleClear(env, slowKey);
  // step 5: the password was right, so a weaker hash (fewer rounds than PBKDF2_ITER, or the old unsalted one) is
  // replaced now. Never at the cost of the sign-in: a failure here is logged and the person is signed in as usual.
  try {
    const next = await upgradeHash(u, String(body.password || ''), env);
    if (next) await serverWrite(env, match.tenant, 'users', u.id, { ...u, ...next });
  } catch (e: any) { console.warn('password re-hash skipped:', e.message); }
  // an app that renews its sign-in (session: 2) gets a short pass and a renewal key; an older app the long pass
  const pass = Number(body.session) >= 2 ? await startSignIn(env, u, match.tenant)
    : { token: await signToken(env, { sub: u.id, tn: match.tenant, name: u.name, role: u.role, iat: Date.now(), exp: Date.now() + TOKEN_DAYS * 864e5 }) };
  return json({ ...pass, tenant: match.tenant, slug: t.slug || match.tenant, pharmacy: t.name, app: webAppOf(t), user: { id: u.id, name: u.name, email: u.email, role: u.role, ...(Array.isArray(u.roles) && u.roles.length ? { roles: u.roles } : {}) } }); // role: the first, as older apps read it
}

/** The caller's IP (Cloudflare sets CF-Connecting-IP); a fixed fallback keeps local/dev working. */
const clientIp = (req: any) => (req && (req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || '').split(',')[0].trim()) || 'noip';

export const mask = (s: string, keep = 3) => (s.length <= keep ? '***' : s.slice(0, keep) + '***' + s.slice(-2));

export async function sendEmail(env: any, to: any, subject: string, text: string) {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) throw httpError(400, 'Password emails are not set up yet. Ask your administrator to reset your password.');
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'RxPOS' }, to: [{ email: to }], subject, textContent: text }),
  });
  if (!r.ok) throw httpError(502, 'The email could not be sent (' + r.status + ').');
}

export const RESET_PER_ACCOUNT = 3, RESET_PER_TENANT = 20; // reset codes per hour
// Payments and SMS (1.9): a sane ceiling and an hourly per-pharmacy cap. Generous for a busy counter; a per-tenant
// override can come later. takeHourly below is a generic hourly per-key allowance, reused here.
const MAX_PAY_UGX = 20_000_000; // one Mobile Money request
const PAY_PER_TENANT = 240, SMS_PER_TENANT = 240; // per hour, per pharmacy
const SMS_MAX_RECIPIENTS = 20; // 2026-11-17 audit: phones in one /api/sms request (the apps send one at a time)

// 2026-11-17 audit: take `units` from an hourly allowance in one statement (a read-then-write let a burst of concurrent
// requests all pass the cap). → true when taken, false when the hour's allowance is used up.
export async function takeHourly(env: any, k: string, cap: number, units = 1) {
  const now = Date.now();
  const r = await env.DB.prepare(`INSERT INTO reset_codes (k, code_hash, expires, tries, sent, window_start) VALUES (?1, '', 0, 0, ?3, ?2)
    ON CONFLICT(k) DO UPDATE SET sent = CASE WHEN ?2 - window_start >= 3600000 THEN ?3 ELSE sent + ?3 END,
      window_start = CASE WHEN ?2 - window_start >= 3600000 THEN ?2 ELSE window_start END
    WHERE ?2 - window_start >= 3600000 OR sent + ?3 <= ?4 RETURNING sent`).bind(k, now, units, cap).first();
  return !!r && units <= cap;
}

// The website's "Talk to us" form (27 Nov 2026, src/pages/Welcome.tsx): a pharmacy asking about RxPOS. It is emailed to
// the owner (worker/email.ts alertRecipient) and stored nowhere else; it touches no pharmacy's data. At most 5 a hour
// from one address and 30 a hour in all, so the form can't be used to flood the owner's inbox.
export const CONTACT_PER_IP = 5, CONTACT_ALL = 30;
export function contactText(b: any) {
  /* eslint-disable no-control-regex -- control characters are what these take out */
  const clip = (v: any, n: number | undefined) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
  const f = { name: clip(b?.name, 80), pharmacy: clip(b?.pharmacy, 120), phone: clip(b?.phone, 30), email: clip(b?.email, 120), town: clip(b?.town, 60), branches: clip(b?.branches, 10), message: String(b?.message ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 1500) };
  /* eslint-enable no-control-regex */
  if (b?.website) return { error: 'spam' }; // a hidden field people never see: only robots fill it
  if (f.name.length < 2 || f.pharmacy.length < 2) return { error: 'Please give your name and your pharmacy\'s name.' };
  if (!/^\+?[\d\s-]{9,16}$/.test(f.phone)) return { error: 'Please give a phone number we can call or WhatsApp.' };
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return { error: 'That email address doesn\'t look right (or leave it empty).' };
  const text = [`${f.name} from ${f.pharmacy}${f.town ? ` (${f.town})` : ''} would like to hear about RxPOS.\n`, `Phone / WhatsApp: ${f.phone}`, f.email && `Email: ${f.email}`,
    f.branches && `Branches: ${f.branches}`, f.message && `\nMessage:\n${f.message}`].filter(Boolean).join('\n');
  return { subject: `RxPOS enquiry: ${f.pharmacy}`, text };
}
async function contactRequest(env: any, body: any, ip = 'noip') {
  const c = contactText(body);
  if (c.error === 'spam') return json({ sent: true });
  if (c.error) return json({ error: c.error }, 400);
  if (!(await takeHourly(env, '__contact_ip__:' + ip, CONTACT_PER_IP)) || !(await takeHourly(env, '__contact_all__', CONTACT_ALL))) return json({ error: 'Too many messages right now. Please try again in an hour, or call us.' }, 429);
  const to = await alertRecipient(env);
  if (!(await sendAlert({ ...env, BREVO_SENDER_NAME: 'RxPOS website' }, to, c.subject, c.text))) return json({ error: 'Your message could not be sent just now. Please try again later.' }, 503);
  return json({ sent: true });
}

// ---------- sync ----------
/** One record as a sync change, built by hand so stored JSON is not parsed and re-serialised (keeps CPU low) */
export const itemJson = (r: any, view = 'all', uid = '') => `{"t":${JSON.stringify(r.t)},"id":${JSON.stringify(r.id)},"at":${JSON.stringify(r.at)},"deleted":${r.deleted ? 'true' : 'false'},"rec":${stripUserSecrets(r.t, r.rec, view, uid)}}`;
/** A pharmacy's restore epoch (changes when its data is restored): its own marker, else the whole cloud's (worker/backup.ts) */
const epochOf = async (db: any, tenant: any) => (await db.prepare(EPOCH_SQL).bind(epochKey(tenant)).first())?.v || '0';
/** What a person's role may see in a full download (as in sync): worker/policy.ts READ_GROUPS */
const viewOf = (env: any) => async (who: any, deviceId: any) => {
  const v = await deviceView(env, who, deviceId, await viewFor(env, who));
  return { ...v, hideHr: v.hidden.has('payrolls'), hideChecks: v.hidden.has('anomalies'), payroll: PAYROLL_TABLES };
};
/** Stage 4: does a device with window start W keep this stored row? (src/historywindow.ts; a deleted record: yes) */
export const keepsRow = (r: any, W: string) => {
  if (r.deleted || !WINDOWED.has(r.t)) return true;
  try { return keepsInWindow(r.t, JSON.parse(r.rec), W); } catch { return true; }
};
export const windowOf = (body: any) => validWindow(body?.window);

/**
 * POST /api/history { t, from, to, after }: the records of one table dated in [from, to), paged, for a page on a device
 * keeping recent history (stage 4, src/history.ts). Same role rules as sync: payroll and sale checks stay hidden.
 */
async function olderHistory(env: any, body: any, who: any) {
  const t = String(body?.t || '');
  if (!WINDOWED.has(t)) return json({ error: 'Not a table with older history' }, 400);
  const from = validWindow(body?.from) || '0000-00-00', to = validWindow(body?.to);
  if (!to) return json({ error: 'to must be a date' }, 400);
  const v = await viewOf(env)(who, body?.deviceId);
  if (v.hidden.has(t)) return json({ records: [], more: false, after: 0 }); // 2026-11 audit: per-role tables
  const after = Number(body?.after) || 0, PAGE_H = 5000;
  const has = typeof body?.has === 'string' && body.has.length <= 80 ? body.has : ''; // only records that mention this id (a recalled batch, one medicine)
  const { results } = await env.DB.prepare(`SELECT rec, seq FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0 AND seq > ?3
    AND COALESCE(json_extract(rec, '$.date'), json_extract(rec, '$.at'), '') >= ?4 AND COALESCE(json_extract(rec, '$.date'), json_extract(rec, '$.at'), '') < ?5
    AND (?6 = '' OR instr(rec, ?6) > 0) ORDER BY seq LIMIT ${PAGE_H + 1}`)
    .bind(who.tenant, t, after, from, to, has).all();
  const more = (results || []).length > PAGE_H;
  const rows = more ? results.slice(0, PAGE_H) : results || [];
  const mine = rows.filter((r: any) => !dmHidden(t, r.rec, who.viaKey ? '' : who.uid)); // 2026-11-17 audit: direct chats
  return json(`{"records":[${mine.map((r: any) => stripUserSecrets(t, r.rec, v.key, String(who.uid || ''))).join(',')}],"more":${more},"after":${rows.length ? rows[rows.length - 1].seq : after}}`);
}
// what worker/payments.ts needs from here: the networks, each pharmacy's keys, and signing for MTN's callback address
const payDeps = (env: any) => ({
  PROVIDERS,
  penvFor: async (tenant: any) => { const t = await tenantById(env, tenant); return t ? providerEnv(env, t) : null; },
  sign: async (s: string | undefined) => b64url(await crypto.subtle.sign('HMAC', await hmacKey(env, 'paycb'), te.encode(s))).slice(0, 32),
  verify: async (s: string | undefined, sig: any) => safeEqual(b64url(await crypto.subtle.sign('HMAC', await hmacKey(env, 'paycb'), te.encode(s))).slice(0, 32), sig),
});

/** What worker/billing.ts needs: as payDeps, and sending a renewed plan to the pharmacy's devices */
const billingDeps = (env: any, can: any = async () => false) => ({
  ...payDeps(env), json, can, takeHourly, notifyOwner,
  publishPlan: async (e: any, tenant: string, details: string, id: string) => {
    const t = await tenantById(e, tenant);
    if (!t) return tenant;
    await writeLicense(e, t);
    await serverWriteMany(e, tenant, [{ t: 'audit', id: 'renewal-' + id, rec: { date: new Date().toISOString(), user: 'RxPOS cloud', action: 'Plan renewed', details, branchId: 'main' } }]);
    return t.name;
  },
});

/** The evening summary's SMS (worker/summary.ts): through each pharmacy's own Africa's Talking keys, counted in its hourly cap */
const summarySmsSender = (env: any) => async (t: any, phones: any, message: any) => {
  const penv = providerEnv(env, t);
  if (!penv.AT_USERNAME || !penv.AT_API_KEY) return { sent: 0, error: 'SMS is not set up for this pharmacy yet' };
  const units = phones.length * Math.max(1, Math.ceil(message.length / 153));
  if (!(await takeHourly(env, '__sms__:' + t.id, SMS_PER_TENANT, units))) return { sent: 0, error: 'Too many messages this hour' };
  const r = await (await sendSms(penv, { to: phones, message })).json().catch(() => ({}));
  return { sent: r.sent || 0, error: r.error || '' };
};

/** Renewal reminders go out with the RxPOS owner's own SMS keys (the main secrets), never a pharmacy's */
const ownerSmsSender = (env: any) => async (phone: any, message: any) => {
  if (!env.AT_USERNAME || !env.AT_API_KEY) return { sent: 0, error: 'SMS is not set up' };
  const to = String(phone).replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^0/, '256');
  const r = await (await sendSms(env, { to, message })).json().catch(() => ({}));
  return { sent: r.sent || 0, error: r.error || '' };
};
export const publicUser = ({ hash, salt, algo, iter, ...u }: any) => u;

export async function passwordFields(env: any, pw: any) {
  if (String(pw).length < 10) throw httpError(400, 'Use a password of at least 10 characters.');
  return hashNew(env, String(pw));
}

export async function checkSlug(env: any, slug: string, exceptId = '') {
  if (!SLUG_RE.test(slug) || RESERVED.has(slug)) throw httpError(400, 'Web address: 2-40 lowercase letters, numbers or dashes, e.g. "citycare-ntinda".');
  const clash = await env.DB.prepare('SELECT id FROM tenants WHERE (slug = ?1 OR id = ?1) AND id != ?2').bind(slug, exceptId).first();
  if (clash) throw httpError(409, 'That web address is already used by another pharmacy.');
  return slug;
}

/** Write many records as the server in one batch (owner edits and imports reach devices at their next sync). */
export async function serverWriteMany(env: any, tenant: any, items: any) {
  const db = env.DB;
  const stmt = db.prepare(`INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'server', (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
    ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = excluded.deleted, at = excluded.at, origin = 'server', seq = excluded.seq`);
  const now = new Date().toISOString();
  const stmts = items.map(({ t, id, rec, deleted }: any) => {
    const at = now;
    return stmt.bind(tenant, t + '|' + id, t, String(id), deleted ? null : JSON.stringify({ ...rec, id: String(id), updatedAt: at }), deleted ? 1 : 0, at);
  });
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
  return stmts.length;
}

export async function tenantUsers(env: any, tenant: any) {
  const { results } = await env.DB.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'users' AND deleted = 0").bind(tenant).all();
  return results.map((r: any) => JSON.parse(r.rec)).filter(Boolean);
}
/** One email to the RxPOS owner; never throws (worker/email.ts) */
const notifyOwner = async (env: any, subject: string, text: string) => sendAlert(env, await alertRecipient(env), subject, text);

/**
 * The evening summary emails/SMS (worker/summary.ts) and the scheduled Excel reports due today (worker/reports.ts),
 * one pharmacy and one report at a time, recorded in nightly_runs (worker/nightly.ts), so a later run sends only what
 * is still missing. Never throws.
 */
async function eveningEmails(env: any, event: any) {
  const e = withDatabase(env);
  const now = new Date(event.scheduledTime || Date.now());
  try {
    await ensureSchema(e.DB);
    const { day } = eatDay(now);
    const r = await dailySummaries(e, { now, sms: summarySmsSender(env), ledger: nightlyLedger(e.DB, 'summary', day) });
    if (r.length) console.log('daily summaries', r.map((x) => `${x.tenant}:${x.sent}${x.error ? ' ' + x.error : ''}`).join(', '));
  } catch (err: any) { console.log('daily summaries failed', err.message); }
  try {
    const { day } = eatDay(now);
    const r = await scheduledReports(e, { now, ledger: nightlyLedger(e.DB, 'report', day) });
    if (r.length) console.log('scheduled reports', r.map((x) => `${x.tenant}/${x.schedule}:${x.sent}${x.error ? ' ' + x.error : ''}`).join(', '));
  } catch (err: any) { console.log('scheduled reports failed', err.message); }
}

export default {
  // Every 5 minutes: uptime watch (worker/uptime.ts). Mondays 06:00 UTC: use the Brevo key once so Brevo never
  // disables it for 90 days of inactivity (password emails are rare).
  async scheduled(event: any, env: any, ctx: any) {
    // 18:00 UTC = 21:00 in Uganda: each pharmacy's daily summary email (worker/summary.ts)
    if (event.cron === '0 18 * * *') {
      ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); await pruneSignInTables(e.DB); await pruneUploads(e.DB); await pruneAi(e.DB); })().then(() => console.log('sign-in tables and unfinished uploads pruned')).catch((e) => console.log('prune failed', e.message)));
      ctx.waitUntil(pruneSnapshots(withDatabase(env), epochOf).then((n) => console.log('ready-made downloads pruned', n)).catch((e) => console.log('snapshot prune failed', e.message)));
      ctx.waitUntil(pruneWindows(withDatabase(env), epochOf).then((n) => console.log('kept brought-forward figures pruned', n)).catch((e) => console.log('window prune failed', e.message)));
      ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); await pruneUsage(e.DB); return pruneBackups(e); })().then((n) => console.log('old copies pruned', n)).catch((e) => console.log('copy prune failed', e.message)));
      ctx.waitUntil(eveningEmails(env, event));
      // renewal reminders for pharmacies whose plan is due or overdue, by email and SMS, and the owner's list (worker/plans.ts)
      ctx.waitUntil(planReminders(withDatabase(env), { sms: ownerSmsSender(env) }).then((r) => console.log('renewal reminders', r.map((x: any) => `${x.tenant}:${x.emailed ? 'e' : ''}${x.texted ? 's' : ''}${x.error ? ' ' + x.error : ''}`).join(', '))).catch((e) => console.log('renewal reminders failed', e.message)));
      return;
    }
    if (event.cron !== '0 6 * * 1') {
      // 04:00 UTC = 7 am in Uganda: the morning list of what to order, for pharmacies that switched it on (one 5-minute run)
      const at = new Date(event.scheduledTime || Date.now());
      // 18:10–19:55 UTC: the evening emails a pharmacy has not had yet (a run cut short, a refused email; worker/nightly.ts)
      if (inCatchUp(at)) ctx.waitUntil(eveningEmails(env, event));
      // 22:40–22:59 UTC: start tonight's backup on time instead of waiting for GitHub's queued schedule (worker/backupstart.ts)
      if (inBackupWindow(at)) ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); return startBackup(env, e.DB, { now: at }); })().then((r) => console.log('backup start', JSON.stringify(r))).catch((e) => console.log('backup start failed', e.message)));
      if (at.getUTCHours() === 4 && at.getUTCMinutes() < 5) ctx.waitUntil(morningLowStock(withDatabase(env)).then((r) => console.log('morning lists', r.map((x) => `${x.tenant}:${x.sent ?? ''}${x.error ? ' ' + x.error : ''}`).join(', '))).catch((e) => console.log('morning lists failed', e.message)));
      // 1.57: the 1st of the month, 7 to 9 am in Uganda: last month in one email (worker/monthly.ts)
      if (monthlyDue(at)) ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); return monthlyReports(e, { now: at, epochOf, ledger: nightlyLedger(e.DB, 'month', lastMonth(at).ym) }); })().then((r) => { if (r.length) console.log('monthly reports', r.map((x) => `${x.tenant}:${x.sent ?? ''}${x.error ? ' ' + x.error : ''}`).join(', ')); }).catch((e) => console.log('monthly reports failed', e.message)));
      // 1.56: a chosen medicine ran low: a text now, not in the evening (worker/lowstock.ts); every 10 minutes
      if (at.getUTCMinutes() % 10 < 5) ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); return lowStockTexts(e, { now: at, sms: summarySmsSender(env) }); })().then((r) => { if (r.length) console.log('low stock texts', r.map((x) => `${x.tenant}:${x.sent}${x.error ? ' ' + x.error : ''}`).join(', ')); }).catch((e) => console.log('low stock texts failed', e.message)));
      ctx.waitUntil(uptimeCheck(withDatabase(env), { sync }).then((r) => console.log('uptime', JSON.stringify(r))).catch((e) => console.log('uptime check failed', e.message)));
      ctx.waitUntil(watchdog(withDatabase(env)).then((r) => console.log('watchdog', JSON.stringify(r))).catch((e) => console.log('watchdog failed', e.message)));
      // Mobile Money requests still pending: ask the networks (worker/payments.ts), so no payment waits on a till
      ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); return { ...(await reconcilePayments(e.DB, payDeps(e))), invoices: await reconcileInvoices(e, billingDeps(e)) }; })().then((r) => console.log('payments reconciled', JSON.stringify(r))).catch((e) => console.log('payment reconciliation failed', e.message)));
      return;
    }
    if (env.BREVO_API_KEY) ctx.waitUntil(fetch('https://api.brevo.com/v3/account', { headers: { 'api-key': env.BREVO_API_KEY, Accept: 'application/json' } }).then((r) => console.log('brevo keep-alive', r.status)).catch((e) => console.log('brevo keep-alive failed', e.message)));
  },
  async fetch(req: any, rawEnv: any, ctx: any) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (!path.startsWith('/api/')) return rawEnv.ASSETS.fetch(req);
    let env: { DB: any; TOKEN_SECRET?: any; SYNC_KEY?: any; DB_BACKEND: any; HUB?: any; BREVO_API_KEY?: any; BREVO_SENDER_EMAIL?: any; PAY_CALLBACK_BASE?: any; D1?: any; TURSO_TEST_DB?: any; TURSO_URL?: string | undefined; TURSO_AUTH_TOKEN?: any; };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    // the owner's law for AI agents and scripts, published where an agent looks (worker/ownerlaw.ts)
    if ((path === '/ai-policy.txt' || path === '/.well-known/ai-policy.txt') && req.method === 'GET') return new Response(OWNER_LAW, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
    // Public: the current app build, for devices updating themselves (src/update.ts); needs no database
    if (path === '/api/version') {
      const r = await rawEnv.ASSETS.fetch(new URL('/version.json', url));
      if (!r.ok) return json({ error: 'No version information' }, 404);
      // 1.42: an Android app reads this. A build that needs a newer Android app (androidShell, scripts/release-files.mjs)
      // is reported as that shell, so an older APK says "needs the new installer" instead of taking a bundle it can't run
      const text = await r.text();
      try { const m = JSON.parse(text); if (m && (m.androidShell || 1) > (m.shell || 1)) return json({ ...m, shell: m.androidShell }); } catch { /* not JSON: as it is */ }
      return json(text);
    }
    // Public: the Windows installer and the Android app of the newest release (worker/appfiles.ts)
    // whose request this is, for each pharmacy's share of the daily allowance (worker/ownerlog.ts); '' = nobody signed in
    let counting: any = null, usedBy = '';
    if (path.startsWith('/api/app/') && (req.method === 'GET' || req.method === 'HEAD')) return await appFile(rawEnv, path.slice(9), req, cors);
    try {
      env = withDatabase(rawEnv);
      await ensureSchema(env.DB);
      await ensureMainTenant(env);
      counting = env;
      if (path === '/api/health') {
        // signing: whether sign-in passes can be issued (TOKEN_SECRET / SYNC_KEY long enough); the deploy check needs it
        let signing = true;
        try { tokenSecret(env); } catch { signing = false; }
        // 2026-11 audit: which secret signs the passes. "sync-key" means TOKEN_SECRET is not set and the main pharmacy's
        // sync key signs them: whoever holds that key could make a pass for anyone. It tells only which, never the value.
        const tokenSecretSource = !signing ? 'none' : (env.TOKEN_SECRET || '').length >= 32 ? 'dedicated' : 'sync-key';
        return json({ ok: signing, app: 'rxpos-cloud', configured: (env.SYNC_KEY || '').length >= 12, signing, tokenSecret: tokenSecretSource, multiPharmacy: true, severalRoles: true, version: 5, calls: callSetup(env), database: env.DB_BACKEND === 'turso' ? 'turso' : 'd1' });
      }
      // Public: latest WHO Disease Outbreak News (cached 3 h); outbreaks in or near Uganda are flagged
      if (path === '/api/health-alerts') return await healthAlerts();
      if (path === '/api/geo') {
        const cf = req.cf || {};
        return cf.latitude ? json({ lat: Number(cf.latitude), lon: Number(cf.longitude), city: cf.city || '', region: cf.region || '', country: cf.country || '' }) : json({ error: 'Location unknown' }, 404);
      }
      // Public: the name behind a pharmacy's web address, for its sign-in page
      const pm = path.match(/^\/api\/pharmacy\/([a-z0-9-]{1,40})$/);
      if (pm) {
        const t = await tenantByCode(env, pm[1]);
        if (!t) return json({ error: 'No pharmacy at this address. Check the link with your RxPOS provider.' }, 404);
        // UI batch 3, E6: the owner's logo, else the one the pharmacy uploaded (a file path in its own cloud)
        let logo = brandingOf(t).logo || null;
        if (!logo) { try { const st = await existingRec(env.DB, t.id, 'settings', 'settings'); if (typeof st?.logo === 'string' && st.logo.startsWith('/api/files/' + t.id + '/')) logo = st.logo; } catch { /* no settings yet */ } }
        return json({ id: t.id, slug: t.slug || t.id, name: t.name, status: t.status, logo, app: webAppOf(t) });
      }
      const fm = path.match(/^\/api\/files\/([a-z0-9-]{1,40})\/([A-Za-z0-9_-]{8,40})\/([A-Za-z0-9_-]{24})$/);
      if (fm && req.method === 'GET') { usedBy = fm[1]; return await downloadFile(env, fm[1], fm[2], fm[3]); }
      // Daily stock sheet for a Google Sheet (=IMPORTDATA): the link carries the pharmacy's own key (Settings → Data &
      // backup → Daily stock sheet), which an administrator can replace at any time; daily totals only (worker/dailystock.ts)
      const dm = path.match(/^\/api\/daily-stock\/([a-z0-9-]{1,40})\/([A-Za-z0-9_-]{24,64})\.csv$/);
      if (dm && req.method === 'GET') {
        const t = await tenantById(env, dm[1]);
        const key = t ? JSON.parse(t.secrets || '{}').dailyStockKey : '';
        if (!key || !safeEqual(dm[2], key)) return json({ error: 'Not found' }, 404);
        const days = Math.min(400, Math.max(7, Number(url.searchParams.get('days')) || 62));
        const { csv, kept } = await dailyStockCsv(env, t.id, days, { epoch: await epochOf(env.DB, t.id) });
        return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'max-age=300', 'X-Content-Type-Options': 'nosniff', 'X-RxPOS-Kept': kept ? 'yes' : 'no' } });
      }
      const cm = path.match(/^\/api\/calendar\/([a-z0-9-]{1,40})\/([A-Za-z0-9_-]{24})\.ics$/);
      if (cm) {
        const ct = await tenantById(env, cm[1]);
        const key = ct ? JSON.parse(ct.secrets || '{}').calendarKey : '';
        // a replaced link (calendarKey) is the only one; until then the original signed link still works
        if (!ct || !safeEqual(cm[2], key || (await calendarSig(env, cm[1])))) return json({ error: 'Not found' }, 404);
        return await calendarFeed(env, cm[1]);
      }
      if (path === '/api/live') {
        if (!env.HUB) return json({ error: 'Live connection not available' }, 503);
        // Prefer a short-lived ticket (1.2); fall back to the bearer token for devices on an older build.
        const ticket = url.searchParams.get('ticket');
        let who: any = null;
        if (ticket) {
          const p = await readTicket(env, ticket).catch(() => null);
          // 2026-11-17 audit: the person must still exist, be enabled and not signed out since (authenticate's checks)
          const u = p && await env.DB.prepare('SELECT rec FROM records WHERE tenant = ?1 AND k = ?2 AND deleted = 0').bind(p.tn, 'users|' + p.sub).first();
          const rec = u ? JSON.parse(u.rec || '{}') : null;
          if (p && rec && !rec.disabled && (await tenantById(env, p.tn))?.status === 'active' && sessionOk(rec, { iat: p.iat || 0, sid: p.sid || '', from: p.from }, p.s)) who = { tenant: p.tn, uid: p.sub, name: p.name };
        }
        else { const fake = new Request(req.url, { headers: { Authorization: 'Bearer ' + (url.searchParams.get('token') || '') } }); who = await authenticate(fake, env); }
        if (!who?.uid) return json({ error: 'Not signed in' }, 401);
        usedBy = who.tenant;
        const u = new URL('https://hub/live');
        u.search = new URLSearchParams({ uid: who.uid, name: who.name || '', device: url.searchParams.get('device') || '' }).toString();
        return env.HUB.get(env.HUB.idFromName(who.tenant)).fetch(new Request(u, req));
      }
      // the networks' callbacks (MTN sends PUT or POST, Airtel POST): they only make the cloud ask the network itself
      const pcb = path.match(/^\/api\/pay\/callback\/(mtn|airtel)$/);
      if (pcb && (req.method === 'POST' || req.method === 'PUT')) {
        const r = await handleCallback(env.DB, pcb[1], url, await req.json().catch(() => null), payDeps(env));
        return json(r.body, r.status);
      }
      const bcb = path.match(/^\/api\/billing\/callback\/(mtn|airtel)$/);
      if (bcb && (req.method === 'POST' || req.method === 'PUT')) return await billingCallback(env, bcb[1], url, await req.json().catch(() => null), billingDeps(env));
      // 1.47: plain or gzip-compressed (worker/body.ts). The apps ask for a live ticket with no body at all: refused here,
      // they fell back to the sign-in pass in the live address, which the ticket is there to avoid (25 Dec 2026)
      const body = req.method === 'POST' ? (await readJsonBody(req)) ?? (path === '/api/live-ticket' ? {} : null) : null;
      if (req.method === 'POST' && !body) return json({ error: 'Bad request' }, 400);
      if (path === '/api/login' && req.method === 'POST') return await login(env, body, clientIp(req));
      if (path === '/api/token/refresh' && req.method === 'POST') return await renewSignIn(env, req, body);
      if (path === '/api/password/forgot' && req.method === 'POST') return await forgotPassword(env, body, clientIp(req));
      if (path === '/api/password/reset' && req.method === 'POST') return await resetPassword(env, body);
      if (path === '/api/contact' && req.method === 'POST') return await contactRequest(env, body, clientIp(req));
      if (path.startsWith('/api/trial/') && req.method === 'POST') return await trialRoutes(env, path, body, clientIp(req), { json, sha256, takeHourly, sendEmail, freeSlug, createPharmacy, notifyOwner });
      // public: the RxPOS provider's support phone, email and hours for the app's Get help sheet (no pharmacy data)
      if (path === '/api/support' && req.method === 'GET') return json({ support: await readSupport(env.DB) });
      if (path === '/api/google-client') { const c = await getConfig(env.DB); return json({ clientId: c.google_client_id || null }); }
      if (path === '/api/password/google' && req.method === 'POST') return await resetWithGoogle(env, body);
      if (path.startsWith('/api/owner/')) return await owner(env, req, url, body);
      if (path.startsWith('/api/owner-auth/')) return await ownerAuthRoutes(env, req, url, body || {}, { json, safeEqual });

      const who: any = await authenticate(req, env);
      if (!who) return json({ error: 'Not signed in (wrong sync key or expired sign-in)' }, 401);
      usedBy = who.tenant;
      const penv = providerEnv(env, who.tenantRow);

      if (path === '/api/sync' && req.method === 'POST') return await sync(env, body, who, ctx);
      // faster sync, stage 3: ready-made compressed chunks of a full download (worker/snapshot.ts)
      if (path === '/api/snapshot' && req.method === 'POST') return await snapshotList(env, body, who, { json, epochOf });
      if (path === '/api/snapshot/chunk' && req.method === 'POST') return await snapshotChunk(env, body, who, { json, epochOf, historySql: HISTORY_SQL, viewOf: viewOf(env), itemJson, windowOf, keepsRow });
      // stage 4: brought-forward figures for a device keeping recent history, and older history for a page (worker/window.ts)
      if (path === '/api/balances' && req.method === 'POST') {
        const W = windowOf(body);
        if (!W) return json({ error: 'window must be a date' }, 400);
        const bf: any = await balancesAt(env, who.tenant, W, { epochOf });
        // 2026-11 audit: a role that doesn't receive the books doesn't get their brought-forward totals either
        // (an older app names no device: it gets them as before, so a shared till's figures stay whole)
        // 2026-11-17 audit: with no device named, the caller's own role view (it used to be the full view)
        const mine = await viewFor(env, who);
        const v = body.deviceId ? await deviceView(env, who, body.deviceId, mine) : mine;
        if (v.hidden.has('bankTx')) { bf.account = {}; bf.loan = {}; }
        if (v.hidden.has('purchases')) bf.supplier = {};
        return json(bf);
      }
      // 2026-12 audit: the short-expiry offer's price for a till that isn't told costs: the pharmacy's own rule, never below cost
      if (path === '/api/offer-price' && req.method === 'POST') {
        const rule = clearanceRule(await existingRec(env.DB, who.tenant, 'settings', 'settings').catch(() => null));
        const price = Number(body?.price), id = String(body?.id || '');
        if (!rule || !(price > 0) || !id) return json({ error: 'No short-expiry offer is on' }, 400);
        const p = await existingRec(env.DB, who.tenant, 'products', id).catch(() => null);
        return json({ price: clearancePrice(price, Number(p?.cost) || catalogCost(id), rule.pct) });
      }
      if (path === '/api/history' && req.method === 'POST') return await olderHistory(env, body, who);
      // A short-lived ticket to open the live WebSocket without putting the sign-in token in the URL (1.2)
      if (path === '/api/live-ticket' && req.method === 'POST') {
        if (!who.uid) return json({ error: 'Not available for this connection' }, 400);
        return json({ ticket: await signTicket(env, { sub: who.uid, tn: who.tenant, name: who.name || '', s: who.sig, ...(who.sid ? { sid: who.sid, from: who.from } : {}), iat: Date.now(), exp: Date.now() + LIVE_TICKET_MS }) });
      }
      // 2026-11 audit: sign-ins that can be ended. /api/logout ends this pass (the web version signing out);
      // /api/sessions/others ends every other pass of this person ("Sign out everywhere else");
      // /api/sessions/end {uid} ends all of a staff member's passes (Users: users.manage; an administrator's: an administrator)
      if ((path === '/api/logout' || path === '/api/sessions/others' || path === '/api/sessions/end') && req.method === 'POST') {
        if (!who.uid) return json({ error: 'Not available for this connection' }, 400);
        const target = path === '/api/sessions/end' ? String(body.uid || '') : who.uid;
        const u = target && (await existingRec(env.DB, who.tenant, 'users', target));
        if (!u) return json({ error: 'No such staff member' }, 404);
        if (path === '/api/sessions/end' && target !== who.uid) {
          if (!(await roleCan(env, who.tenant, who.role, 'users.manage'))) return json({ error: 'Only staff who manage users can sign someone out' }, 403);
          if (u.role === 'admin' && who.role !== 'admin') return json({ error: 'Only an administrator can sign out an administrator' }, 403);
        }
        let next;
        if (path === '/api/logout') {
          const live = (Array.isArray(u.revoked) ? u.revoked : []).filter((x: any) => x && x.exp > Date.now()).slice(-199);
          next = { ...u, revoked: [...live, { s: who.sig, ...(who.sid ? { sid: who.sid } : {}), exp: Date.now() + (who.sid ? ACCESS_MINUTES * 60000 : TOKEN_DAYS * 864e5) }] };
          if (who.sid) await env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE sid = ?1').bind(who.sid).run();
        } else {
          next = { ...u, ...endSessions(path === '/api/sessions/others' ? keepOf(who) : '') };
          await endSignIns(env, who.tenant, target, path === '/api/sessions/others' ? who.sid : '');
        }
        const what = path === '/api/logout' ? 'Signed out (this sign-in ended)' : path === '/api/sessions/others' ? 'Signed out everywhere else' : `Signed out on every device by ${who.name || 'an administrator'}`;
        await serverWriteMany(env, who.tenant, [{ t: 'users', id: target, rec: next },
          { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: who.name || '', action: what, details: u.name || '', branchId: 'main' } }]);
        if (path !== '/api/logout') await closeLive(env, who.tenant, [target]);
        return json({ ok: true });
      }
      // step 7: this device's till number in this pharmacy (the same device always gets the same one)
      if (path === '/api/till' && req.method === 'POST') {
        const device = String(body.deviceId || '').slice(0, 80);
        if (!device) return json({ error: 'Missing deviceId' }, 400);
        await env.DB.prepare('INSERT INTO tills (tenant, device, n, at) SELECT ?1, ?2, COALESCE(MAX(n), 0) + 1, ?3 FROM tills WHERE tenant = ?1 ON CONFLICT(tenant, device) DO NOTHING')
          .bind(who.tenant, device, new Date().toISOString()).run();
        return json({ till: await env.DB.prepare('SELECT n FROM tills WHERE tenant = ?1 AND device = ?2').bind(who.tenant, device).first('n') });
      }
      if (path === '/api/config') return json({ gemini: geminiOn(env) && JSON.parse(who.tenantRow.features || '{}').ai !== false, tenant: who.tenant, slug: who.tenantRow.slug || who.tenant, pharmacy: who.tenantRow.name, mtn: mtn.enabled(penv), airtel: airtel.enabled(penv), sms: !!(penv.AT_USERNAME && penv.AT_API_KEY), email: !!(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL), mtnEnv: penv.MTN_ENV || 'sandbox', airtelEnv: penv.AIRTEL_ENV || 'uat', role: who.role });
      // Crash reports from this pharmacy's devices (src/crash.ts): the same error is one row with a count
      if (path === '/api/errors' && req.method === 'POST') {
        const list = Array.isArray(body?.errors) ? body.errors.slice(0, 20) : [];
        const up = env.DB.prepare(`INSERT INTO client_errors (tenant, k, message, stack, page, build, platform, kind, first_at, last_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
          ON CONFLICT(tenant, k) DO UPDATE SET count = count + 1, last_at = excluded.last_at, build = excluded.build, page = excluded.page, platform = excluded.platform`);
        // 2026-11-17 audit P2-10: "devices" is the number of different devices (sign-in passes, hashed) that sent it
        const dev = (await sha256('crash-device:' + (who.sig || who.uid || 'key'))).slice(0, 16);
        const seen = env.DB.prepare('INSERT OR IGNORE INTO client_error_devices (tenant, k, dev) VALUES (?1, ?2, ?3)');
        const count = env.DB.prepare('UPDATE client_errors SET devices = (SELECT COUNT(*) FROM client_error_devices WHERE tenant = ?1 AND k = ?2) WHERE tenant = ?1 AND k = ?2');
        const s = (v: any, n: number | undefined) => String(v ?? '').slice(0, n);
        const stmts = list.filter((e: any) => e && e.key && e.message).flatMap((e: any) => [up.bind(who.tenant, s(e.key, 40), scrubText(e.message, 300), scrubText(e.stack, 3000), scrubPage(e.page), Number(e.build) || 0, s(e.platform, 40), s(e.kind, 20), new Date().toISOString()),
          seen.bind(who.tenant, s(e.key, 40), dev), count.bind(who.tenant, s(e.key, 40))]);
        if (stmts.length) await env.DB.batch(stmts);
        // keep the 300 most recent kinds of error per pharmacy
        await env.DB.prepare('DELETE FROM client_errors WHERE tenant = ?1 AND k NOT IN (SELECT k FROM client_errors WHERE tenant = ?1 ORDER BY last_at DESC LIMIT 300)').bind(who.tenant).run();
        await env.DB.prepare('DELETE FROM client_error_devices WHERE tenant = ?1 AND k NOT IN (SELECT k FROM client_errors WHERE tenant = ?1)').bind(who.tenant).run();
        return json({ ok: true, saved: stmts.length / 3 });
      }
      if (path === '/api/2fa' || path.startsWith('/api/2fa/')) return await twoStepRoutes(env, req, path, body, who, { json, roleCan, existingRec, serverWriteMany,
        audit: (action: any, details: any) => ({ t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: who.name || '', action, details, branchId: 'main' } }) });
      // Today's owner summary for this pharmacy: preview (GET) or email it now to the addresses in Settings (POST)
      if (path === '/api/summary') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'reports'))) return json({ error: 'Only staff who can see reports' }, 403);
        if (body?.month || url.searchParams.get('month')) {
          const [m] = await monthlyReports(env, { tenantId: who.tenant, dry: req.method !== 'POST', epochOf });
          return json(m ? { month: m.day, text: m.text, to: m.to, sent: m.sent, error: m.error } : { error: 'No pharmacy' }, m ? 200 : 404);
        }
        const [r] = await dailySummaries(env, { tenantId: who.tenant, dry: req.method !== 'POST', sms: summarySmsSender(env) });
        return json(r ? { day: r.day, text: r.text, to: r.to, sent: r.sent, error: r.error, phones: r.phones, smsSent: r.smsSent, smsError: r.smsError, smsText: r.smsText } : { error: 'No pharmacy' }, r ? 200 : 404);
      }
      // A report schedule: preview what it would send (GET ?id=) or email it now (POST {id}), for its period up to today
      if (path === '/api/reports/send') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'settings.manage'))) return json({ error: 'Only staff who manage settings' }, 403);
        const id = String(req.method === 'POST' ? body?.id || '' : url.searchParams.get('id') || '');
        const [r] = await scheduledReports(env, { tenantId: who.tenant, scheduleId: id, dry: req.method !== 'POST' });
        return r ? json({ period: r.period, to: r.to, sent: r.sent, error: r.error, file: r.file, sheets: r.sheets }) : json({ error: 'No such report schedule' }, 404);
      }
      if (path === '/api/rtc' || path === '/api/rtc/config' || path === '/api/rtc/push') return await rtc(env, req, url, body, who, ctx);
      if (path === '/api/files' && req.method === 'POST') return await uploadChunk(env, body, who);
      if (path.startsWith('/api/ai/') && req.method === 'POST') return await ai(env, path, body, who);
      if (path === '/api/daily-stock-link') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'settings.manage'))) return json({ error: 'Only an administrator can see or change this link.' }, 403);
        const t = await tenantById(env, who.tenant);
        const secrets = JSON.parse(t?.secrets || '{}');
        if (req.method === 'POST') { // a new link: the old one stops working at once
          secrets.dailyStockKey = b64url(crypto.getRandomValues(new Uint8Array(24)));
          await env.DB.prepare('UPDATE tenants SET secrets = ?2 WHERE id = ?1').bind(who.tenant, JSON.stringify(secrets)).run();
        }
        return json({ url: secrets.dailyStockKey ? `https://api.rxposug.com/api/daily-stock/${who.tenant}/${secrets.dailyStockKey}.csv` : null });
      }
      // 2026-11 audit: the feed lists patients' refills and medicines, so only staff who work with them get its link
      // (any signed-in person could), and an administrator can replace it: the old link stops working at once
      // (before, it was fixed for the life of the signing secret)
      if (path === '/api/calendar-link') {
        const allowed = await anyPerm(env, who, ['prescriptions', 'reminders', 'settings.manage']);
        if (!allowed) return json({ error: 'Only staff who handle prescriptions or reminders can see the calendar link.' }, 403);
        const t = await tenantById(env, who.tenant);
        const secrets = JSON.parse(t?.secrets || '{}');
        if (req.method === 'POST') {
          if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'settings.manage'))) return json({ error: 'Only an administrator can change the calendar link.' }, 403);
          // { private: true|false } chooses initials-only refills; anything else makes a new link
          if (typeof body.private === 'boolean') secrets.calendarPrivate = body.private;
          else secrets.calendarKey = b64url(crypto.getRandomValues(new Uint8Array(18))); // 24 characters, as the old links
          await env.DB.prepare('UPDATE tenants SET secrets = ?2 WHERE id = ?1').bind(who.tenant, JSON.stringify(secrets)).run();
        }
        return json({ url: `${url.origin}/api/calendar/${who.tenant}/${secrets.calendarKey || (await calendarSig(env, who.tenant))}.ics`, replaceable: true, private: secrets.calendarPrivate !== false });
      }
      if (path === '/api/pay/request' && req.method === 'POST') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'pos.sell'))) return json({ error: 'You are not allowed to take payments.' }, 403); // 1.9
        const p = PROVIDERS[body.provider];
        if (!p?.enabled(penv)) return json({ error: `${body.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo'} is not set up for this pharmacy yet.` }, 400);
        const amount = Number(body.amount);
        if (!(amount > 0) || !body.phone) return json({ error: 'Phone and amount are required' }, 400);
        if (amount > MAX_PAY_UGX) return json({ error: 'That amount is above the single-payment limit.' }, 400); // 1.9 cap
        // 1.9 per-pharmacy hourly cap, taken in one statement (2026-11-17 audit)
        if (!(await takeHourly(env, '__pay__:' + who.tenant, PAY_PER_TENANT))) return json({ error: 'Too many payment requests right now. Please try again shortly.' }, 429);
        // 2026-11-26: the request is kept in the cloud BEFORE the network is asked, with the till's basket, so the
        // payment is found again if the till closes after the customer approves (worker/payments.ts)
        const phone = String(body.phone).replace(/\D/g, ''), reference = String(body.reference || 'RxPOS');
        const ref = p.newRef(reference);
        await recordRequest(env.DB, { tenant: who.tenant, provider: body.provider, ref, phone, amount, currency: p.currency(penv), reference, basket: body.basket, device: body.deviceId, cashier: who.name || body.cashier });
        const callback = body.provider === 'mtn' && env.PAY_CALLBACK_BASE ? await callbackUrl(env.PAY_CALLBACK_BASE, who.tenant, ref, payDeps(env).sign) : '';
        try {
          await p.request(penv, { ref, phone, amount, reference, note: String(body.note || 'RxPOS payment'), callback });
        } catch (e: any) {
          // refused before the phone was asked: nothing can arrive, the request is closed as failed
          const row = await getRow(env.DB, who.tenant, body.provider, ref);
          if (row) await applyStatus(env.DB, row, { status: 'FAILED', reason: String(e.message || 'Refused').slice(0, 200) });
          throw httpError(502, e.message || 'The network refused the request.');
        }
        return json({ ref, provider: body.provider });
      }
      if (path === '/api/pay/status') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'pos.sell'))) return json({ error: 'You are not allowed to take payments.' }, 403); // 1.9
        const p = PROVIDERS[url.searchParams.get('provider')!];
        const ref = url.searchParams.get('ref');
        if (!p || !ref) return json({ error: 'provider and ref required' }, 400);
        const row = await getRow(env.DB, who.tenant, url.searchParams.get('provider'), ref);
        if (!row) return json(await p.status(penv, ref)); // a request made before 2026-11-26 (not kept in the cloud)
        // settled already (by a callback or the reconciliation): no need to ask the network again
        const cur = row.status === 'PENDING' ? await applyStatus(env.DB, row, await p.status(penv, ref)) : row;
        return json({ status: cur.status === 'EXPIRED' ? 'FAILED' : cur.status, reason: cur.reason || '', txid: cur.txid || '', saleId: cur.sale_id || null, saleNumber: cur.sale_number || null });
      }
      // 23 Dec 2026: "Verify payment now" on a pending payment, at the till and in Sales History: the cloud asks the
      // network at once and keeps the answer (worker/payments.ts)
      if (path === '/api/payments/verify-status' && req.method === 'POST') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'pos.sell'))) return json({ error: 'You are not allowed to take payments.' }, 403);
        if (!Object.hasOwn(PROVIDERS, String(body.provider)) || !body.ref) return json({ error: 'provider and ref required' }, 400);
        const r = await verifyNow(env.DB, who.tenant, String(body.provider), String(body.ref), payDeps(env));
        return json(r.body, r.status);
      }
      if (path === '/api/payments/pending' && req.method === 'GET') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'pos.sell'))) return json({ error: 'You are not allowed to take payments.' }, 403);
        return json({ payments: await pendingPayments(env.DB, who.tenant) });
      }
      // the pharmacy's own plan: see it and renew it (worker/billing.ts)
      if (path === '/api/billing' || path.startsWith('/api/billing/')) return await billingRoutes(env, req, path, body || {}, who, billingDeps(env, async (perm: any) => who.viaKey || roleCan(env, who.tenant, who.role, perm)));
      // 2026-11-26: payments received and not yet recorded as a sale, for every till of this pharmacy
      if (path === '/api/pay/open' && req.method === 'GET') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'pos.sell'))) return json({ error: 'You are not allowed to take payments.' }, 403);
        return json(await openPayments(env.DB, who.tenant, payDeps(env)));
      }
      // link a payment to the sale that records it, or mark it handled with a note; one payment, one sale
      if (path === '/api/pay/link' && req.method === 'POST') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'pos.sell'))) return json({ error: 'You are not allowed to take payments.' }, 403);
        if (!PROVIDERS[body.provider] || !body.ref) return json({ error: 'provider and ref required' }, 400);
        const r = await settlePayment(env.DB, who.tenant, { provider: body.provider, ref: String(body.ref), saleId: body.saleId, saleNumber: body.saleNumber, note: body.note, by: who.name || 'sync key' });
        return json(r.body, r.status);
      }
      // URA EFRIS fiscal receipts and credit notes (worker/efris.ts)
      if (path.startsWith('/api/efris/') && (req.method === 'POST' || path === '/api/efris/status')) {
        return await efrisRoutes(env, path, body || {}, who, penv, { json, write: serverWriteMany, can: (perm: any) => (who.viaKey ? true : roleCan(env, who.tenant, who.role, perm)) });
      }
      if (path === '/api/sms' && req.method === 'POST') {
        if (!who.viaKey && !(await roleCan(env, who.tenant, who.role, 'reminders'))) return json({ error: 'You are not allowed to send messages.' }, 403); // 1.9
        // 1.9 per-pharmacy hourly cap. 2026-11-17 audit: it counts messages (recipients × 153-character parts), not
        // requests (one request could send to any number of phones), taken in one statement; at most 20 phones a request
        const to = (Array.isArray(body.to) ? body.to : [body.to]).filter((x: null) => x != null && String(x).trim());
        if (to.length > SMS_MAX_RECIPIENTS) return json({ error: `Send to at most ${SMS_MAX_RECIPIENTS} phones at a time.` }, 400);
        const units = to.length * Math.max(1, Math.ceil(Math.min(String(body.message || '').length, 918) / 153));
        if (!(await takeHourly(env, '__sms__:' + who.tenant, SMS_PER_TENANT, units))) return json({ error: 'Too many messages right now. Please try again shortly.' }, 429);
        return await sendSms(penv, body);
      }
      return json({ error: 'Not found' }, 404);
    } catch (e: any) {
      // 2026-11 audit: a message we wrote (httpError) is shown; anything else (a database or code error) is logged with
      // a reference and the device gets only the reference, not the internals
      if (e.status) return json({ error: e.message || 'Server error' }, e.status);
      const ref = crypto.randomUUID().slice(0, 8);
      console.error('server error', ref, path, e?.stack || e?.message || e);
      return json({ error: `Something went wrong on the cloud (reference ${ref}). Try again; if it keeps happening, tell your RxPOS provider the reference.` }, 500);
    } finally {
      if (counting) { const used = countUse(counting, usedBy, path); if (ctx?.waitUntil) ctx.waitUntil(used); }
    }
  },
};
