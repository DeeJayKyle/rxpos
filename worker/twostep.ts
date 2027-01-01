// Two-step sign-in with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…): standard
// time-based 6-digit codes (TOTP, RFC 6238, SHA-1, 30 s). The secret lives only in the cloud's `twofa` table, never
// in the synced records, so a staff device can't read anyone's secret. A code is accepted once (no replay).

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32encode(bytes: Uint8Array) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function b32decode(s: any) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const c of clean) { value = (value << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}

/** The 6-digit code for a secret at a 30-second step */
export async function totpAt(secret: any, step: number) {
  const key = await crypto.subtle.importKey('raw', b32decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new ArrayBuffer(8);
  new DataView(msg).setUint32(0, Math.floor(step / 2 ** 32)); new DataView(msg).setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
/** The step the code matches (the current one or one either side, for clocks a little off), newer than `after`; else -1 */
export async function totpCheck(secret: any, code: any, after = 0, now = Date.now()) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6 || !secret) return -1;
  const step = Math.floor(now / 30000);
  for (const s of [step, step - 1, step + 1]) if (s > after && (await totpAt(secret, s)) === c) return s;
  return -1;
}

export const twoStepDdl = 'CREATE TABLE twofa (tenant TEXT NOT NULL, uid TEXT NOT NULL, secret TEXT, pending TEXT, enabled INTEGER NOT NULL DEFAULT 0, last_step INTEGER NOT NULL DEFAULT 0, recovery TEXT, PRIMARY KEY (tenant, uid))';

// ---------- recovery codes (2026-11 audit) ----------
// Ten one-time codes given when two-step sign-in is switched on (and on request): each signs in once instead of the
// app's code, so a lost phone doesn't always need an administrator. Only their SHA-256 is kept (column `recovery`, a
// JSON list); a code is 10 letters/digits from an alphabet without look-alikes, shown as XXXXX-XXXXX (about 50 bits:
// guessing is hopeless at five tries before the sign-in lock).
const RC_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const normRc = (c: any) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const rcHash = async (tenant: any, uid: any, code: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`rc:${tenant}:${uid}:${normRc(code)}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const recoveryHash = rcHash; // the owner's own codes are kept the same way (worker/owner-auth.ts)
/** → { codes (to show once), hashes (to keep) } */
export async function newRecoveryCodes(tenant: any, uid: any, n = 10) {
  const codes = [];
  for (let i = 0; i < n; i++) {
    const r = crypto.getRandomValues(new Uint8Array(10));
    const c = [...r].map((b) => RC_ALPHABET[b % RC_ALPHABET.length]).join('');
    codes.push(c.slice(0, 5) + '-' + c.slice(5));
  }
  return { codes, hashes: await Promise.all(codes.map((c) => rcHash(tenant, uid, c))) };
}
/** Is this a recovery code (not a 6-digit app code)? */
export const looksLikeRecovery = (code: any) => normRc(code).length === 10;
/** If `code` is one of the person's unused recovery codes, use it up and return true */
export async function useRecoveryCode(env: any, tenant: any, uid: any, row: any, code: any) {
  let list;
  try { list = JSON.parse(row?.recovery || '[]'); } catch { list = []; }
  const h = await rcHash(tenant, uid, code);
  if (!list.includes(h)) return false;
  // the WHERE makes it single-use even if two sign-ins race with the same code
  const r = await env.DB.prepare('UPDATE twofa SET recovery = ?3 WHERE tenant = ?1 AND uid = ?2 AND recovery = ?4').bind(tenant, uid, JSON.stringify(list.filter((x: string) => x !== h)), row.recovery).run();
  return (r.meta?.changes || 0) > 0;
}
const recoveryLeft = (row: any) => { try { return JSON.parse(row?.recovery || '[]').length; } catch { return 0; } };
export const twoStepOf = (env: any, tenant: any, uid: any) => env.DB.prepare('SELECT * FROM twofa WHERE tenant = ?1 AND uid = ?2').bind(tenant, uid).first();
export const markUsed = (env: any, tenant: any, uid: any, step: number) => env.DB.prepare('UPDATE twofa SET last_step = ?3 WHERE tenant = ?1 AND uid = ?2').bind(tenant, uid, step).run();

/**
 * /api/2fa…  (signed-in staff; `who` from the sign-in token)
 *   GET  /api/2fa              → { enabled }                    this person
 *   POST /api/2fa/setup        → { secret, uri }                start: a new secret to scan (not active yet)
 *   POST /api/2fa/enable {code}  → { enabled: true }            the first code from the app switches it on
 *   POST /api/2fa/disable {code} → { enabled: false }           a current code switches it off
 *   GET  /api/2fa/users        → { enabled: [uid…] }            administrators: who has it on
 *   POST /api/2fa/reset {uid}  → { ok }                         administrators: a staff member lost their phone
 * The person's user record carries `twoFactor: true/false` so devices know a code is needed (no secret in it).
 */
export async function twoStepRoutes(env: any, req: any, path: string, body: any, who: any, { json, roleCan, existingRec, serverWriteMany, audit }: any) {
  if (!who.uid) return json({ error: 'Sign in with your own account to use two-step sign-in' }, 403);
  const db = env.DB, tenant = who.tenant;
  const flag = async (uid: string, on: boolean) => {
    const u = await existingRec(db, tenant, 'users', uid);
    if (u && !!u.twoFactor !== on) await serverWriteMany(env, tenant, [{ t: 'users', id: uid, rec: { ...u, twoFactor: on } }, audit(on ? 'Two-step sign-in switched on' : 'Two-step sign-in switched off', u.name)]);
  };
  const row = await twoStepOf(env, tenant, who.uid);
  if (path === '/api/2fa' && req.method === 'GET') return json({ enabled: !!row?.enabled, recoveryLeft: row?.enabled ? recoveryLeft(row) : 0 });
  if (path === '/api/2fa/setup' && req.method === 'POST') {
    if (row?.enabled) return json({ error: 'Two-step sign-in is already on. Switch it off first to move it to a new phone.' }, 409);
    const secret = b32encode(crypto.getRandomValues(new Uint8Array(20)));
    await db.prepare('INSERT INTO twofa (tenant, uid, pending) VALUES (?1, ?2, ?3) ON CONFLICT(tenant, uid) DO UPDATE SET pending = ?3').bind(tenant, who.uid, secret).run();
    const u = await existingRec(db, tenant, 'users', who.uid);
    const label = 'RxPOS:' + encodeURIComponent(u?.email || who.name || 'staff'); // issuer, literal colon, account (the most compatible form)
    return json({ secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=RxPOS&digits=6&period=30` });
  }
  if (path === '/api/2fa/enable' && req.method === 'POST') {
    const step = await totpCheck(row?.pending, body?.code);
    if (step < 0) return json({ error: 'That code is not right. Check the time on the phone is correct and type the newest code.' }, 400);
    const rc = await newRecoveryCodes(tenant, who.uid);
    await db.prepare('UPDATE twofa SET secret = pending, pending = NULL, enabled = 1, last_step = ?3, recovery = ?4 WHERE tenant = ?1 AND uid = ?2').bind(tenant, who.uid, step, JSON.stringify(rc.hashes)).run();
    await flag(who.uid, true);
    return json({ enabled: true, recovery: rc.codes });
  }
  // a new set of recovery codes (the old ones stop working), with a current code from the app
  if (path === '/api/2fa/recovery' && req.method === 'POST') {
    if (!row?.enabled) return json({ error: 'Two-step sign-in is off.' }, 400);
    const step = await totpCheck(row.secret, body?.code, row.last_step);
    if (step < 0) return json({ error: 'That code is not right.' }, 400);
    const rc = await newRecoveryCodes(tenant, who.uid);
    await db.prepare('UPDATE twofa SET recovery = ?3, last_step = ?4 WHERE tenant = ?1 AND uid = ?2').bind(tenant, who.uid, JSON.stringify(rc.hashes), step).run();
    await serverWriteMany(env, tenant, [audit('New two-step recovery codes made', who.name || '')]);
    return json({ recovery: rc.codes });
  }
  if (path === '/api/2fa/disable' && req.method === 'POST') {
    if (!row?.enabled) return json({ enabled: false });
    const step = await totpCheck(row.secret, body?.code, row.last_step);
    if (step < 0) return json({ error: 'That code is not right.' }, 400);
    await db.prepare('DELETE FROM twofa WHERE tenant = ?1 AND uid = ?2').bind(tenant, who.uid).run();
    await flag(who.uid, false);
    return json({ enabled: false });
  }
  if (path === '/api/2fa/users' || path === '/api/2fa/reset') {
    if (!(await roleCan(env, tenant, who.role, 'users.manage'))) return json({ error: 'Only administrators' }, 403);
    if (path === '/api/2fa/users') return json({ enabled: (await db.prepare('SELECT uid FROM twofa WHERE tenant = ?1 AND enabled = 1').bind(tenant).all()).results.map((r: any) => r.uid) });
    if (req.method !== 'POST' || !body?.uid) return json({ error: 'Bad request' }, 400);
    const uid = String(body.uid);
    const target = await existingRec(db, tenant, 'users', uid);
    if (!target) return json({ error: 'No such staff member' }, 404);
    // 2026-11 audit: anyone with "Manage users" (a manager, by default) could switch off an ADMINISTRATOR's two-step
    // sign-in, the protection that matters most. Only an administrator may, as for every other change to an
    // administrator's account (worker/index.ts adminChangeRefused); the RxPOS owner can from the owner console.
    if (target.role === 'admin' && who.role !== 'admin') return json({ error: 'Only an administrator (or your RxPOS provider) can reset an administrator\'s two-step sign-in.' }, 403);
    await db.prepare('DELETE FROM twofa WHERE tenant = ?1 AND uid = ?2').bind(tenant, uid).run();
    if (target.twoFactor) await flag(uid, false);
    await serverWriteMany(env, tenant, [audit('Two-step sign-in reset', `${target.name || uid} · by ${who.name || 'an administrator'}`)]);
    return json({ ok: true });
  }
  return json({ error: 'Not found' }, 404);
}
