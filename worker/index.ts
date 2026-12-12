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
import CATALOG from '../src/data/catalog.json' with { type: 'json' };
import { withDatabase } from './database.ts';
import { isOwner, ownerAuthRoutes, ownerAccount, verifyGoogle, getConfig, ownerMainLogin, ownerMainFail } from './owner-auth.ts';
import { backup, restore, EPOCH_SQL, epochKey } from './backup.ts';
import { inBackupWindow, startBackup } from './backupstart.ts';
import { scrubText, scrubPage } from './crashscrub.ts';
import { uptimeCheck } from './uptime.ts';
import { watchdog } from './watchdog.ts';
import { dailySummaries, morningLowStock, eatDay } from './summary.ts';
import { planReminders, planOf, readSupport, saveSupport } from './plans.ts';
import { cleanPlan } from '../src/plan.ts';
import { scheduledReports } from './reports.ts';
import { NIGHTLY_DDL, nightlyLedger, inCatchUp } from './nightly.ts';
import { storedAt, closedDayVerdict } from './syncrules.ts';
import { dailyStockCsv } from './dailystock.ts';
import { clean as cleanInvoice, finish as finishInvoice } from './invoiceread.ts';
import { INVOICE_PROMPT } from './invoiceprompt.ts';
import { aiRoutes, idleRoutes, firstJson, runAi } from './ai-routes.ts';
import { CLAUDE_MODEL, claudeOn, claudeRead, textLayer, withTextLayer } from './claude-reader.ts';
import { twoStepDdl, twoStepOf, totpCheck, markUsed, twoStepRoutes, looksLikeRecovery, useRecoveryCode } from './twostep.ts';
import { tokenSecret, purposeLabel } from './secret.ts';
import { serviceAccount, pushRing, saveToken, dropToken } from './callpush.ts';
import { pharmacyChanged, validatePharmacyDefaults } from '../src/pharmacy-settings.ts';
import { DEFAULT_ROLES, upgradeRole } from '../src/access.ts';
import { decide, NEEDS_OLD, moneyView, readView, widestView, legacyView, priceChangeNeed, explainedBy } from './policy.ts';
import { saleFindings, fingerprint, stockFindings, stockLossFindings } from './anomalies.ts';
import { loyaltyOf } from '../src/loyalty.ts';
import { CORRECTION_TYPES } from '../src/stockcontrol.ts';
import { verify as verifyPassword, hashNew, upgrade as upgradeHash } from './passwords.ts';
import { waitFor, waitText, WINDOW_MS, STEPS } from './throttle.ts';
import { FIELD_TABLES, mergeFields, clampFields, sameRecord } from '../src/fieldmerge.ts';
import { LOCKED_TABLES, closedSet, recordDay } from '../src/dayclose.ts';
import { localDay, catalogCost } from './dailystock.ts';
import { snapshotList, snapshotChunk, pruneSnapshots } from './snapshot.ts';
import { dmHidden, prefsRefused } from './policy.ts';
import { balancesAt, validWindow, pruneWindows } from './window.ts';
import { keeps as keepsInWindow, WINDOWED } from '../src/historywindow.ts';
import { efrisRoutes, efrisReady, EFRIS_FIELDS } from './efris.ts';
import { OWNER_LAW, writesData, ownerApproved } from './ownerlaw.ts';
import { sendAlert, alertRecipient } from './email.ts';
import { safeRename } from '../src/medname.ts';
import { PAY_DDL, recordRequest, getRow, applyStatus, openPayments, settle as settlePayment, callbackUrl, handleCallback, reconcile as reconcilePayments } from './payments.ts';
// The built-in roles (cashier, dispenser, pharmacist, manager) live only in the app; they aren't stored as records.
// The server needs their permissions too, so a permission check doesn't wrongly refuse a built-in role (1.1/1.9).
const DEFAULT_ROLE_PERMS = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.id, new Set<any>(r.permissions)]));

const PAGE = 2500; // records per sync reply for apps that don't ask (before the faster sync, SYNC-SPEED-PLAN.md)
// Faster sync, stage 2 (docs/SYNC-SPEED-PLAN.md): what a full download may leave for after the core. The core is
// everything else: medicines, batches, every stock movement (stock is their sum), clients, suppliers, staff, money
// records, and every sale a client's debt, an insurer's share or today's cash-up needs: sales to a named client,
// unpaid or insured sales, and sales from the last days (?6, the cutoff the app sends). A deleted record is core.
// Same rule in rxpos_flutter (it only sends the phase; the cloud decides).
const HISTORY_TABLES = ['audit', 'messages', 'events', 'chatReads', 'chatMarks', 'chatPins', 'quizResults', 'tempLogs', 'anomalies'];
const HISTORY_SQL = `t IN (${HISTORY_TABLES.map((x) => `'${x}'`).join(', ')}) OR (t = 'sales' AND deleted = 0
  AND COALESCE(NULLIF(json_extract(rec, '$.customerId'), ''), 'walk-in') = 'walk-in'
  AND json_extract(rec, '$.insurance') IS NULL
  AND COALESCE(json_extract(rec, '$.paid'), json_extract(rec, '$.total'), 0) >= COALESCE(json_extract(rec, '$.total'), 0)
  AND COALESCE(json_extract(rec, '$.date'), '') < ?6)`;
const MAX_PAGE = 10000; // what an app may ask for with `limit` (stage 1: fewer round trips; about 250 KB compressed)
const MAX_PUSH = 500;
const TOKEN_DAYS = 30; // the old long pass, still given to apps from before sign-in renewal (they ask without `session: 2`)
// 2026-11-26 (sign-in audit): an app that renews its sign-in gets a short pass and a renewal key. The pass works for
// ACCESS_MINUTES; the renewal key (one use: each renewal hands out the next one) for REFRESH_IDLE_DAYS without use and
// REFRESH_MAX_DAYS at most after the password, and it ends at once on sign-out, a new password or "sign out everywhere".
const ACCESS_MINUTES = 15;
const REFRESH_IDLE_DAYS = 14;
const REFRESH_MAX_DAYS = 30;
const MAIN = 'main';
// Tables only some roles may change; the server enforces it whatever a device sends
const GUARDED: Record<string, any> = { users: 'users.manage', roles: 'users.manage', settings: 'settings.manage',
  employees: 'payroll', attendance: 'payroll', salaryAdvances: 'payroll', payrolls: 'payroll', reportSchedules: 'settings.manage' };
// Salaries and staff records: only people who may run the payroll download them (others never get the rows)
const PAYROLL_TABLES = new Set<any>(['employees', 'attendance', 'salaryAdvances', 'payrolls']);
// Only the RxPOS owner (owner console) may change these: the licence/features and the pharmacy's branches
const SERVER_ONLY = new Set<any>(['license', 'branches']);
// Append-only tables (1.1): the server accepts new rows but never an update or a delete, so an audit trail, a stock
// movement or a controlled-drug entry cannot be rewritten or erased from a device. Corrections are new rows (a
// reversing movement, a fresh audit line). `tempLogs` and `sales` stay editable — the app has a Delete-reading
// button and an "Edit past sales" permission, so forcing them append-only would break shipped features.
const INSERT_ONLY = new Set<any>(['audit', 'movements', 'controlled']);
const MAX_REC_BYTES = 256 * 1024; // one record's JSON (file chunks are stored elsewhere); rejects absurd payloads
const MAX_TENANT_RECORDS = 2_000_000; // a safety ceiling per pharmacy so one device can't fill the database
// step 15: the ceiling is checked against a cached count: a push adds its new records to it, a real COUNT(*) runs at
// most once an hour, and always before anything is refused (so a stale or high count can never refuse wrongly).
const COUNT_TTL_MS = 3600e3;
async function recordCount(db: any, tenant: any, { exact = false }: Record<string, any> = {}) {
  if (!exact) {
    const row = await db.prepare('SELECT n, at FROM tenant_counts WHERE tenant = ?1').bind(tenant).first();
    if (row && Date.now() - row.at < COUNT_TTL_MS) return row.n;
  }
  const n = (await db.prepare('SELECT COUNT(*) n FROM records WHERE tenant = ?1').bind(tenant).first('n')) || 0;
  await db.prepare('INSERT INTO tenant_counts (tenant, n, at) VALUES (?1, ?2, ?3) ON CONFLICT(tenant) DO UPDATE SET n = ?2, at = ?3').bind(tenant, n, Date.now()).run();
  return n;
}

const existingRec = async (db: any, tenant: any, t: string, id: string) => {
  const row = await db.prepare('SELECT rec FROM records WHERE tenant = ?1 AND k = ?2 AND deleted = 0').bind(tenant, t + '|' + id).first();
  return row ? JSON.parse(row.rec || 'null') : null;
};

// Password secrets live only on the server (0.2). Devices receive user records without them, so a lost device — or a
// copy of its stored data — no longer exposes every staff member's password hash. A device still verifies its own
// users offline with a device-bound verifier it keeps locally (src/offline.ts), never with these synced fields.
// sessionsFrom / sessionKeep / revoked (2026-11 audit): which sign-ins still count; kept on the server like the hash
const USER_SECRETS = ['hash', 'salt', 'algo', 'iter', 'sessionsFrom', 'sessionKeep', 'revoked'];
// Strip the secrets from a stored record's JSON before it is sent to a device (users only; everything else untouched).
const stripUserSecrets = (t: string, recJson: string | null) => {
  if (recJson == null) return 'null';
  if (t !== 'users') return recJson;
  try { const o = JSON.parse(recJson); for (const f of USER_SECRETS) delete o[f]; return JSON.stringify(o); } catch { return recJson; }
};

/** Anyone may update their own user record (e.g. change their password), but never their role, status, branch or email. */
async function ownProfileEdit(db: any, tenant: any, who: any, ch: any) {
  if (!who.uid || String(ch.id) !== String(who.uid) || ch.deleted || !ch.rec) return false;
  const old = await existingRec(db, tenant, 'users', ch.id);
  if (!old) return false;
  return ['role', 'disabled', 'branchId', 'email'].every((f) => (old[f] ?? null) === (ch.rec[f] ?? null));
}

/**
 * Who may touch administrator accounts:
 *  - Creating a new admin, or promoting someone to admin: the RxPOS owner only (via the pharmacy sync key). A
 *    pharmacy — even its own admin — cannot mint admins.
 *  - Editing, disabling, deleting, demoting or re-hashing an EXISTING admin: an admin (or the owner) only, never a
 *    staff member who merely has users.manage. (An admin editing their own record is an admin writer, so it is allowed.)
 */
async function adminChangeRefused(db: any, tenant: any, ch: any, who: any) {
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
function ensureSchema(db: any) {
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
    // dropping an old index is optional: never let it block the API (e.g. when the daily write limit is reached)
    for (const sql of ddl) await db.prepare(sql).run().catch((e: any) => { if (!sql.startsWith('DROP')) throw e; });
  })().catch((e) => { schemaReady.delete(key); throw e; }));
  return schemaReady.get(key);
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Owner-Approved',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400', // browsers remember the permission check for a day: one round trip less per sync
};
const json = (body: any, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors } });
const httpError = (status: number, message: string | undefined) => Object.assign(new Error(message), { status });

/** One file of the new apps' updates from the APPS bucket; names are plain file names, nothing else is reachable */
async function appFile(env: any, name: string, method: string) {
  if (!env.APPS || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(name)) return json({ error: 'Not found' }, 404);
  const obj = method === 'HEAD' ? await env.APPS.head(name) : await env.APPS.get(name);
  if (!obj) return json({ error: 'Not found' }, 404);
  const manifest = name.endsWith('.json');
  const headers = {
    ...cors,
    'Content-Type': manifest ? 'application/json' : name.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream',
    'Content-Length': String(obj.size),
    ETag: obj.httpEtag,
    // the version files change with every build; an installer's name carries its build, so it never changes
    'Cache-Control': manifest ? 'no-store' : 'public, max-age=86400',
  };
  return new Response(method === 'HEAD' ? null : obj.body, { status: 200, headers });
}

// ---------- crypto helpers ----------
const te = new TextEncoder();
const b64url = (buf: any) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const hex = (buf: any) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string | undefined) => hex(await crypto.subtle.digest('SHA-256', te.encode(s)));
const randomKey = (n = 28) => b64url(crypto.getRandomValues(new Uint8Array(32))).replace(/[-_]/g, '').slice(0, n);
const safeEqual = (a: string, b: string) => { const x = te.encode(String(a)), y = te.encode(String(b)); return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y); };
// Refuses to build a signing key without a strong secret, so tokens can never be forged against a missing/weak one.
// The purpose is mixed into the key so a signature for one use (a sign-in token) can't be replayed as another
// (a live-connection ticket). (1.2)
const hmacKey = (env: any, purpose = 'token') => crypto.subtle.importKey('raw', te.encode(purposeLabel(purpose) + tokenSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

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
const DEFAULT_FEATURES = { catalog: true, branches: true, wholesale: true, proformas: true, prescriptions: true, finance: true, reports: true, reminders: true,
  chat: true, labels: true, import: true, reorder: true, transfers: true, momo: true, drugInfo: true, shifts: true,
  promos: true, hourly: true, calendar: true, weather: true, ai: true, aiPremium: true };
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
const tenantById = (env: any, id: string) => env.DB.prepare('SELECT * FROM tenants WHERE id = ?1').bind(id).first();
/** A pharmacy by its web address (slug) or its code */
const tenantByCode = (env: any, code: string) => env.DB.prepare('SELECT * FROM tenants WHERE slug = ?1 OR id = ?1 ORDER BY slug = ?1 DESC LIMIT 1').bind(code).first();
const slugify = (s: string) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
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
    if (rec.role) who.role = rec.role;
  }
  return { ...who, tenantRow: t };
}

/** A built-in catalog medicine this pharmacy never stored: its cost and prices as the catalog has them */
const CATALOG_COL = Object.fromEntries(CATALOG.columns.map((c, i) => [c, i]));
function catalogProduct(id: string) {
  const row: any = /^cat-\d+$/.test(String(id)) ? CATALOG.rows[Number(String(id).slice(4)) - 1] : null;
  if (!row) return null;
  // as the apps build it (src/store.tsx baseProduct)
  const price = row[CATALOG_COL.price], wholesale = row[CATALOG_COL.wholesale] || price;
  return { price, wholesale, cost: row[CATALOG_COL.cost] || Math.round(wholesale * 0.8) };
}

/** Every permission of this role in this pharmacy, read once: a Set, or 'all' for an administrator */
async function permsOf(env: any, tenant: any, role: string) {
  if (role === 'admin') return 'all';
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
async function deviceView(env: any, who: any, deviceId: any, mine: any) {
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
const keepOf = (who: any) => (who.sid ? 'sid:' + who.sid : who.sig || '');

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
const endSessions = (keep = '') => ({ sessionsFrom: Date.now(), sessionKeep: keep || undefined, revoked: [] });
/** End renewable sign-ins in the sign_ins table too (their renewal keys stop at once), all of a person's but `keepSid` */
const endSignIns = (env: any, tenant: any, uid: any, keepSid = '') => env.DB.prepare('UPDATE sign_ins SET revoked = 1 WHERE tenant = ?1 AND uid = ?2 AND sid != ?3').bind(tenant, uid, keepSid).run()
  .catch((e: any) => console.warn('sign-ins not ended', e.message));
/** 2026-11-17 audit: end these people's open live connections (calls, change pushes); never fails the caller */
const closeLive = (env: any, tenant: any, uids: any) => (env.HUB && uids.length ? env.HUB.get(env.HUB.idFromName(tenant)).fetch('https://hub/close', { method: 'POST', body: JSON.stringify({ uids }), signal: AbortSignal.timeout(5000) })
  .catch((e: any) => console.warn('closing live connections failed', e.message)) : null);

/** Has this person any one of these permissions? (one read of the role) */
const anyPerm = async (env: any, who: any, list: any[]) => { if (who.viaKey) return true; const p = await permsOf(env, who.tenant, who.role); return p === 'all' || list.some((x: any) => p.has(x)); };

/** Does this role (in this pharmacy) have the permission? Admin always does. */
async function roleCan(env: any, tenant: any, role: string, perm: string) {
  if (role === 'admin') return true;
  const r = await env.DB.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'roles' AND id = ?2 AND deleted = 0").bind(tenant, role).first();
  const rec = upgradeRole(r?.rec ? JSON.parse(r.rec) : null); // a role saved before 30 Nov 2026 reads its new switches (src/access.ts)
  // A stored (customised) role wins; otherwise fall back to the built-in role's permissions.
  if (rec?.permissions) return rec.permissions.includes(perm);
  return DEFAULT_ROLE_PERMS[role]?.has(perm) || false;
}

/** Write a record from the server (license, password reset, owner actions) so devices pick it up on their next sync. */
async function serverWrite(env: any, tenant: any, t: string, id: string, rec: any, deleted = false) {
  const at = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'server', (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
    ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = excluded.deleted, at = excluded.at, origin = 'server', seq = excluded.seq`)
    .bind(tenant, t + '|' + id, t, id, deleted ? null : JSON.stringify({ ...rec, id, updatedAt: at }), deleted ? 1 : 0, at).run();
}
const brandingOf = (t: any) => { try { return JSON.parse(t.branding || '{}'); } catch { return {}; } };
const writeLicense = (env: any, t: any) => serverWrite(env, t.id, 'license', 'license', { tenant: t.id, name: t.name, status: t.status, features: { ...DEFAULT_FEATURES, ...JSON.parse(t.features || '{}') }, branding: brandingOf(t), plan: planOf(t) });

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
const throttleClear = (env: any, ...keys: string[]) => env.DB.batch(keys.map((k) => env.DB.prepare('DELETE FROM login_throttle WHERE k = ?1').bind(k)));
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

async function pickUser(env: any, body: any) {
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
  return json({ ...pass, tenant: match.tenant, slug: t.slug || match.tenant, pharmacy: t.name, app: webAppOf(t), user: { id: u.id, name: u.name, email: u.email, role: u.role } });
}

/** The caller's IP (Cloudflare sets CF-Connecting-IP); a fixed fallback keeps local/dev working. */
const clientIp = (req: any) => (req && (req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || '').split(',')[0].trim()) || 'noip';

const mask = (s: string, keep = 3) => (s.length <= keep ? '***' : s.slice(0, keep) + '***' + s.slice(-2));

async function sendEmail(env: any, to: any, subject: string, text: string) {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) throw httpError(400, 'Password emails are not set up yet. Ask your administrator to reset your password.');
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'RxPOS' }, to: [{ email: to }], subject, textContent: text }),
  });
  if (!r.ok) throw httpError(502, 'The email could not be sent (' + r.status + ').');
}

const RESET_PER_ACCOUNT = 3, RESET_PER_TENANT = 20; // reset codes per hour
// Payments and SMS (1.9): a sane ceiling and an hourly per-pharmacy cap. Generous for a busy counter; a per-tenant
// override can come later. takeHourly below is a generic hourly per-key allowance, reused here.
const MAX_PAY_UGX = 20_000_000; // one Mobile Money request
const PAY_PER_TENANT = 240, SMS_PER_TENANT = 240; // per hour, per pharmacy
const SMS_MAX_RECIPIENTS = 20; // 2026-11-17 audit: phones in one /api/sms request (the apps send one at a time)

// 2026-11-17 audit: take `units` from an hourly allowance in one statement (a read-then-write let a burst of concurrent
// requests all pass the cap). → true when taken, false when the hour's allowance is used up.
async function takeHourly(env: any, k: string, cap: number, units = 1) {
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

async function forgotPassword(env: any, body: any, ip = 'noip') {
  const { email, tenant, match } = await pickUser(env, body);
  const channel = body.channel === 'sms' ? 'sms' : 'email';
  // Same answer whether or not the account exists, so this can't be used to discover staff emails
  const generic = { sent: true, channel, message: channel === 'sms' ? 'If that account has a phone number, a code is on its way by SMS.' : 'If that account exists, a code is on its way to its email inbox.' };
  // Per-IP cap first — applies even when the account doesn't exist, so the endpoint can't be used to fan out sends.
  // 2026-11-17 audit: each allowance is taken in one statement (a burst of concurrent requests passed read-then-write caps)
  if (!(await takeHourly(env, '__reset_ip__:' + ip, RESET_PER_TENANT))) return json({ error: 'Too many reset codes requested. Try again later.' }, 429);
  if (!match) return json(generic);
  const k = tenant + ':' + email;
  // Per-account AND per-tenant caps, so one account can't be spammed and a whole pharmacy can't be used to burn SMS credit.
  const tenantKey = '__reset_tenant__:' + match.tenant;
  if (!(await takeHourly(env, tenantKey, RESET_PER_TENANT))) return json({ error: 'Too many reset codes requested for this pharmacy. Try again later or ask your administrator.' }, 429);
  if (!(await takeHourly(env, '__reset_acct__:' + k, RESET_PER_ACCOUNT))) return json({ error: 'Too many reset codes requested. Try again in an hour or ask your administrator.' }, 429);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
  const t = await tenantById(env, match.tenant);
  const text = `Your RxPOS password reset code for ${t?.name || 'your pharmacy'} is ${code}. It expires in 15 minutes. If you did not ask for this, ignore this message.`;
  if (channel === 'sms') {
    const phone = String(match.u.phone || '').replace(/\D/g, '');
    if (phone.length < 9) return json(generic);
    const res = await sendSms(providerEnv(env, t), { to: [phone.startsWith('0') ? '256' + phone.slice(1) : phone], message: text });
    if (!res.ok) throw httpError(502, 'SMS could not be sent. Try email or ask your administrator.');
  } else {
    await sendEmail(env, match.u.email, 'Your RxPOS password reset code', text);
  }
  await env.DB.prepare('INSERT INTO reset_codes (k, code_hash, expires, tries, sent, window_start) VALUES (?1, ?2, ?3, 0, 0, 0) ON CONFLICT(k) DO UPDATE SET code_hash = ?2, expires = ?3, tries = 0')
    .bind(k, await sha256(k + ':' + code), Date.now() + 15 * 60000).run();
  return json({ ...generic, hint: channel === 'sms' ? mask(String(match.u.phone || ''), 4) : mask(match.u.email) });
}

async function resetPassword(env: any, body: any) {
  const { email, tenant, match } = await pickUser(env, body);
  const pw = String(body.password || '');
  if (pw.length < 8) return json({ error: 'Use a password of at least 8 characters.' }, 400);
  const k = tenant + ':' + email;
  // 2026-11-17 audit: a try is used up in the same statement that checks the limit, before the code is compared, so
  // concurrent guesses can't all be checked against one stale count (a burst used to get far more than 5 guesses)
  const row = await env.DB.prepare('UPDATE reset_codes SET tries = tries + 1 WHERE k = ?1 AND tries < 5 AND expires >= ?2 AND code_hash <> \'\' RETURNING code_hash').bind(k, Date.now()).first();
  if (!row) return json({ error: 'That code has expired. Request a new one.' }, 400);
  if (!match || !safeEqual(row.code_hash, await sha256(k + ':' + String(body.code || '').trim()))) return json({ error: 'Wrong code.' }, 400);
  const u = { ...match.u, ...(await hashNew(env, pw)), ...endSessions() }; // every device signed in as them is signed out
  await serverWrite(env, match.tenant, 'users', u.id, u);
  await closeLive(env, match.tenant, [u.id]);
  await serverWrite(env, match.tenant, 'audit', crypto.randomUUID(), { date: new Date().toISOString(), user: u.name, action: 'Password reset (forgot password)', details: 'via ' + (body.channel || 'email') + ' code', branchId: 'main' });
  await env.DB.batch([env.DB.prepare('DELETE FROM reset_codes WHERE k = ?1').bind(k), env.DB.prepare("DELETE FROM login_fail WHERE email LIKE '%|' || ?1").bind(k)]);
  await throttleClear(env, k, '*:' + email); // a reset password starts with no slowdown
  return json({ ok: true });
}

/** Forgot password: prove the account's Gmail / Google address with "Sign in with Google", then choose a new password */
async function resetWithGoogle(env: any, body: any) {
  const cfg = await getConfig(env.DB);
  if (!cfg.google_client_id) return json({ error: 'Google sign-in is not set up yet. Ask your administrator to reset your password.' }, 400);
  const pw = String(body.password || '');
  if (pw.length < 8) return json({ error: 'Use a password of at least 8 characters.' }, 400);
  let email;
  try { email = await verifyGoogle(body.credential, cfg.google_client_id); } catch (e: any) { return json({ error: e.message }, 401); }
  const { tenant, match } = await pickUser(env, { email, tenant: body.tenant });
  if (!match) return json({ error: `No RxPOS account uses ${email}. Use the Google account whose Gmail is on your RxPOS account.` }, 404);
  const u = { ...match.u, ...(await hashNew(env, pw)), ...endSessions() };
  delete u.mustChangePassword;
  await serverWrite(env, match.tenant, 'users', u.id, u);
  await closeLive(env, match.tenant, [u.id]);
  await serverWrite(env, match.tenant, 'audit', crypto.randomUUID(), { date: new Date().toISOString(), user: u.name, action: 'Password reset (Google)', details: email, branchId: 'main' });
  await env.DB.prepare("DELETE FROM login_fail WHERE email LIKE '%|' || ?1").bind(tenant + ':' + email).run();
  await throttleClear(env, match.tenant + ':' + email, tenant + ':' + email, '*:' + email);
  return json({ ok: true, email });
}

// ---------- sync ----------
/** One record as a sync change, built by hand so stored JSON is not parsed and re-serialised (keeps CPU low) */
const itemJson = (r: any) => `{"t":${JSON.stringify(r.t)},"id":${JSON.stringify(r.id)},"at":${JSON.stringify(r.at)},"deleted":${r.deleted ? 'true' : 'false'},"rec":${stripUserSecrets(r.t, r.rec)}}`;
/** A pharmacy's restore epoch (changes when its data is restored): its own marker, else the whole cloud's (worker/backup.ts) */
const epochOf = async (db: any, tenant: any) => (await db.prepare(EPOCH_SQL).bind(epochKey(tenant)).first())?.v || '0';
/** What a person's role may see in a full download (as in sync): worker/policy.ts READ_GROUPS */
const viewOf = (env: any) => async (who: any, deviceId: any) => {
  const v = await deviceView(env, who, deviceId, await viewFor(env, who));
  return { ...v, hideHr: v.hidden.has('payrolls'), hideChecks: v.hidden.has('anomalies'), payroll: PAYROLL_TABLES };
};
/** Stage 4: does a device with window start W keep this stored row? (src/historywindow.ts; a deleted record: yes) */
const keepsRow = (r: any, W: string) => {
  if (r.deleted || !WINDOWED.has(r.t)) return true;
  try { return keepsInWindow(r.t, JSON.parse(r.rec), W); } catch { return true; }
};
const windowOf = (body: any) => validWindow(body?.window);

async function sync(env: any, body: any, who: any, ctx: any) {
  const db = env.DB;
  const tenant = who.tenant;
  const { deviceId, since = 0, changes = [], all = false } = body;
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(body.limit)) || PAGE)); // stage 1: an app may ask for bigger pages
  const phase = all === true && (body.phase === 'core' || body.phase === 'history') ? body.phase : null; // stage 2 (full downloads only)
  const cutoff = typeof body.cutoff === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.cutoff) ? body.cutoff : new Date(Date.now() - 3 * 864e5).toISOString();
  if (!deviceId) return json({ error: 'Missing deviceId' }, 400);
  if (!Array.isArray(changes)) return json({ error: 'changes must be a list' }, 400);
  if (changes.length > MAX_PUSH) return json({ error: `Send at most ${MAX_PUSH} changes per request` }, 413);
  // stock review (27 Nov 2026): which version this device runs (older builds send nothing), shown in the owner console
  const client = body.client && typeof body.client === 'object' ? body.client : null;
  if (client) {
    const clip = (v: any, n: number | undefined) => String(v ?? '').slice(0, n);
    await db.prepare('INSERT INTO device_builds (tenant, device, build, version, platform, who, last_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(tenant, device) DO UPDATE SET build = ?3, version = ?4, platform = ?5, who = ?6, last_at = ?7 WHERE device_builds.build IS NOT ?3 OR device_builds.who IS NOT ?6 OR device_builds.last_at < ?8')
      .bind(tenant, clip(deviceId, 80), Math.floor(Number(client.build)) || 0, clip(client.version, 20), clip(client.platform, 30), clip(who.name, 80), new Date().toISOString(), new Date(Date.now() - 3600e3).toISOString()) // at most once an hour per device
      .run().catch((e: any) => console.warn('device version not kept', e.message));
  }

  // Last writer wins per record; every accepted write gets the next sequence number.
  const upsert = db.prepare(
    `INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = excluded.deleted, at = excluded.at, origin = excluded.origin, seq = excluded.seq
     WHERE excluded.at > records.at`
  );
  // Append-only insert (1.1): a new row only — an existing key is left untouched, so an audit/movement/controlled
  // row can never be overwritten, and a delete of one is refused before we get here.
  const insertOnly = db.prepare(
    `INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq)
     VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT(tenant, k) DO NOTHING`
  );
  const allowed: Record<string, any> = {};
  const stmts = [];
  let refused = 0, dupes = 0;
  const refusedKeys: string[] = [];
  // protocol 2: changes carry op ids; ops this pharmacy already applied are skipped (a repeat after a lost reply).
  // The ids are recorded in the same transaction as the records, so "applied" and "remembered" can't come apart.
  const ops = changes.map((c) => (c && typeof c.op === 'string' && c.op.length <= 64 ? c.op : null)).filter(Boolean);
  const seen = new Set<any>();
  const remember = db.prepare('INSERT OR IGNORE INTO sync_ops (tenant, op, at) VALUES (?1, ?2, ?3)');
  const nowIso = new Date().toISOString();
  const refuse = (ch: any) => { refused++; refusedKeys.push(ch.t + '|' + ch.id); };
  let explained = null; // roles review (30 Nov 2026): what this push's deliveries and unit changes allow (worker/policy.ts)
  const ledger = new Set<any>(); // positions of the op-ledger inserts in the batch (not counted as applied records)
  let tenantCount = null; // counted once, only if we actually insert new rows (quota guard)
  let tenantAdded = 0, countExact = false; // step 15: rows this push may add, and whether the count was taken exactly
  // step 2 write policy (worker/policy.ts): the stored sales, purchases and payments this push touches, read in one
  // query; `current` then follows this request's own accepted changes, so a create and a refund of the same sale in
  // one push are judged in order
  // the role's permissions, read once for the whole request (each check used to read the role record again)
  let permSet: any = who.viaKey ? 'all' : null;
  const can = async (perm: string) => { permSet ??= await permsOf(env, tenant, who.role); return permSet === 'all' || permSet.has(perm); };
  const current = new Map<any, any>();
  const toCheck = new Map<any, any>(); // sale key → the accepted record, for the step 3 checks
  // step 14 (src/fieldmerge.ts): medicines, clients, suppliers and batches merge field by field with what is stored
  const stored = new Map<any, any>();
  // step 18 (src/dayclose.ts): this pharmacy's closed days, and the stored copies of the records a push changes in them
  let closed = null;
  const lockedOld = new Map<any, any>();
  const dayFlags = []; // records kept but flagged: new in a closed day, or a refund of a closed day's sale
  // 1.42 item 24: the checks above need the applied op ids, the stored copies of three overlapping sets of records and
  // the closed days. They used to be four or five reads one after another; now the stored copies come in one read and
  // all of them go to the database at the same time, so a push waits for one round trip instead of several.
  const keysOf = (pick: (c: any) => boolean) => new Set<string>(changes.filter((c) => c && c.id != null && pick(c)).map((c) => c.t + '|' + c.id));
  const currentKeys = who.viaKey ? new Set<string>() : keysOf((c) => NEEDS_OLD.has(c.t));
  const storedKeys = keysOf((c) => FIELD_TABLES.has(c.t) && !c.deleted);
  const needClosed = !who.viaKey && changes.some((c) => c && LOCKED_TABLES.has(c.t));
  const lockedKeys = needClosed ? keysOf((c) => LOCKED_TABLES.has(c.t) && c.t !== 'movements') : new Set<string>();
  const allKeys = [...new Set<string>([...currentKeys, ...storedKeys, ...lockedKeys])];
  const [opRows, recRows, closeRows] = await Promise.all([
    ops.length ? db.prepare('SELECT op FROM sync_ops WHERE tenant = ?1 AND op IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(ops)).all() : null,
    allKeys.length ? db.prepare('SELECT k, rec, at FROM records WHERE tenant = ?1 AND deleted = 0 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(allKeys)).all() : null,
    needClosed ? db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'dayCloses' AND deleted = 0").bind(tenant).all() : null,
  ]);
  for (const r of opRows?.results || []) seen.add(r.op);
  if (closeRows) {
    const set = closedSet((closeRows.results || []).map((r: any) => { try { return JSON.parse(r.rec); } catch { return null; } }));
    if (set.size) closed = set;
  }
  for (const r of recRows?.results || []) {
    // each map gets its own copy: `current` follows this push's accepted changes, the others stay as stored
    if (currentKeys.has(r.k)) { try { current.set(r.k, JSON.parse(r.rec)); } catch { /* unreadable: treated as new */ } }
    if (storedKeys.has(r.k)) { try { stored.set(r.k, { rec: JSON.parse(r.rec), at: r.at }); } catch { /* unreadable: replaced */ } }
    if (closed && lockedKeys.has(r.k)) { try { lockedOld.set(r.k, JSON.parse(r.rec)); } catch { /* unreadable */ } }
  }
  // 2026-11 audit: visible conflicts. An edit older than the cloud's copy (a device whose clock is behind) used to be
  // dropped without a word and the device kept showing its own version for good. Each plain write is remembered here
  // so that, after the batch, the ones the cloud did not take are answered with the cloud's copy (the device then
  // matches everyone else) and reported in `staleKeys`, with the version that lost kept for the owner.
  const upserts = []; // { i: position in stmts, k, t, id, at, rec, deleted }
  const stale = []; // { k, t, id, rec, deleted, stored? }
  // 2026-11 audit: the stock a sale or refund moves, and quotations made at the till, checked after the loop
  const moves = new Map<any, any>(); // receipt number → [movement]
  const liveEnd = []; // 2026-11-17 audit: people whose open live connections end (disabled, removed, new password)
  const saleByNumber = new Map<any, any>(); // receipt number → sale pushed in this request
  const lossMoves = []; // stock review (27 Nov 2026): hand changes that took stock off, checked after the loop
  const pfCheck = new Map<any, any>(); // proforma key → a new quotation pushed by someone without the Proformas permission
  const upsertMerged = db.prepare(
    `INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = 0, at = excluded.at, origin = excluded.origin, seq = excluded.seq`);
  for (const ch of changes) {
    if (!ch || typeof ch.t !== 'string' || ch.id == null || typeof ch.at !== 'string') continue;
    if (typeof ch.op === 'string' && seen.has(ch.op)) { dupes++; continue; } // already applied: a repeat
    if (SERVER_ONLY.has(ch.t) && !who.viaKey) { refuse(ch); continue; }
    if (!who.viaKey) {
      if (prefsRefused(ch, who.uid)) { refuse(ch); continue; }
      const key = ch.t + '|' + ch.id;
      const verdict = await decide(ch, current.get(key) || null, who.role, can);
      if (!verdict.ok) { refuse(ch); continue; }
    }
    const perm = GUARDED[ch.t];
    if (perm && !who.viaKey) {
      allowed[perm] ??= await can(perm);
      if (!allowed[perm] && !(ch.t === 'users' && (await ownProfileEdit(db, tenant, who, ch)))) { refuse(ch); continue; }
      if (ch.t === 'users' && (await adminChangeRefused(db, tenant, ch, who))) { refuse(ch); continue; }
      // roles review (30 Nov 2026, the owner's rule): only an administrator turns a role's switches on or off
      if (ch.t === 'roles' && who.role !== 'admin') { refuse(ch); continue; }
    }
    const id = String(ch.id);
    // Owner-only shared defaults, including protection against older installed clients.
    if (ch.t === 'settings') {
      const shared = (await existingRec(db, tenant, 'settings', 'settings')) || {};
      if (ch.deleted || id !== 'settings' || pharmacyChanged(shared, ch.rec || {})) { refuse(ch); continue; }
    }
    let rec = ch.rec;
    // Devices no longer hold password secrets, so a user edit (a rename, a role change) arrives without them: keep
    // whatever the server already stores. A real password set/change/reset still carries a fresh hash and wins. (0.2)
    if (ch.t === 'users' && (ch.deleted || rec?.disabled)) liveEnd.push(id); // 2026-11-17 audit: removed or disabled
    if (ch.t === 'users' && !ch.deleted && rec) {
      const old = await existingRec(db, tenant, 'users', id);
      rec = { ...rec };
      for (const f of ['sessionsFrom', 'sessionKeep', 'revoked']) delete rec[f]; // never from a device
      if (!rec.hash) { if (old) for (const f of USER_SECRETS) if (old[f] !== undefined) rec[f] = old[f]; }
      else {
        // a new password from a device (the person's own change, or an administrator's reset): every other pass of
        // theirs ends; the device of a person changing their own password stays signed in
        const fresh = !old || old.hash !== rec.hash;
        if (fresh && old) { Object.assign(rec, endSessions(String(who.uid) === id ? keepOf(who) : '')); liveEnd.push(id); }
        else if (old) for (const f of ['sessionsFrom', 'sessionKeep', 'revoked']) if (old[f] !== undefined) rec[f] = old[f];
      }
    }
    // 1.1 append-only tables: refuse any delete or overwrite, and stamp the actor + server time on audit rows so the
    // trail cannot be back-dated or attributed to someone else from a device.
    if (INSERT_ONLY.has(ch.t)) {
      if (ch.deleted) { refuse(ch); continue; }
      // stamp the real actor + server time on a staff device's audit row; the trusted pharmacy key (owner/enrolment)
      // keeps the record it sends
      if (ch.t === 'audit' && rec && !who.viaKey) rec = { ...rec, user: who.name || rec.user || '', date: new Date().toISOString() };
    }
    const body = ch.deleted ? null : JSON.stringify(rec ?? null);
    if (body && body.length > MAX_REC_BYTES) { refuse(ch); continue; } // 1.1 reject an oversized record
    if (!ch.deleted) { // 1.1 per-tenant record ceiling, counted at most once per request
      if (tenantCount === null) tenantCount = await recordCount(db, tenant);
      if (tenantCount >= MAX_TENANT_RECORDS && !countExact) { tenantCount = await recordCount(db, tenant, { exact: true }) + tenantAdded; countExact = true; }
      if (tenantCount >= MAX_TENANT_RECORDS) { refuse(ch); continue; }
      tenantCount++; tenantAdded++;
    }
    // step 18: closed days (worker/syncrules.ts closedDayVerdict)
    const dayVerdict = closedDayVerdict(ch, closed ? lockedOld.get(ch.t + '|' + id) : null, closed, localDay);
    if (dayVerdict === 'refuse') { refuse(ch); continue; }
    if (dayVerdict) dayFlags.push({ t: ch.t, id, rec, kind: dayVerdict });
    const k = ch.t + '|' + id;
    const at = storedAt(ch.at); // 1.3 the device's clock, clamped (worker/syncrules.ts)
    // roles review (30 Nov 2026, worker/policy.ts priceChangeNeed): a medicine's or batch's cost and selling prices
    // change only with their switches, or with a delivery or unit change in the same push. Checked on what the change
    // would actually store (after the field merge), against the stored copy, or the catalog's for a catalog medicine.
    if (!who.viaKey && (ch.t === 'products' || ch.t === 'batches') && !ch.deleted && rec) {
      const st = stored.get(k);
      const before = st ? st.rec : ch.t === 'products' ? catalogProduct(id) : null;
      const after = st ? mergeFields(st.rec, st.at, clampFields({ ...rec, id }, at), at) : rec;
      explained ??= explainedBy(changes);
      if (before && (await priceChangeNeed(ch.t, before, after, can, explained))) { refuse(ch); continue; }
    }
    const old = FIELD_TABLES.has(ch.t) && !ch.deleted && rec ? stored.get(k) : null;
    if (old) {
      // step 14: newer value of each field wins; the record's time becomes the newest field time. If the result is not
      // what the device sent, it is marked as the cloud's, so that device downloads the merged copy too.
      const incoming = clampFields({ ...rec, id }, at);
      const merged = mergeFields(old.rec, old.at, incoming, at);
      const unchanged = sameRecord(merged, old.rec);
      const asSent = sameRecord(merged, { ...incoming, updatedAt: merged.updatedAt });
      if (!unchanged) stmts.push(upsertMerged.bind(tenant, k, ch.t, id, JSON.stringify(merged), merged.updatedAt, asSent ? deviceId : 'server'));
      // every field the device sent was older than the cloud's: nothing changes here, so the device gets the cloud's copy
      else if (!asSent) stale.push({ k, t: ch.t, id, rec, deleted: false });
      stored.set(k, { rec: merged, at: merged.updatedAt });
    } else if (INSERT_ONLY.has(ch.t)) stmts.push(insertOnly.bind(tenant, k, ch.t, id, body, at, deviceId));
    else {
      stmts.push(upsert.bind(tenant, k, ch.t, id, body, ch.deleted ? 1 : 0, at, deviceId));
      upserts.push({ i: stmts.length - 1, k, t: ch.t, id, at, rec, deleted: !!ch.deleted });
      if (FIELD_TABLES.has(ch.t) && !ch.deleted && rec) stored.set(k, { rec: { ...rec, id }, at });
    }
    const prior = current.get(k);
    if (NEEDS_OLD.has(ch.t)) { if (ch.deleted) current.delete(k); else current.set(k, rec); } // accepted: later changes see it
    if (ch.t === 'sales' && !ch.deleted && rec && !who.viaKey) toCheck.set(k, rec); // step 3: re-checked below
    if (!who.viaKey && !ch.deleted && rec) {
      if (ch.t === 'sales' && rec.number) saleByNumber.set(String(rec.number), rec);
      if (ch.t === 'movements' && (rec.type === 'Sale' || rec.type === 'Refund') && rec.ref) { const r = String(rec.ref); if (!moves.has(r)) moves.set(r, []); moves.get(r).push(rec); }
      if (ch.t === 'movements' && CORRECTION_TYPES.has(rec.type) && Number(rec.qty) < 0) lossMoves.push({ ...rec, id });
      if (ch.t === 'proformas' && !prior && !(await can('proformas'))) pfCheck.set(k, rec);
    }
    if (typeof ch.op === 'string' && ch.op.length <= 64) { stmts.push(remember.bind(tenant, ch.op, nowIso)); ledger.add(stmts.length - 1); seen.add(ch.op); }
  }
  // step 3 (worker/anomalies.ts): re-check each accepted sale's money. Findings are stored next to the sale, in the
  // same transaction, for whoever may read the audit log; the sale itself is never refused for them.
  // 2026-11 audit: a seller's new quotations are checked like sales (their prices are trusted when they are sold)
  const toCheckAll = [...toCheck.values(), ...pfCheck.values()];
  const finding = (rec: any) => { stmts.push(insertOnly.bind(tenant, 'anomalies|' + rec.id, 'anomalies', rec.id, JSON.stringify(rec), nowIso, 'server')); ledger.add(stmts.length - 1); }; // not one of the device's own changes
  if (toCheckAll.length) {
    // a kit line also needs its components (their prices make the kit's price, src/kits.ts); a kit's own record lists
    // them, so they are fetched in a second step below
    const ids = [...new Set<any>(toCheckAll.flatMap((r) => (Array.isArray(r.items) ? r.items : []).flatMap((i: any) => [String(i?.id ?? ''), ...(Array.isArray(i?.kit?.components) ? i.kit.components.map((c: any) => String(c?.id ?? '')) : [])])))].filter(Boolean);
    const products = new Map<any, any>();
    if (ids.length) {
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(ids)).all();
      for (const r of results || []) { try { products.set(r.id, JSON.parse(r.rec)); } catch { /* skip */ } }
      const more = [...new Set<any>([...products.values()].flatMap((p) => (Array.isArray(p?.kit?.items) ? p.kit.items.map((x: any) => String(x?.productId ?? '')) : [])))].filter((x) => x && !products.has(x));
      if (more.length) {
        const { results: r2 } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(more)).all();
        for (const r of r2 || []) { try { products.set(r.id, JSON.parse(r.rec)); } catch { /* skip */ } }
      }
    }
    // a built-in catalog medicine this pharmacy never edited is not stored: its price is the catalog's
    const col = Object.fromEntries(CATALOG.columns.map((c, i) => [c, i]));
    for (const id of ids) if (!products.has(id) && /^cat-\d+$/.test(id)) {
      const row = CATALOG.rows[Number(id.slice(4)) - 1];
      if (row) products.set(id, { price: row[col.price], wholesale: row[col.wholesale] });
    }
    // step 20: the pushing role's discount ceiling (null = no limit; administrators never have one)
    let maxDiscount = null;
    if (who.role !== 'admin') {
      const r = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'roles' AND id = ?2 AND deleted = 0").bind(tenant, who.role).first('rec');
      const v = r ? JSON.parse(r).maxDiscount : null;
      maxDiscount = v === '' || v == null || !(Number(v) >= 0) ? null : Number(v);
    }
    // the quotations these sales say they are: from this push, else the cloud (null when it has none)
    const pfIds = [...new Set<any>([...toCheck.values()].map((x) => x.proformaId).filter(Boolean).map(String))];
    const pfs = new Map<any, any>(pfIds.filter((x) => current.has('proformas|' + x)).map((x) => [x, current.get('proformas|' + x)]));
    const missing = pfIds.filter((x) => !pfs.has(x));
    if (missing.length) {
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'proformas' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(missing)).all();
      for (const r of results || []) { try { pfs.set(r.id, JSON.parse(r.rec)); } catch { /* unreadable */ } }
    }
    // Nov 2026 (src/returns.ts): each return of part of a sale, with that sale and its other returns (cloud + this push)
    const retOf = [...new Set<any>([...toCheck.values()].filter((x) => x.returnOf).map((x) => String(x.returnOf)))];
    const returned = new Map<any, any>(retOf.map((id) => [id, { sale: current.get('sales|' + id) ?? null, others: [] }]));
    if (retOf.length) {
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND (id IN (SELECT value FROM json_each(?2)) OR json_extract(rec, '$.returnOf') IN (SELECT value FROM json_each(?2)))").bind(tenant, JSON.stringify(retOf)).all();
      for (const r of results || []) {
        let x; try { x = JSON.parse(r.rec); } catch { continue; }
        if (returned.has(String(r.id)) && !x.returnOf) { if (!returned.get(String(r.id)).sale) returned.get(String(r.id)).sale = x; }
        else if (x.returnOf && returned.has(String(x.returnOf)) && !toCheck.has('sales|' + r.id)) returned.get(String(x.returnOf)).others.push({ ...x, id: r.id });
      }
      for (const x of toCheck.values()) if (x.returnOf && returned.has(String(x.returnOf))) returned.get(String(x.returnOf)).others.push(x);
    }
    // 2026-11-29 (src/loyalty.ts): the vouchers these sales took (this push, else the cloud) and the loyalty rates
    const vIds = [...new Set<any>([...toCheck.values()].map((x) => x.rewards?.voucherId).filter(Boolean).map(String))];
    const vouchers = new Map<any, any>(vIds.filter((x) => current.has('vouchers|' + x)).map((x) => [x, current.get('vouchers|' + x)]));
    for (const x of vIds.filter((v) => !vouchers.has(v))) vouchers.set(x, (await existingRec(db, tenant, 'vouchers', x).catch(() => null)) ?? null);
    const loyaltyCfg = [...toCheck.values()].some((x) => x.rewards) ? loyaltyOf(await existingRec(db, tenant, 'settings', 'settings').catch(() => null)) : null;
    for (const sale of toCheck.values()) {
      // step 8: a sale left partly unpaid, to a client with a credit limit: what they owed before it, from the cloud's
      // own records (the Debtors figure: unpaid credit sales not refunded, less their payments; an insurer's share is
      // the insurer's debt, not the client's, step 22)
      let credit = null;
      const cid = String(sale.customerId || '');
      if (cid && cid !== 'walk-in' && Number(sale.total) - Number(sale.paid ?? sale.total) - (Number(sale.insurance?.share) || 0) > 0.5) {
        const limit = Number((await existingRec(db, tenant, 'customers', cid))?.creditLimit) || 0;
        if (limit > 0) {
          const [unpaid, paidIn] = await db.batch([
            db.prepare("SELECT COALESCE(SUM(json_extract(rec, '$.total') - COALESCE(json_extract(rec, '$.paid'), json_extract(rec, '$.total')) - COALESCE(json_extract(rec, '$.insurance.share'), 0)), 0) v FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND id != ?3 AND json_extract(rec, '$.customerId') = ?2 AND COALESCE(json_extract(rec, '$.status'), '') != 'refunded'").bind(tenant, cid, String(sale.id)),
            db.prepare("SELECT COALESCE(SUM(json_extract(rec, '$.amount')), 0) v FROM records WHERE tenant = ?1 AND t = 'payments' AND deleted = 0 AND json_extract(rec, '$.kind') = 'customer' AND json_extract(rec, '$.partyId') = ?2").bind(tenant, cid),
          ], 'read');
          credit = { limit, owed: Number(unpaid.results?.[0]?.v || 0) - Number(paidIn.results?.[0]?.v || 0) };
        }
      }
      const proforma = sale.proformaId ? pfs.get(String(sale.proformaId)) ?? null : undefined;
      const found = await saleFindings(sale, products, can, { credit, maxDiscount, proforma, returned: sale.returnOf ? returned.get(String(sale.returnOf)) : undefined,
        rewards: { voucher: sale.rewards?.voucherId ? vouchers.get(String(sale.rewards.voucherId)) ?? null : undefined, cfg: loyaltyCfg } });
      const fp = fingerprint(moneyView(sale));
      found.forEach((f, n) => finding({ id: `${sale.id}~${f.kind}${n}~${fp}`, saleId: sale.id, saleNumber: sale.number || '', saleDate: sale.date || '', branchId: sale.branchId || '', cashier: sale.cashier || '',
        pushedBy: who.name || '', kind: f.kind, detail: f.detail, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso }));
    }
    for (const pf of pfCheck.values()) {
      const found = await saleFindings({ ...pf, proformaId: undefined }, products, can, { maxDiscount });
      const fp = fingerprint(moneyView(pf));
      found.forEach((f, n) => finding({ id: `pf:${pf.id}~${f.kind}${n}~${fp}`, saleId: pf.id, saleNumber: pf.number || 'Proforma', saleDate: pf.date || '', branchId: pf.branchId || '', table: 'proformas',
        cashier: pf.createdBy || '', pushedBy: who.name || '', kind: f.kind, detail: `Proforma ${pf.number || ''}: ${f.detail}`, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso }));
    }
  }
  // 2026-11 audit: the stock each sale and refund in this push moved, against that sale (worker/anomalies.ts)
  if (moves.size) {
    const want = [...moves.keys()].filter((ref) => !saleByNumber.has(ref));
    const found = new Map<any, any>(saleByNumber);
    if (want.length) {
      const { results } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND json_extract(rec, '$.number') IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(want)).all();
      for (const r of results || []) { try { const x = JSON.parse(r.rec); found.set(String(x.number), x); } catch { /* unreadable */ } }
    }
    // 2026-11-17 audit: count the movements already stored for each receipt too, so extra stock taken against a real
    // sale in a later push is caught (the check used to see one push at a time)
    const pushed = new Set<any>([...moves.values()].flat().map((m) => String(m.id)));
    const { results: before } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.type') IN ('Sale', 'Refund') AND json_extract(rec, '$.ref') IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify([...moves.keys()])).all();
    for (const r of before || []) { try { const x = JSON.parse(r.rec); if (!pushed.has(String(x.id)) && moves.has(String(x.ref))) moves.get(String(x.ref)).unshift(x); } catch { /* unreadable */ } }
    for (const [ref, list] of moves) {
      const sale = found.get(ref) || null;
      const fp = fingerprint(list.map((m: any) => m.id).sort().join(','));
      stockFindings(ref, list, sale).forEach((f, n) => finding({ id: `stock:${ref}~${n}~${fp}`, saleId: sale?.id || ref, saleNumber: ref, saleDate: sale?.date || list[0]?.date || '', branchId: list[0]?.branchId || '', table: 'movements',
        cashier: sale?.cashier || list[0]?.user || '', pushedBy: who.name || '', kind: f.kind, detail: f.detail, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso }));
    }
  }
  // stock review (27 Nov 2026): stock taken off by hand over the pharmacy's limits (worker/anomalies.ts). The finding's
  // id follows the movement (or the day and how many limits its total has passed), so a re-sent push adds nothing.
  if (lossMoves.length) {
    const fetchRecs = async (table: string, ids: any) => {
      const m = new Map<any, any>();
      if (!ids.length) return m;
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0 AND id IN (SELECT value FROM json_each(?3))").bind(tenant, table, JSON.stringify(ids)).all();
      for (const r of results || []) { try { m.set(r.id, JSON.parse(r.rec)); } catch { /* unreadable */ } }
      return m;
    };
    const prods = await fetchRecs('products', [...new Set<any>(lossMoves.map((m) => String(m.productId)))]);
    const lots = await fetchRecs('batches', [...new Set<any>(lossMoves.map((m) => m.batchId).filter(Boolean).map(String))]);
    const settingsRec = await existingRec(db, tenant, 'settings', 'settings').catch(() => null);
    const costOf = (m: any) => Number(lots.get(String(m.batchId))?.cost) || Number(prods.get(String(m.productId))?.cost) || catalogCost(String(m.productId));
    const names = new Map<any, any>([...prods].map(([id, p]) => [id, p?.name || id]));
    for (const id of lossMoves.map((m) => String(m.productId))) if (!names.has(id) && /^cat-(\d+)$/.test(id)) names.set(id, CATALOG.rows[Number(id.slice(4)) - 1]?.[0] || id);
    const pushedIds = JSON.stringify(lossMoves.map((m) => String(m.id)));
    const dayBefore = async (branchId: any, day: string) => {
      // the day in Uganda (UTC+3), as an ISO range; movements of this push are left out (they are counted by the caller)
      const start = new Date(Date.parse(day + 'T00:00:00Z') - 3 * 3600e3).toISOString(), end = new Date(Date.parse(day + 'T00:00:00Z') + 21 * 3600e3).toISOString();
      const { results } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3 AND json_extract(rec, '$.qty') < 0 AND json_extract(rec, '$.type') IN ('Adjustment', 'Inventory edit', 'Stock count', 'Expired write-off') AND id NOT IN (SELECT value FROM json_each(?4))").bind(tenant, start, end, pushedIds).all();
      const before = [];
      for (const r of results || []) { try { const x = JSON.parse(r.rec); if ((x.branchId || 'main') === branchId) before.push(x); } catch { /* unreadable */ } }
      const more = await fetchRecs('batches', [...new Set<any>(before.map((x) => x.batchId).filter((b) => b && !lots.has(String(b))).map(String))]);
      const morep = await fetchRecs('products', [...new Set<any>(before.map((x) => String(x.productId)).filter((p) => !prods.has(p)))]);
      const cost = (x: any) => Number((lots.get(String(x.batchId)) || more.get(String(x.batchId)))?.cost) || Number((prods.get(String(x.productId)) || morep.get(String(x.productId)))?.cost) || catalogCost(String(x.productId));
      return before.reduce((a, x: any) => a - Number(x.qty) * cost(x), 0);
    };
    const found = await stockLossFindings(lossMoves, { costOf, settings: settingsRec || {}, dayBefore, dayOf: localDay, names });
    for (const f of found) {
      const m = f.move;
      finding({ id: m ? `loss:${m.id}` : `lossday:${f.branchId}:${f.day}~${f.step}`, saleId: m ? m.id : `${f.branchId}:${f.day}`, saleNumber: m ? m.ref || m.type : 'Stock losses', saleDate: m ? m.date || '' : f.day,
        branchId: f.branchId, table: 'movements', cashier: m ? m.user || '' : '', pushedBy: who.name || '', kind: f.kind, detail: f.detail, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso });
    }
  }
  // step 18: the closed-day findings, next to the records, for whoever may read the audit log (as the sale checks)
  const LABEL: Record<string, any> = { sales: 'Sale', expenses: 'Expense', payments: 'Payment', bankTx: 'Bank transaction', purchases: 'Delivery', supplierReturns: 'Return to supplier', movements: 'Stock change' };
  for (const f of dayFlags) {
    const r = f.rec, day = recordDay(r, localDay);
    const what = `${LABEL[f.t] || f.t}${r.number ? ' ' + r.number : ''}${f.t === 'movements' && r.type ? ` (${r.type})` : ''}`;
    const detail = f.kind === 'late' ? `${what} dated ${day} was recorded after that day was closed` : `${what} from ${day}, a closed day, was refunded`;
    const aid = `${f.t}:${f.id}~${f.kind}`;
    const rec = { id: aid, saleId: f.id, saleNumber: r.number || LABEL[f.t] || f.t, saleDate: r.date || '', branchId: r.branchId || '', table: f.t,
      cashier: r.cashier || r.by || r.user || r.receivedBy || r.createdBy || '', pushedBy: who.name || '', kind: f.kind, detail,
      amount: Math.abs(Number(r.total ?? r.amount ?? 0)) || 0, reviewed: false, createdAt: nowIso, updatedAt: nowIso };
    stmts.push(insertOnly.bind(tenant, 'anomalies|' + aid, 'anomalies', aid, JSON.stringify(rec), nowIso, 'server'));
    ledger.add(stmts.length - 1);
  }
  // step 15: this push's new rows go into the cached count with the records (an update counted as new is corrected at
  // the next hourly count; it can only make the count high, and a high count is re-counted before refusing)
  if (tenantAdded) { stmts.push(db.prepare('UPDATE tenant_counts SET n = n + ?2 WHERE tenant = ?1').bind(tenant, tenantAdded)); ledger.add(stmts.length - 1); }
  // the whole request in one transaction (D1 and libSQL batches are atomic): a sale and its stock movements land together
  let applied = 0;
  if (stmts.length) {
    const res = await db.batch(stmts);
    res.forEach((r: any, i: unknown) => { if (!ledger.has(i)) applied += r.meta?.changes || 0; });
    for (const u of upserts) if (!(res[u.i]?.meta?.changes > 0)) stale.push(u); // the cloud kept its own copy
  }
  // 2026-11 audit: answer each change the cloud did not take with its own copy, and keep the version that lost
  const staleKeys = [];
  const staleRows = [];
  if (stale.length) {
    const { results } = await db.prepare('SELECT k, t, id, rec, deleted, at, seq FROM records WHERE tenant = ?1 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify([...new Set<any>(stale.map((x) => x.k))])).all();
    const byK = new Map<any, any>((results || []).map((r: any) => [r.k, r]));
    const bare = (r: any) => { if (!r || typeof r !== 'object') return r ?? null; const { updatedAt: _u, _f, ...x } = r; return x; };
    const lost = [];
    for (const x of stale as any[]) {
      const row: any = byK.get(x.k);
      // only when the cloud's copy is newer: the same time is a repeat of what it already has, not a conflict
      if (!row || (x.at && !(row.at > x.at))) continue;
      staleKeys.push(x.k);
      staleRows.push(row);
      let theirs;
      try { theirs = row.rec ? JSON.parse(row.rec) : null; } catch { theirs = null; }
      const same = !!row.deleted === !!x.deleted && sameRecord(bare(theirs), bare(x.rec ? { ...x.rec, id: x.id } : null));
      if (same || who.viaKey) continue;
      const fp = fingerprint(JSON.stringify(x.rec ?? null));
      const label = { sales: 'Sale', expenses: 'Expense', payments: 'Payment', bankTx: 'Bank transaction', purchases: 'Delivery', products: 'Medicine', customers: 'Client', suppliers: 'Supplier', batches: 'Batch' }[x.t as 'sales'] || x.t;
      const what = `${label}${x.rec?.number ? ' ' + x.rec.number : x.rec?.name ? ' ' + x.rec.name : ''}`;
      const aid = `${x.t}:${x.id}~stale~${fp}`;
      lost.push(insertOnly.bind(tenant, 'anomalies|' + aid, 'anomalies', aid, JSON.stringify({
        id: aid, saleId: x.id, saleNumber: x.rec?.number || what, saleDate: x.rec?.date || '', branchId: x.rec?.branchId || '', table: x.t, cashier: '', pushedBy: who.name || '', kind: 'stale',
        detail: `${x.deleted ? 'A removal of' : 'A change to'} ${what} from ${who.name || 'a device'} was older than the cloud's copy, so it was not applied (is that device's clock behind?). The version that was not applied is kept here.`,
        amount: 0, lost: JSON.stringify(x.deleted ? { deleted: true } : x.rec ?? null).slice(0, 20000), reviewed: false, createdAt: nowIso, updatedAt: nowIso,
      }), nowIso, 'server'));
    }
    if (lost.length) await db.batch(lost).catch((e: any) => console.warn('stale findings not saved', e.message));
  }
  // keep the op ledger small: ops older than 60 days can't be repeats any more (devices retry within minutes or days)
  if (ops.length && Math.random() < 0.01) await db.prepare('DELETE FROM sync_ops WHERE tenant = ?1 AND at < ?2').bind(tenant, new Date(Date.now() - 60 * 864e5).toISOString()).run().catch(() => {});
  // Tell the pharmacy's other devices to pull, while this reply is being prepared (not one after the other)
  if (applied && liveEnd.length) await closeLive(env, tenant, liveEnd);
  if (applied && env.HUB) {
    const notified = env.HUB.get(env.HUB.idFromName(tenant)).fetch('https://hub/notify', { method: 'POST', body: JSON.stringify({ from: deviceId }), signal: AbortSignal.timeout(5000) }).catch((e: any) => console.warn('sync notification failed', e.message));
    ctx?.waitUntil(notified);
  }

  // The page of changes and the latest sequence number are read in one transaction: one round trip to the database
  // instead of two, and both see the same moment (a record saved in between can't be skipped)
  const [pageRes, maxRes, epochRes] = await db.batch([
    // A device normally skips the records it sent itself. A full download (`all`, sync.js FULL_PULL) includes them: a
    // device that lost its own copy, or shares its device id with another one, gets everything back.
    // Faster sync, stage 2: a full download may ask for the core first (`phase: 'core'`: what selling, stock and debts
    // need) and the history after (`phase: 'history'`), both split by the same rule (HISTORY_SQL) at a cutoff date the
    // app chose when the download began, so every record is in exactly one of them.
    db.prepare(`SELECT t, id, rec, deleted, at, seq FROM records WHERE tenant = ?1 AND seq > ?2 AND (?5 = 1 OR origin IS NOT ?3)${phase === 'core' ? ` AND NOT (${HISTORY_SQL})` : phase === 'history' ? ` AND (${HISTORY_SQL})` : ''} ORDER BY seq LIMIT ?4`)
      .bind(tenant, Number(since) || 0, deviceId, limit + 1, all === true ? 1 : 0, ...(phase ? [cutoff] : [])),
    db.prepare('SELECT MAX(seq) m FROM records WHERE tenant = ?1').bind(tenant),
    db.prepare(EPOCH_SQL).bind(epochKey(tenant)), // 1.4 restore epoch (1.42: this pharmacy's own, changes only when it is restored)
  ], 'read');
  const results = pageRes.results || [];
  const maxSeq = maxRes.results?.[0]?.m;
  const epoch = epochRes.results?.[0]?.v || '0';
  const more = results.length > limit;
  const page = more ? results.slice(0, limit) : results;
  const cursor = more ? page[page.length - 1].seq : Math.max(maxSeq || 0, Number(since) || 0);
  // 2026-11 audit: each role receives only the tables its screens use (worker/policy.ts READ_GROUPS); `view` tells
  // the device which, so it downloads everything again when the person's role is given more (src/sync.ts)
  const view = await deviceView(env, who, deviceId, readView(who.viaKey ? 'all' : (permSet ??= await permsOf(env, tenant, who.role))));
  const W = all === true ? windowOf(body) : null; // stage 4: a full download for a device keeping recent history
  const hides = view.hidden.size > 0;
  const uid = who.viaKey ? '' : who.uid;
  const shown = page.filter((r: any) => !(hides && view.hidden.has(r.t)) && !(W && !keepsRow(r, W)) && !dmHidden(r.t, r.rec, uid));
  // the cloud's copies of the changes it did not take, after the page (a device applies the newer copy of a record)
  const back = staleRows.filter((r: any) => !view.hidden.has(r.t) && !dmHidden(r.t, r.rec, uid));
  // Build the response by hand so records stored as JSON text are not parsed and re-serialised (keeps CPU low)
  const items = [...shown, ...back].map(itemJson);
  return json(`{"changes":[${items.join(',')}],"cursor":${cursor},"more":${more},"applied":${applied},"refused":${refused},"refusedKeys":${JSON.stringify(refusedKeys)},"staleKeys":${JSON.stringify(staleKeys)},"dupes":${dupes},"protocol":2,"limit":${limit},"phase":${JSON.stringify(phase)},"window":${JSON.stringify(W)},"epoch":${JSON.stringify(epoch)},"tenant":${JSON.stringify(tenant)},"view":${JSON.stringify(view.key)},"serverTime":${Date.now()}}`);
}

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
  const { results } = await env.DB.prepare(`SELECT rec, seq FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0 AND seq > ?3
    AND COALESCE(json_extract(rec, '$.date'), json_extract(rec, '$.at'), '') >= ?4 AND COALESCE(json_extract(rec, '$.date'), json_extract(rec, '$.at'), '') < ?5 ORDER BY seq LIMIT ${PAGE_H + 1}`)
    .bind(who.tenant, t, after, from, to).all();
  const more = (results || []).length > PAGE_H;
  const rows = more ? results.slice(0, PAGE_H) : results || [];
  const mine = rows.filter((r: any) => !dmHidden(t, r.rec, who.viaKey ? '' : who.uid)); // 2026-11-17 audit: direct chats
  return json(`{"records":[${mine.map((r: any) => stripUserSecrets(t, r.rec)).join(',')}],"more":${more},"after":${rows.length ? rows[rows.length - 1].seq : after}}`);
}

// ---------- Mobile Money (per pharmacy) ----------
/** Payment/SMS keys for a pharmacy: the main pharmacy uses the Worker secrets, client pharmacies their own stored keys. */
function providerEnv(env: any, t: any) {
  if (!t || t.id === MAIN) return env;
  return { ...JSON.parse(t.secrets || '{}'), AIRTEL_RELAY_URL: env.AIRTEL_RELAY_URL, AIRTEL_RELAY_KEY: env.AIRTEL_RELAY_KEY, __tenant: t.id };
}
const tokens: Record<string, any> = {};
async function cachedToken(name: string, fetcher: any) {
  const t = tokens[name];
  if (t && t.exp > Date.now() + 30000) return t.value;
  const { value, ttl } = await fetcher();
  tokens[name] = { value, exp: Date.now() + ttl * 1000 };
  return value;
}

const mtn = {
  enabled: (env: any) => !!(env.MTN_SUBSCRIPTION_KEY && env.MTN_API_USER && env.MTN_API_KEY),
  cfg(env: any) {
    const live = env.MTN_ENV === 'production';
    return { base: env.MTN_BASE_URL || (live ? 'https://proxy.momoapi.mtn.com' : 'https://sandbox.momodeveloper.mtn.com'), target: live ? env.MTN_TARGET || 'mtnuganda' : 'sandbox', currency: live ? env.MTN_CURRENCY || 'UGX' : 'EUR' };
  },
  token(env: any) {
    const c = mtn.cfg(env);
    return cachedToken('mtn:' + (env.__tenant || MAIN), async () => {
      const r = await fetch(c.base + '/collection/token/', { method: 'POST', headers: { Authorization: 'Basic ' + btoa(env.MTN_API_USER + ':' + env.MTN_API_KEY), 'Ocp-Apim-Subscription-Key': env.MTN_SUBSCRIPTION_KEY } });
      if (!r.ok) throw new Error(`MTN sign-in failed (${r.status})`);
      const j = await r.json();
      return { value: j.access_token, ttl: j.expires_in || 3000 };
    });
  },
  newRef: () => crypto.randomUUID(),
  currency: (env: any) => mtn.cfg(env).currency,
  // ref: our X-Reference-Id, chosen (and kept in pay_requests) before MTN is asked; callback: where MTN reports back
  async request(env: any, { ref, phone, amount, reference, note, callback }: any) {
    const c = mtn.cfg(env);
    const r = await fetch(c.base + '/collection/v1_0/requesttopay', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (await mtn.token(env)), 'X-Reference-Id': ref, 'X-Target-Environment': c.target, 'Ocp-Apim-Subscription-Key': env.MTN_SUBSCRIPTION_KEY, 'Content-Type': 'application/json', ...(callback ? { 'X-Callback-Url': callback } : {}) },
      body: JSON.stringify({ amount: String(Math.round(amount)), currency: c.currency, externalId: reference, payer: { partyIdType: 'MSISDN', partyId: phone }, payerMessage: note.slice(0, 160), payeeNote: note.slice(0, 160) }),
    });
    if (r.status !== 202) throw new Error(`MTN refused the request (${r.status}) ${await r.text()}`.slice(0, 300));
    return ref;
  },
  async status(env: any, ref: any) {
    const c = mtn.cfg(env);
    const r = await fetch(`${c.base}/collection/v1_0/requesttopay/${ref}`, { headers: { Authorization: 'Bearer ' + (await mtn.token(env)), 'X-Target-Environment': c.target, 'Ocp-Apim-Subscription-Key': env.MTN_SUBSCRIPTION_KEY } });
    if (!r.ok) throw new Error(`MTN status check failed (${r.status})`);
    const j = await r.json();
    return { status: j.status === 'SUCCESSFUL' ? 'SUCCESSFUL' : j.status === 'FAILED' || j.status === 'REJECTED' ? 'FAILED' : 'PENDING', reason: j.reason || '', txid: j.financialTransactionId || '' };
  },
};

// Airtel only accepts calls from whitelisted server IPs. Workers have no fixed IP, so when AIRTEL_RELAY_URL is set
// every Airtel call goes through the RxPOS relay (relay/airtel-relay.mjs) running on a VM with a static IP.
async function airtelFetch(env: any, url: string | URL | Request, init: Record<string, any> = {}) {
  if (!env.AIRTEL_RELAY_URL) return fetch(url, init);
  const r = await fetch(env.AIRTEL_RELAY_URL.replace(/\/+$/, '') + '/forward', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Relay-Key': env.AIRTEL_RELAY_KEY || '' },
    body: JSON.stringify({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Airtel relay: ' + (j.error || r.status));
  return new Response(j.body, { status: j.status });
}

const airtel = {
  enabled: (env: any) => !!(env.AIRTEL_CLIENT_ID && env.AIRTEL_CLIENT_SECRET),
  cfg(env: any) {
    return { base: env.AIRTEL_ENV === 'production' ? 'https://openapi.airtel.africa' : 'https://openapiuat.airtel.africa', country: env.AIRTEL_COUNTRY || 'UG', currency: env.AIRTEL_CURRENCY || 'UGX' };
  },
  token(env: any) {
    const c = airtel.cfg(env);
    return cachedToken('airtel:' + (env.__tenant || MAIN), async () => {
      const r = await airtelFetch(env, c.base + '/auth/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: '*/*' }, body: JSON.stringify({ client_id: env.AIRTEL_CLIENT_ID, client_secret: env.AIRTEL_CLIENT_SECRET, grant_type: 'client_credentials' }) });
      if (!r.ok) throw new Error(`Airtel sign-in failed (${r.status})`);
      const j = await r.json();
      return { value: j.access_token, ttl: Number(j.expires_in) || 3000 };
    });
  },
  headers: async (env: any, c: any) => ({ Authorization: 'Bearer ' + (await airtel.token(env)), 'Content-Type': 'application/json', Accept: '*/*', 'X-Country': c.country, 'X-Currency': c.currency }),
  // the transaction id Airtel echoes in its callback: the till's reference + time + randomness (unique across pharmacies)
  newRef: (reference: any) => String(reference || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16) + Date.now().toString(36).slice(-4).toUpperCase() + crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase(),
  currency: (env: any) => airtel.cfg(env).currency,
  async request(env: any, { ref: id, phone, amount, reference }: any) {
    const c = airtel.cfg(env);
    const r = await airtelFetch(env, c.base + '/merchant/v1/payments/', {
      method: 'POST', headers: await airtel.headers(env, c),
      body: JSON.stringify({ reference: reference.slice(0, 64), subscriber: { country: c.country, currency: c.currency, msisdn: phone.replace(/^256/, '') }, transaction: { amount: Math.round(amount), country: c.country, currency: c.currency, id } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.status?.success === false) throw new Error(`Airtel refused the request: ${j.status?.message || r.status}`);
    return id;
  },
  async status(env: any, ref: any) {
    const c = airtel.cfg(env);
    const r = await airtelFetch(env, `${c.base}/standard/v1/payments/${ref}`, { headers: await airtel.headers(env, c) });
    const j = await r.json().catch(() => ({}));
    const s = j.data?.transaction?.status;
    return { status: s === 'TS' ? 'SUCCESSFUL' : s === 'TF' || s === 'TE' ? 'FAILED' : 'PENDING', reason: j.data?.transaction?.message || '', txid: j.data?.transaction?.airtel_money_id || '' };
  },
};
const PROVIDERS: Record<string, any> = { mtn, airtel };
// what worker/payments.ts needs from here: the networks, each pharmacy's keys, and signing for MTN's callback address
const payDeps = (env: any) => ({
  PROVIDERS,
  penvFor: async (tenant: any) => { const t = await tenantById(env, tenant); return t ? providerEnv(env, t) : null; },
  sign: async (s: string | undefined) => b64url(await crypto.subtle.sign('HMAC', await hmacKey(env, 'paycb'), te.encode(s))).slice(0, 32),
  verify: async (s: string | undefined, sig: any) => safeEqual(b64url(await crypto.subtle.sign('HMAC', await hmacKey(env, 'paycb'), te.encode(s))).slice(0, 32), sig),
});

// ---------- SMS (Africa's Talking) ----------
async function sendSms(env: any, { to, message }: any) {
  if (!env.AT_USERNAME || !env.AT_API_KEY) return json({ error: 'SMS is not set up for this pharmacy yet.' }, 400);
  const list = (Array.isArray(to) ? to : [to]).map((p) => '+' + String(p).replace(/\D/g, '')).filter((p) => p.length > 9);
  if (!list.length || !message) return json({ error: 'Phone number and message are required.' }, 400);
  const sandbox = env.AT_USERNAME === 'sandbox';
  const form = new URLSearchParams({ username: env.AT_USERNAME, to: list.join(','), message: String(message).slice(0, 918) });
  if (env.AT_SENDER_ID) form.set('from', env.AT_SENDER_ID);
  const r = await fetch(`https://api.${sandbox ? 'sandbox.' : ''}africastalking.com/version1/messaging`, {
    method: 'POST', headers: { apiKey: env.AT_API_KEY, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return json({ error: 'SMS provider error: ' + (j.SMSMessageData?.Message || r.status) }, 502);
  const recipients = j.SMSMessageData?.Recipients || [];
  return json({ sent: recipients.filter((x: any) => /success/i.test(x.status)).length, recipients: recipients.map((x: any) => ({ number: x.number, status: x.status, cost: x.cost })) });
}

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

// ---------- owner console (vendor) ----------
// Only the RxPOS owner (OWNER_KEY) creates pharmacies, their administrators and branches, sets their features and
// web address, and can open, edit, export, import, reset or delete any pharmacy's data.
const SECRET_FIELDS = ['MTN_SUBSCRIPTION_KEY', 'MTN_API_USER', 'MTN_API_KEY', 'MTN_ENV', 'MTN_TARGET', 'AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET', 'AIRTEL_ENV', 'AT_USERNAME', 'AT_API_KEY', 'AT_SENDER_ID', ...EFRIS_FIELDS];
const KEEP_ON_RESET = "('products','formulations','expenseCategories','license','roles','branches','users','settings')";
const TABLE_RE = /^[A-Za-z]{2,30}$/;
const publicUser = ({ hash, salt, algo, iter, ...u }: any) => u;

async function passwordFields(env: any, pw: any) {
  if (String(pw).length < 8) throw httpError(400, 'Use a password of at least 8 characters.');
  return hashNew(env, String(pw));
}

async function checkSlug(env: any, slug: string, exceptId = '') {
  if (!SLUG_RE.test(slug) || RESERVED.has(slug)) throw httpError(400, 'Web address: 2-40 lowercase letters, numbers or dashes, e.g. "citycare-ntinda".');
  const clash = await env.DB.prepare('SELECT id FROM tenants WHERE (slug = ?1 OR id = ?1) AND id != ?2').bind(slug, exceptId).first();
  if (clash) throw httpError(409, 'That web address is already used by another pharmacy.');
  return slug;
}

/** Write many records as the server in one batch (owner edits and imports reach devices at their next sync). */
async function serverWriteMany(env: any, tenant: any, items: any) {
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

async function tenantUsers(env: any, tenant: any) {
  const { results } = await env.DB.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'users' AND deleted = 0").bind(tenant).all();
  return results.map((r: any) => JSON.parse(r.rec)).filter(Boolean);
}

async function owner(env: any, req: any, url: URL, body: any) {
  if (!env.OWNER_KEY || env.OWNER_KEY.length < 20) throw httpError(503, 'The owner console is not enabled (OWNER_KEY secret missing).');
  const bearer = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const parts = url.pathname.split('/').slice(3).map(decodeURIComponent); // /api/owner/<...>
  // 2026-11 audit: a key for the nightly backup only (BACKUP_KEY, 32+ characters): it can download the backup and
  // record its heartbeat, nothing else, so the CI secret no longer opens the whole owner console
  const backupOnly = (env.BACKUP_KEY || '').length >= 32 && safeEqual(bearer, env.BACKUP_KEY);
  if (backupOnly && !((parts[0] === 'backup' && req.method === 'GET') || (parts[0] === 'heartbeat' && req.method === 'POST'))) throw httpError(403, 'The backup key can only download backups.');
  if (!backupOnly && !(await isOwner(env, bearer, safeEqual))) throw httpError(401, 'Owner sign-in expired or wrong. Sign in again.');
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
  if (parts[0] === 'account') return ownerAccount(env, req, url, body || {}, { json });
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
  const view = async (t: any) => {
    const s = await db.prepare("SELECT COUNT(*) n, MAX(at) last, SUM(t = 'products' AND deleted = 0) products, SUM(t = 'users' AND deleted = 0) users, SUM(t = 'sales' AND deleted = 0) sales, SUM(t = 'branches' AND deleted = 0) branches, SUM(t = 'anomalies' AND deleted = 0 AND COALESCE(json_extract(rec, '$.reviewed'), 0) = 0) anomalies FROM records WHERE tenant = ?1").bind(t.id).first();
    const secrets = JSON.parse(t.secrets || '{}');
    return { id: t.id, slug: t.slug || t.id, name: t.name, status: t.status, notes: t.notes || '', plan: planOf(t), created: t.created_at, features: { ...DEFAULT_FEATURES, ...JSON.parse(t.features || '{}') }, branding: brandingOf(t),
      stats: { records: s.n || 0, products: s.products || 0, users: s.users || 0, sales: s.sales || 0, branches: s.branches || 0, anomalies: s.anomalies || 0, lastActivity: s.last || null },
      payments: { mtn: t.id === MAIN ? mtn.enabled(env) : mtn.enabled(secrets), airtel: t.id === MAIN ? airtel.enabled(env) : airtel.enabled(secrets), sms: t.id === MAIN ? !!env.AT_API_KEY : !!secrets.AT_API_KEY, efris: efrisReady(t.id === MAIN ? env : secrets), efrisEnv: (t.id === MAIN ? env : secrets).EFRIS_ENV || 'test' } };
  };

  // ----- list & create -----
  if (parts[0] === 'tenants' && !parts[1] && req.method === 'GET') {
    const { results } = await db.prepare('SELECT * FROM tenants ORDER BY created_at').all();
    return json({ tenants: await Promise.all(results.map(view)) });
  }
  if (parts[0] === 'tenants' && !parts[1] && req.method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return json({ error: 'Enter the pharmacy name.' }, 400);
    const slug = await checkSlug(env, String(body.slug || slugify(name)).trim().toLowerCase());
    if (await tenantById(env, slug)) return json({ error: 'That web address is already used.' }, 409);
    const admin = body.admin || {};
    const email = String(admin.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter the administrator's email." }, 400);
    const pw = await passwordFields(env, admin.password || '');
    const key = randomKey();
    // The standard catalog is built into the apps (feature "catalog"), so nothing is copied: creating a pharmacy costs a few writes
    const features = JSON.stringify({ ...DEFAULT_FEATURES, ...(body.features || {}), ...(body.catalog === false ? { catalog: false } : {}) });
    await db.prepare('INSERT INTO tenants (id, name, key_hash, features, notes, created_at, slug) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?1)')
      .bind(slug, name, await sha256(key), features, String(body.notes || '').slice(0, 500), new Date().toISOString()).run();
    const t = await tenantById(env, slug);
    await writeLicense(env, t);
    const branches = [{ id: 'main', name: String(body.mainBranch || 'Main branch').slice(0, 60), address: String(body.address || '').slice(0, 120) },
      ...(Array.isArray(body.branches) ? body.branches : []).filter((b: any) => b?.name).slice(0, 20).map((b: any, i: string) => ({ id: 'br-' + slugify(b.name).slice(0, 20) + '-' + i, name: String(b.name).slice(0, 60), address: String(b.address || '').slice(0, 120) }))];
    const adminId = 'u-' + randomKey(10);
    await serverWriteMany(env, slug, [
      ...branches.map((b) => ({ t: 'branches', id: b.id, rec: b })),
      { t: 'settings', id: 'settings', rec: { name, address: String(body.address || ''), phone: String(body.phone || ''), currency: 'UGX', decimals: 0, locale: 'en-UG', timezone: 'Africa/Kampala' } },
      { t: 'users', id: adminId, rec: { name: String(admin.name || 'Administrator').slice(0, 80), email, phone: String(admin.phone || ''), role: 'admin', ...pw, mustChangePassword: !!admin.mustChange } },
      { t: 'audit', id: crypto.randomUUID(), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: 'Pharmacy created', details: `${name} · admin ${email}`, branchId: 'main' } },
    ]);
    return json({ tenant: await view(t), syncKey: key });
  }

  const t = parts[1] && (await tenantById(env, parts[1]));
  if (parts[0] !== 'tenants' || !t) return json({ error: 'No such pharmacy.' }, 404);
  const sub = parts[2];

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
    return json({ tenant: await view(t), users, branches: br.map((r: any) => JSON.parse(r.rec)), tables, settings, banks: bankRows.map((r: any) => JSON.parse(r.rec)) });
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
    // its chat attachments go too (personal data must not outlive the pharmacy)
    await db.batch([db.prepare('DELETE FROM file_chunks WHERE tenant = ?1').bind(t.id), db.prepare('DELETE FROM files WHERE tenant = ?1').bind(t.id), db.prepare('DELETE FROM file_uploads WHERE tenant = ?1').bind(t.id)]).catch(() => {});
    // 2026-11 audit: everything else kept per pharmacy goes too (two-step secrets, devices, crash reports, calls…)
    await db.batch(['twofa', 'sync_ops', 'client_errors', 'client_error_devices', 'snapshot_bounds', 'rtc', 'push_tokens', 'device_views', 'sign_ins', 'device_builds'].map((x) => db.prepare(`DELETE FROM ${x} WHERE tenant = ?1`).bind(t.id))).catch((e: any) => console.warn('pharmacy clean-up incomplete', e.message));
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
    await serverWriteMany(env, t.id, [{ t: 'users', id: parts[3], deleted: true }]);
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
    await serverWriteMany(env, t.id, [{ t: 'branches', id: parts[3], deleted: true }]);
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

// ---------- attachments in team messages (photos, PDFs, videos, audio, spreadsheets, voice notes) ----------
// Stored in the pharmacy's own database in pieces of up to 700 KB; links are signed so only people given the link can open them.
const MAX_FILE = 15 * 1024 * 1024;
// Images are restricted to raster formats and never SVG: an SVG served inline on the app origin is a stored-XSS vector.
const IMAGE_TYPES = new Set<any>(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const FILE_TYPES = /^(image\/(png|jpeg|webp|gif)$|video\/|audio\/|application\/pdf$|text\/csv$|application\/vnd\.ms-excel$|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml|wordprocessingml|presentationml)\.|application\/msword$|application\/vnd\.oasis\.opendocument\.)/;
/** The first bytes really are the image type they claim (so a .png that is actually SVG/HTML is rejected). */
function imageMagicOk(type: string, b: Uint8Array | number[]) {
  if (type === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === 'image/gif') return b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;
  if (type === 'image/webp') return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return false;
}
async function fileSig(env: any, tenant: string, id: string) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), te.encode('file:' + tenant + ':' + id));
  return b64url(sig).slice(0, 24);
}
// 2026-11 audit: an upload belongs to whoever began it. Before, any colleague could send pieces under an id that was
// already in use and replace a finished file behind its signed link; the pieces' sizes were never added up (40 pieces
// of 800 KB passed a "15 MB" file) and pieces of abandoned uploads stayed for ever. Now: the first piece starts an
// upload owned by its sender; the others must come from them, in order (a repeat of the last one is fine, for a
// retry); the bytes must add up to the size declared, and match its SHA-256 when the app sends one; a finished file is
// never replaced; each pharmacy has a storage allowance; unfinished uploads are removed after a day (pruneUploads).
const FILE_PIECE_MAX = 800 * 1024;
const uploadsQuota = (env: any) => (Number(env.FILES_QUOTA_MB) || 2048) * 1024 * 1024;
async function uploadChunk(env: any, body: any, who: any) {
  const db = env.DB;
  const id = String(body.id || ''), n = Number(body.n), chunks = Number(body.chunks), size = Number(body.size);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id) || !Number.isInteger(n) || !Number.isInteger(chunks) || n < 0 || chunks < 1 || n >= chunks || chunks > 40) return json({ error: 'Bad upload' }, 400);
  if (!(size > 0) || size > MAX_FILE) return json({ error: 'Files can be up to 15 MB.' }, 413);
  if (chunks > Math.ceil(size / (64 * 1024)) + 1) return json({ error: 'Bad upload' }, 400); // pieces far smaller than any app sends
  const type = String(body.type || 'application/octet-stream').split(';')[0];
  if (!FILE_TYPES.test(type)) return json({ error: 'That kind of file can’t be shared here.' }, 415);
  let bytes;
  try { bytes = Uint8Array.from(atob(String(body.data || '')), (c) => c.charCodeAt(0)); } catch { return json({ error: 'Bad upload piece' }, 400); }
  if (!bytes.length || bytes.length > FILE_PIECE_MAX) return json({ error: 'Bad upload piece' }, 400);
  const by = who.uid || '';
  if (await db.prepare('SELECT 1 x FROM files WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id).first('x')) return json({ error: 'That file is already shared. Send it again as a new file.' }, 409);
  let up = await db.prepare('SELECT * FROM file_uploads WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id).first();
  if (up && up.by_uid !== by) return json({ error: 'Someone else is sending a file with this name. Send it again.' }, 409);
  if (n === 0) {
    // The first piece of an image must have that image's magic bytes, so a disguised SVG/HTML can't be stored.
    if (IMAGE_TYPES.has(type) && !imageMagicOk(type, bytes)) return json({ error: 'That image could not be read.' }, 415);
    if (!up || up.next > 1 || up.size !== size || up.chunks !== chunks || up.type !== type) {
      // 2026-11-17 audit: uploads under way count too (several started at once used to pass a check of finished files
      // only), and one person has at most 5 unfinished at a time; the total is checked again when a file completes
      const used = Number(await db.prepare('SELECT (SELECT COALESCE(SUM(size), 0) FROM files WHERE tenant = ?1) + (SELECT COALESCE(SUM(size), 0) FROM file_uploads WHERE tenant = ?1 AND id <> ?2) s').bind(who.tenant, id).first('s')) || 0;
      const open = Number(await db.prepare('SELECT COUNT(*) c FROM file_uploads WHERE tenant = ?1 AND by_uid = ?2 AND id <> ?3').bind(who.tenant, by, id).first('c')) || 0;
      if (open >= 5) return json({ error: 'You are already sending 5 files. Wait for them to finish.' }, 429);
      if (used + size > uploadsQuota(env)) return json({ error: 'This pharmacy’s file storage is full. Ask your RxPOS provider for more space, or share a smaller file.' }, 413);
      await db.batch([
        db.prepare('DELETE FROM file_chunks WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id),
        db.prepare('INSERT INTO file_uploads (tenant, id, by_uid, size, chunks, type, next, got, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7) ON CONFLICT(tenant, id) DO UPDATE SET by_uid = ?3, size = ?4, chunks = ?5, type = ?6, next = 0, got = 0, at = ?7')
          .bind(who.tenant, id, by, size, chunks, type, Date.now()),
      ]);
      up = { by_uid: by, size, chunks, type, next: 0, got: 0 };
    }
  } else if (!up || up.size !== size || up.chunks !== chunks || up.type !== type) return json({ error: 'That upload was not started (or has expired). Send the file again.' }, 409);
  if (n > up.next) return json({ error: 'A piece of the file is missing. Send the file again.' }, 409);
  const before = n < up.next ? Number(await db.prepare('SELECT length(data) l FROM file_chunks WHERE tenant = ?1 AND id = ?2 AND n = ?3').bind(who.tenant, id, n).first('l')) || 0 : 0;
  const got = up.got - before + bytes.length;
  if (got > size) return json({ error: 'The file is bigger than it said. Send it again.' }, 400);
  const next = n === up.next ? up.next + 1 : up.next;
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO file_chunks (tenant, id, n, data) VALUES (?1, ?2, ?3, ?4)').bind(who.tenant, id, n, bytes),
    db.prepare('UPDATE file_uploads SET next = ?3, got = ?4, at = ?5 WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id, next, got, Date.now()),
  ]);
  if (n === chunks - 1 && next === chunks) {
    const fail = async (msg: string) => { await db.batch([db.prepare('DELETE FROM file_chunks WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id), db.prepare('DELETE FROM file_uploads WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id)]); return json({ error: msg }, 400); };
    if (got !== size) return fail('The file arrived incomplete. Send it again.');
    const { results } = await db.prepare('SELECT data FROM file_chunks WHERE tenant = ?1 AND id = ?2 ORDER BY n').bind(who.tenant, id).all();
    const all = new Uint8Array(size);
    let o = 0;
    for (const r of results || []) { const b = new Uint8Array(r.data); all.set(b, o); o += b.length; }
    const digest = hex(await crypto.subtle.digest('SHA-256', all));
    const sent = String(body.sha256 || '').toLowerCase();
    if (sent && sent !== digest) return fail('The file was damaged on the way. Send it again.');
    const done = Number(await db.prepare('SELECT COALESCE(SUM(size), 0) s FROM files WHERE tenant = ?1').bind(who.tenant).first('s')) || 0;
    if (done + size > uploadsQuota(env)) return fail('This pharmacy’s file storage is full. Ask your RxPOS provider for more space, or share a smaller file.');
    await db.batch([
      db.prepare('INSERT INTO files (tenant, id, name, type, size, chunks, by_uid, at, sha256) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
        .bind(who.tenant, id, String(body.name || 'file').slice(0, 120), type, size, chunks, by, Date.now(), digest),
      db.prepare('DELETE FROM file_uploads WHERE tenant = ?1 AND id = ?2').bind(who.tenant, id),
    ]);
    return json({ ok: true, done: true, sha256: digest, path: '/api/files/' + who.tenant + '/' + id + '/' + (await fileSig(env, who.tenant, id)) });
  }
  return json({ ok: true });
}
/** Daily: pieces of uploads nobody finished within a day */
export async function pruneUploads(db: any) {
  const old = Date.now() - 864e5;
  await db.batch([
    db.prepare('DELETE FROM file_chunks WHERE EXISTS (SELECT 1 FROM file_uploads u WHERE u.tenant = file_chunks.tenant AND u.id = file_chunks.id AND u.at < ?1)').bind(old),
    db.prepare('DELETE FROM file_uploads WHERE at < ?1').bind(old),
  ]);
}
async function downloadFile(env: any, tenant: string, id: string, sig: string) {
  if (!safeEqual(sig, await fileSig(env, tenant, id))) return json({ error: 'Not found' }, 404);
  const meta = await env.DB.prepare('SELECT name, type, size, chunks FROM files WHERE tenant = ?1 AND id = ?2').bind(tenant, id).first();
  if (!meta) return json({ error: 'Not found' }, 404);
  const { results } = await env.DB.prepare('SELECT data FROM file_chunks WHERE tenant = ?1 AND id = ?2 ORDER BY n').bind(tenant, id).all();
  const parts = results.map((r: any) => new Uint8Array(r.data));
  const out = new Uint8Array(parts.reduce((a: any, p: any) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  const safeName = String(meta.name).replace(/[^\w. -]+/g, '_');
  // Raster images may show inline; everything else downloads. Either way nosniff + a locked-down CSP stop the browser
  // from treating the bytes as script/HTML on the app's origin.
  const inline = IMAGE_TYPES.has(meta.type);
  return new Response(out, { headers: {
    'Content-Type': meta.type,
    'Content-Length': String(out.length),
    'Content-Disposition': (inline ? 'inline' : 'attachment') + '; filename="' + safeName + '"',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    'Cache-Control': 'private, max-age=31536000, immutable',
    ...cors,
  } });
}

/** Short-lived relay logins from Cloudflare Realtime TURN, shared by every call for a few hours */
let turnCache: { until: any; servers: any; } | null = null;
async function cloudflareTurn(env: any) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return null;
  if (turnCache && turnCache.until > Date.now()) return turnCache.servers;
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 }),
  });
  if (!r.ok) throw new Error('TURN ' + r.status);
  const j = await r.json();
  const servers = [].concat(j.iceServers || []).filter((x: any) => x.username); // keep the relay entries; STUN is added above
  turnCache = { servers, until: Date.now() + 6 * 3600e3 };
  return servers;
}

// ---------- in-app voice calls between staff (WebRTC; the cloud only passes the call set-up messages) ----------
/** What in-app calls can count on from this cloud: a relay for mobile data, push to ring closed apps (also on /api/health) */
const callSetup = (env: any) => ({ relay: !!((env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) || env.TURN_URLS), push: !!serviceAccount(env) });

async function rtc(env: any, req: any, url: URL, body: any, who: any, ctx: any) {
  const db = env.DB;
  if (url.pathname.endsWith('/push')) { // this phone's Firebase token, so calls ring it with the app closed
    if (!who.uid) return json({ error: 'Sign in with your own account to receive calls.' }, 403);
    if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
    if (body?.off) { await dropToken(db, who, body?.token); return json({ ok: true }); } // signing out of this phone
    return (await saveToken(db, who, body?.token, body?.platform)) ? json({ ok: true }) : json({ error: 'Bad push token' }, 400);
  }
  if (url.pathname.endsWith('/config')) {
    const ice: any[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
    // A relay (TURN) is what makes calls work between phones on mobile data and strict office networks.
    // Cloudflare's own TURN service (free allowance): secrets TURN_KEY_ID + TURN_KEY_API_TOKEN. Or any TURN server: TURN_URLS etc.
    const relay = await cloudflareTurn(env).catch(() => null);
    if (relay) ice.push(...relay);
    if (env.TURN_URLS) ice.push({ urls: env.TURN_URLS.split(','), username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL });
    return json({ iceServers: ice, relay: !!(relay || env.TURN_URLS), push: callSetup(env).push });
  }
  if (!who.uid) return json({ error: 'Sign in with your own account to make calls.' }, 403);
  if (req.method === 'POST') {
    const type = String(body.type || '');
    if (!['ring', 'offer', 'answer', 'hangup', 'decline', 'busy', 'ice', 'reoffer', 'reanswer'].includes(type) || !body.to || !body.callId) return json({ error: 'Bad call message' }, 400);
    const data = body.data ? JSON.stringify(body.data).slice(0, 60000) : null;
    await db.prepare('INSERT INTO rtc (tenant, to_uid, from_uid, from_name, type, call_id, data, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
      .bind(who.tenant, String(body.to), who.uid, who.name || '', type, String(body.callId).slice(0, 60), data, Date.now()).run();
    if (type === 'ring') { // wake the callee's phones too: an app that is closed or asleep has no live line
      const pushed = pushRing(env, db, { tenant: who.tenant, to: body.to, callId: String(body.callId).slice(0, 60), fromName: who.name }).catch((e) => { console.log('call push failed', e.message); return 0; });
      if (ctx?.waitUntil) ctx.waitUntil(pushed);
      const phones = await db.prepare('SELECT COUNT(*) n FROM push_tokens WHERE tenant = ?1 AND uid = ?2').bind(who.tenant, String(body.to)).first('n').catch(() => 0);
      return json({ ok: true, push: callSetup(env).push && phones > 0 });
    }
    return json({ ok: true });
  }
  // GET: messages for me since an id (kept 2 minutes)
  const since = Number(url.searchParams.get('since')) || 0;
  const { results } = await db.prepare('SELECT id, from_uid, from_name, type, call_id, data, at FROM rtc WHERE tenant = ?1 AND to_uid = ?2 AND id > ?3 AND at > ?4 ORDER BY id LIMIT 50')
    .bind(who.tenant, who.uid, since, Date.now() - 120000).all();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM rtc WHERE at < ?1').bind(Date.now() - 600000).run();
  const last = since || (await db.prepare('SELECT MAX(id) m FROM rtc').first('m')) || 0;
  return json({ messages: results.map((r: any) => ({ ...r, data: r.data ? JSON.parse(r.data) : null })), last: results.at(-1)?.id ?? last });
}

// ---------- AI (Cloudflare Workers AI, open models): prescription reading & drug quizzes ----------
// Mistral Small 3.1 (open source, Apache-2.0): reads images (typed & handwritten text) and writes well
const VISION = '@cf/mistralai/mistral-small-3.1-24b-instruct';
const TEXT = VISION;
// invoices: two different open models read each page independently and are cross-checked (see /api/ai/invoice)
const INVOICE_MODELS = [VISION, '@cf/meta/llama-4-scout-17b-16e-instruct'];
async function ai(env: any, path: string, body: any, who: any) {
  if (!env.AI) return json({ error: 'AI is not set up on this cloud.' }, 503);
  const lic = JSON.parse(who.tenantRow.features || '{}');
  if (lic.ai === false) return json({ error: 'AI features are switched off for this pharmacy.' }, 403);
  // 2026-11 audit: AI costs the cloud's allowance on every call (an invoice page runs two models), and any signed-in
  // pass could call it without limit: now an hourly allowance per pharmacy, and the permission of the screen using it
  const need = { '/api/ai/prescription': ['pos.sell', 'prescriptions'], '/api/ai/invoice': ['stock.receive', 'purchases.edit'], '/api/ai/names': ['medicines.manage'] }[path];
  if (need && !(await anyPerm(env, who, need))) return json({ error: need.includes('stock.receive') ? 'Only staff who receive stock can read invoices.' : 'Only staff who sell or dispense can read prescriptions.' }, 403);
  const quota = Number(env.AI_PER_HOUR) || 400;
  if (!(await takeHourly(env, '__ai__:' + who.tenant, quota))) return json({ error: 'The AI has been used a lot in the last hour at this pharmacy. Try again a little later.' }, 429);
  if (path === '/api/ai/prescription') {
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(body.image || ''));
    if (!m || m[2].length > 2_000_000) return json({ error: 'Send a JPG or PNG photo under 1.5 MB.' }, 400);
    const prompt = 'You are helping a pharmacist in Uganda read a medical prescription (typed or handwritten). Read every medicine on it. ' +
      'Reply with ONLY this JSON, no other text: {"patient":"","prescriber":"","facility":"","date":"","diagnosis":"","medicines":[{"name":"","strength":"","form":"","dose":"","frequency":"","duration":"","quantity":"","unclear":false}],"notes":""}. ' +
      'Use generic or brand names exactly as written; expand common abbreviations (tds = three times a day, bd = twice a day, od = once a day, prn = when needed, stat = immediately). Set "unclear": true for anything hard to read. Leave unknown fields empty.';
    // Claude reads handwriting best (worker/claude-reader.ts); the open model when it isn't set up or can't answer
    const text = textLayer(body.text);
    let parsed = null, model = VISION;
    if (claudeOn(env, lic)) {
      try { parsed = firstJson(await claudeRead(env, { prompt, image: body.image, text, maxTokens: 4000 })); model = CLAUDE_MODEL; }
      catch { parsed = null; }
    }
    if (!parsed) {
      const out = await runAi(env, VISION, { messages: [{ role: 'user', content: [{ type: 'text', text: withTextLayer(prompt, text) }, { type: 'image_url', image_url: { url: body.image } }] }], max_tokens: 900, temperature: 0.1 });
      // 1 Dec 2026 audit: an answer with no JSON in it is a clear "try again" (502), not a crash (500)
      try { parsed = firstJson(out.response); } catch { return json({ error: 'The AI answer could not be read. Try again.' }, 502); }
    }
    parsed.medicines = (Array.isArray(parsed.medicines) ? parsed.medicines : []).filter((x: any) => x && x.name).slice(0, 15);
    return json({ ...parsed, model });
  }
  if (path === '/api/ai/invoice') {
    // one page of a supplier's invoice / delivery note (PDF pages are turned into images on the device). Two models
    // read it independently; the lines are cross-checked (worker/invoiceread.ts): where the readings agree the line is
    // confident, where they disagree, don't add up or only one saw a line, it is flagged for the person to check.
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(body.image || ''));
    if (!m || m[2].length > 2_800_000) return json({ error: 'Send a JPG or PNG image under 2 MB.' }, 400);
    // With Claude set up (worker/claude-reader.ts) it is the first reading and Mistral the second; else the two open
    // models. A digital PDF's own text layer (sent by the device) goes to both readers with the image.
    const text = textLayer(body.text), prompt = withTextLayer(INVOICE_PROMPT, text);
    const models = claudeOn(env, lic) ? [CLAUDE_MODEL, VISION] : INVOICE_MODELS;
    const readWith = async (model: string) => {
      if (model === CLAUDE_MODEL) return cleanInvoice(firstJson(await claudeRead(env, { prompt: INVOICE_PROMPT, image: body.image, text, maxTokens: 12000 })));
      const out = await runAi(env, model, { messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: body.image } }] }], max_tokens: 3000, temperature: 0.1 });
      return cleanInvoice(firstJson(out.response ?? out));
    };
    const [a, b] = await Promise.allSettled([readWith(models[0]), readWith(models[1])]);
    const first = a.status === 'fulfilled' ? a.value : b.status === 'fulfilled' ? b.value : null;
    if (!first) throw new Error('The invoice could not be read. Try again in a moment.');
    const second = a.status === 'fulfilled' && b.status === 'fulfilled' ? b.value : null;
    const r = finishInvoice(first, second);
    return json({ ...r, models: models.filter((x, i) => [a, b][i].status === 'fulfilled') });
  }
  if (path === '/api/ai/names') {
    // consistent medicine names (the owner's request, 2026-11-20): SUGGESTIONS only, never saved here; the app shows
    // each one for a person to tick and approve (components/NameCheck.jsx). A suggestion that changes a number
    // (strength, pack) or turns the name into another medicine is dropped (src/medname.ts safeRename).
    const items = (Array.isArray(body.items) ? body.items : []).filter((x: any) => x && x.id && x.name).slice(0, 60)
      .map((x: any) => ({ id: String(x.id).slice(0, 60), name: String(x.name).slice(0, 120), generic: String(x.generic || '').slice(0, 120), form: String(x.form || '').slice(0, 40) }));
    if (!items.length) return json({ suggestions: [] });
    const prompt = 'You tidy the medicine list of a pharmacy in Uganda so every name follows one consistent style: "Brand or generic name, strength, form, pack", ' +
      'e.g. "Paracetamol 500mg Tablets", "Amoxil 250mg/5ml Suspension 100ml", "Coartem 80/480 Tablets 6x30". Rules: Title Case words (keep short codes like DS, SR, ORS, AL in capitals); ' +
      'strengths joined and lower case (500mg, 5ml, 1g); form words written out (Tablets, Capsules, Syrup, Suspension, Injection, Cream, Ointment); fix obvious spelling mistakes of well-known medicines. ' +
      'NEVER change, add or remove a number, a strength or the medicine itself; never merge two items. If a name is already fine, leave it out. ' +
      'Reply with ONLY a JSON array, no other text: [{"id":"","name":"the suggested name","why":"a few words"}].\n' + JSON.stringify(items);
    const out = await runAi(env, TEXT, { messages: [{ role: 'user', content: prompt }], max_tokens: 2500, temperature: 0.1 });
    const byId = new Map<any, any>(items.map((x: any) => [x.id, x]));
    let list;
    try { list = firstJson(out.response ?? out, '['); } catch { list = []; }
    const suggestions = (Array.isArray(list) ? list : []).map((x) => ({ id: String(x?.id || ''), name: String(x?.name || '').replace(/\s+/g, ' ').trim().slice(0, 120), why: String(x?.why || '').slice(0, 120) }))
      .filter((x: any) => byId.has(x.id) && safeRename(byId.get(x.id).name, x.name));
    return json({ suggestions, model: TEXT });
  }
  if (path === '/api/ai/quiz') {
    const drugs = (Array.isArray(body.drugs) ? body.drugs : []).map((d: any) => String(d).slice(0, 60)).filter(Boolean).slice(0, 10);
    if (drugs.length < 2) return json({ error: 'Need at least two medicines.' }, 400);
    const n = Math.min(10, Math.max(3, Number(body.count) || 8));
    const prompt = `Write ${n} multiple-choice questions to train pharmacy staff in Uganda about these medicines: ${drugs.join(', ')}. ` +
      'Cover what each is used for, important side effects, key counselling points, and common interactions or cautions. Use accurate, standard pharmacology (WHO / BNF level). ' +
      'Reply with ONLY a JSON array, no other text: [{"q":"question","options":["A","B","C","D"],"answer":0,"explain":"one short sentence why"}]. "answer" is the index (0-3) of the correct option. Each question has exactly 4 options and only one correct answer.';
    const out = await runAi(env, TEXT, { messages: [{ role: 'system', content: 'You are a careful clinical pharmacist and educator.' }, { role: 'user', content: prompt }], max_tokens: 2200, temperature: 0.4 });
    let qs; try { qs = firstJson(out.response, '['); } catch { qs = []; } // no JSON in the answer: the 502 below
    qs = qs.filter((x: any) => x && x.q && Array.isArray(x.options) && x.options.length === 4 && x.answer >= 0 && x.answer < 4).slice(0, n);
    if (!qs.length) return json({ error: 'The AI did not produce a usable quiz. Try again.' }, 502);
    return json({ questions: qs, model: TEXT });
  }
  // the copilot (till commands, owner questions, device diagnosis) and vision (invoice / prescription) routes
  const r = await aiRoutes(env, path, body, (perm: any) => (who.viaKey ? true : roleCan(env, who.tenant, who.role, perm)), json, { claude: claudeOn(env, lic) });
  if (r) return r;
  // the idle screen's AI cards and pictures (any signed-in person: the screen shows on every till)
  const idle = await idleRoutes(env, path, body, json);
  if (idle) return idle;
  return json({ error: 'Not found' }, 404);
}

// ---------- health alerts (WHO Disease Outbreak News) ----------
const NEAR = /uganda|kenya|tanzania|rwanda|burundi|south sudan|congo|ethiopia|somalia|africa/i;
async function healthAlerts() {
  const cache = typeof caches !== 'undefined' ? caches.default : null; // Cloudflare's cache (absent on a hub)
  const key = new Request('https://rxpos.cache/health-alerts-v1');
  const hit = cache && (await cache.match(key).catch(() => null));
  if (hit) return hit;
  let r;
  try { r = await fetch('https://www.who.int/api/news/diseaseoutbreaknews?sf_culture=en&$orderby=PublicationDateAndTime%20desc&$top=12&$select=Title,PublicationDateAndTime,UrlName', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); } catch { r = null; }
  if (!r?.ok) return json({ error: 'WHO alerts are unavailable right now', items: [] }, 502);
  const items = ((await r.json()).value || []).map((x: any) => ({ title: x.Title, date: String(x.PublicationDateAndTime).slice(0, 10), url: 'https://www.who.int/emergencies/disease-outbreak-news/item/' + x.UrlName, near: NEAR.test(x.Title) }));
  const res = new Response(JSON.stringify({ source: 'World Health Organization – Disease Outbreak News', items }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=10800', ...cors } });
  if (cache) await cache.put(key, res.clone()).catch(() => {});
  return res;
}

// ---------- calendar feed (subscribe in Google Calendar, Outlook or the phone's calendar) ----------
async function calendarSig(env: any, tenant: string) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), te.encode('calendar:' + tenant));
  return b64url(sig).slice(0, 24);
}
const icsText = (s: string) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (d: string) => d.replace(/-/g, '');
const addDays = (date: string | number | Date, n: number) => new Date(new Date(date).getTime() + n * 864e5).toISOString().slice(0, 10);

async function calendarFeed(env: any, tenant: string) {
  const db = env.DB;
  const t = await tenantById(env, tenant);
  const rows = async (table: string) => (await db.prepare('SELECT rec FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0').bind(tenant, table).all()).results.map((r: any) => JSON.parse(r.rec)).filter(Boolean);
  const today = new Date().toISOString().slice(0, 10);
  const horizon = addDays(today, 365);
  const ev = [];
  for (const e of await rows('events')) if (e.date) ev.push({ uid: 'ev-' + e.id, date: e.date, time: e.time, end: e.endTime, title: e.title, notes: e.notes, repeat: ['daily', 'weekly', 'monthly', 'yearly'].includes(e.repeat) ? e.repeat : '' });
  const customers = new Map<any, any>((await rows('customers')).map((c: any) => [c.id, c.name]));
  // 2026-11 audit: a pharmacy can choose initials and no medicines in the feed (it lives in phones' calendars)
  const privateFeed = !!JSON.parse(t?.secrets || '{}').calendarPrivate;
  const initials = (n: unknown) => String(n || '').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + '.').join(' ') || 'patient';
  for (const p of await rows('prescriptions')) {
    if (!p.refillDays || p.status !== 'Dispensed') continue;
    const due = addDays(p.dispensedOn || p.date, Number(p.refillDays));
    const who = customers.get(p.customerId);
    if (due >= addDays(today, -30) && due <= horizon) ev.push({ uid: 'rx-' + p.id + '-' + due, date: due, title: `Refill due: ${privateFeed ? initials(who) : who || 'patient'}`, notes: privateFeed ? '' : p.medications });
  }
  // Expiring stock (only batches that still have stock)
  const { results: stock } = await db.prepare("SELECT json_extract(rec, '$.batchId') b, SUM(json_extract(rec, '$.qty')) q FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 GROUP BY b HAVING q > 0").bind(tenant).all();
  const inStock = new Map<any, any>(stock.map((s: any) => [s.b, s.q]));
  const batches = (await rows('batches')).filter((b: any) => b.expiry && b.expiry <= addDays(today, 180) && b.expiry >= addDays(today, -7) && inStock.get(b.id) > 0);
  if (batches.length) {
    const ids = [...new Set<any>(batches.map((b: any) => b.productId))];
    const names = new Map<any, any>();
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const { results } = await db.prepare(`SELECT id, json_extract(rec, '$.name') name FROM records WHERE tenant = ?1 AND t = 'products' AND id IN (${chunk.map((_, j) => '?' + (j + 2)).join(',')})`).bind(tenant, ...chunk).all();
      for (const r of results) names.set(r.id, r.name);
    }
    for (const id of ids) if (!names.has(id) && /^cat-\d+$/.test(id)) names.set(id, CATALOG.rows[Number(id.slice(4)) - 1]?.[0]); // built-in catalog
    for (const b of batches) ev.push({ uid: 'exp-' + b.id, date: b.expiry, title: `Expires: ${names.get(b.productId) || 'medicine'} (batch ${b.batch}, ${inStock.get(b.id)} left)` });
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RxPOS//Pharmacy calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText((t?.name || 'Pharmacy') + ' · RxPOS')}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const e of ev) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@rxpos`, `DTSTAMP:${stamp}`);
    if (e.time && !/^\d{2}:\d{2}$/.test(e.time)) e.time = ''; // only a clock time goes into DTSTART (2026-11 audit)
    if (e.end && !/^\d{2}:\d{2}$/.test(e.end)) e.end = '';
    if (e.time) {
      const start = icsDate(e.date) + 'T' + e.time.replace(':', '') + '00';
      const endT = e.end && e.end > e.time ? e.end : `${String(Math.min(23, Number(e.time.slice(0, 2)) + 1)).padStart(2, '0')}${e.time.slice(2)}`;
      lines.push(`DTSTART:${start}`, `DTEND:${icsDate(e.date)}T${endT.replace(':', '')}00`);
    } else lines.push(`DTSTART;VALUE=DATE:${icsDate(e.date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(e.date, 1))}`);
    if (e.repeat) lines.push(`RRULE:FREQ=${e.repeat.toUpperCase()}`);
    lines.push(`SUMMARY:${icsText(e.title)}`);
    if (e.notes) lines.push(`DESCRIPTION:${icsText(e.notes)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return new Response(lines.join('\r\n'), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'max-age=900', ...cors } });
}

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
      ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); await pruneSignInTables(e.DB); await pruneUploads(e.DB); })().then(() => console.log('sign-in tables and unfinished uploads pruned')).catch((e) => console.log('prune failed', e.message)));
      ctx.waitUntil(pruneSnapshots(withDatabase(env), epochOf).then((n) => console.log('ready-made downloads pruned', n)).catch((e) => console.log('snapshot prune failed', e.message)));
      ctx.waitUntil(pruneWindows(withDatabase(env), epochOf).then((n) => console.log('kept brought-forward figures pruned', n)).catch((e) => console.log('window prune failed', e.message)));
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
      ctx.waitUntil(uptimeCheck(withDatabase(env), { sync }).then((r) => console.log('uptime', JSON.stringify(r))).catch((e) => console.log('uptime check failed', e.message)));
      ctx.waitUntil(watchdog(withDatabase(env)).then((r) => console.log('watchdog', JSON.stringify(r))).catch((e) => console.log('watchdog failed', e.message)));
      // Mobile Money requests still pending: ask the networks (worker/payments.ts), so no payment waits on a till
      ctx.waitUntil((async () => { const e = withDatabase(env); await ensureSchema(e.DB); return reconcilePayments(e.DB, payDeps(e)); })().then((r) => console.log('payments reconciled', JSON.stringify(r))).catch((e) => console.log('payment reconciliation failed', e.message)));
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
    // Public: the new (Flutter) apps' update files in the APPS bucket (R2): flutter-windows.json / flutter-android.json
    // ({ build, label, file, size, sha256 }) and the installers they name. Read only; uploaded by flutter-apps.yml.
    if (path.startsWith('/api/app/') && (req.method === 'GET' || req.method === 'HEAD')) return await appFile(rawEnv, path.slice(9), req.method);
    try {
      env = withDatabase(rawEnv);
      await ensureSchema(env.DB);
      await ensureMainTenant(env);
      if (path === '/api/health') {
        // signing: whether sign-in passes can be issued (TOKEN_SECRET / SYNC_KEY long enough); the deploy check needs it
        let signing = true;
        try { tokenSecret(env); } catch { signing = false; }
        // 2026-11 audit: which secret signs the passes. "sync-key" means TOKEN_SECRET is not set and the main pharmacy's
        // sync key signs them: whoever holds that key could make a pass for anyone. It tells only which, never the value.
        const tokenSecretSource = !signing ? 'none' : (env.TOKEN_SECRET || '').length >= 32 ? 'dedicated' : 'sync-key';
        return json({ ok: signing, app: 'rxpos-cloud', configured: (env.SYNC_KEY || '').length >= 12, signing, tokenSecret: tokenSecretSource, multiPharmacy: true, version: 5, calls: callSetup(env), database: env.DB_BACKEND === 'turso' ? 'turso' : 'd1' });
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
      if (fm && req.method === 'GET') return await downloadFile(env, fm[1], fm[2], fm[3]);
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
      const body = req.method === 'POST' ? await req.json().catch(() => null) : null;
      if (req.method === 'POST' && !body) return json({ error: 'Bad request' }, 400);
      if (path === '/api/login' && req.method === 'POST') return await login(env, body, clientIp(req));
      if (path === '/api/token/refresh' && req.method === 'POST') return await renewSignIn(env, req, body);
      if (path === '/api/password/forgot' && req.method === 'POST') return await forgotPassword(env, body, clientIp(req));
      if (path === '/api/password/reset' && req.method === 'POST') return await resetPassword(env, body);
      if (path === '/api/contact' && req.method === 'POST') return await contactRequest(env, body, clientIp(req));
      // public: the RxPOS provider's support phone, email and hours for the app's Get help sheet (no pharmacy data)
      if (path === '/api/support' && req.method === 'GET') return json({ support: await readSupport(env.DB) });
      if (path === '/api/google-client') { const c = await getConfig(env.DB); return json({ clientId: c.google_client_id || null }); }
      if (path === '/api/password/google' && req.method === 'POST') return await resetWithGoogle(env, body);
      if (path.startsWith('/api/owner/')) return await owner(env, req, url, body);
      if (path.startsWith('/api/owner-auth/')) return await ownerAuthRoutes(env, req, url, body || {}, { json, safeEqual });

      const who: any = await authenticate(req, env);
      if (!who) return json({ error: 'Not signed in (wrong sync key or expired sign-in)' }, 401);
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
      if (path === '/api/config') return json({ tenant: who.tenant, slug: who.tenantRow.slug || who.tenant, pharmacy: who.tenantRow.name, mtn: mtn.enabled(penv), airtel: airtel.enabled(penv), sms: !!(penv.AT_USERNAME && penv.AT_API_KEY), email: !!(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL), mtnEnv: penv.MTN_ENV || 'sandbox', airtelEnv: penv.AIRTEL_ENV || 'uat', role: who.role });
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
        return json({ url: `${url.origin}/api/calendar/${who.tenant}/${secrets.calendarKey || (await calendarSig(env, who.tenant))}.ics`, replaceable: true, private: !!secrets.calendarPrivate });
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
    }
  },
};
