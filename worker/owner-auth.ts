// Owner (RxPOS vendor) account for the owner console:
//  • the owner's own password (changeable), checked with PBKDF2 and a lockout after 5 wrong tries
//  • "Sign in with Google" (Gmail) and "Sign in with GitHub" to get back in when the password is forgotten
//  • the OWNER_KEY secret still works as the emergency master key
// A successful sign-in returns a 12-hour owner session token ("o.<payload>.<signature>").
// Settings live in the owner_config table: pw, email, google_email, google_client_id, github_login, github_client_id, github_client_secret.
// "email" lets the owner sign in on the main page (rxposug.com) with that email + the owner password.

import { verify, hashNew, upgrade, FLOOR } from './passwords.ts';
import { b32encode, totpCheck, newRecoveryCodes, recoveryHash, looksLikeRecovery } from './twostep.ts';
import { ownerLog } from './ownerlog.ts';

const te = new TextEncoder();
const b64url = (buf: any) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const SESSION_HOURS = 12;
const MAX_FAILS = 5, LOCK_MINUTES = 15;

const key = (env: any) => crypto.subtle.importKey('raw', te.encode('owner-session:' + env.OWNER_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
async function sign(env: any, payload: any) {
  const body = b64url(te.encode(JSON.stringify(payload)));
  return body + '.' + b64url(await crypto.subtle.sign('HMAC', await key(env), te.encode(body)));
}
async function unsign(env: any, token: any) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  if (!(await crypto.subtle.verify('HMAC', await key(env), fromB64url(sig), te.encode(body)))) return null;
  const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
  return p.exp > Date.now() ? p : null;
}
export const ownerSession = async (env: any, via: string) => 'o.' + (await sign(env, { kind: 'owner', via, exp: Date.now() + SESSION_HOURS * 3600e3 }));

// Two-step sign-in for the owner (1.59). When it is on, the password, Google and GitHub give only a half pass ("h.…",
// 10 minutes) that opens nothing: POST /api/owner-auth/code swaps it and the 6-digit code (or a recovery code, once)
// for the 12-hour session. The master key never asks for a code: it is the way back in when the phone is lost.
const HALF_MINUTES = 10;
/** What a right password (or Google / GitHub) gives: the session, or with two-step sign-in on, the half pass */
async function signedIn(env: any, cfg: any, via: string, ip: any) {
  if (cfg.totp) return 'h.' + (await sign(env, { kind: 'owner-half', via, exp: Date.now() + HALF_MINUTES * 60000 }));
  await ownerLog(env, { action: 'Signed in', via, ip });
  return ownerSession(env, via);
}

/** How this bearer token signed in ('master key', 'password', 'google', 'github'), or '' when it is not the owner's */
export async function ownerVia(env: any, bearer: string, safeEqual: any): Promise<string> {
  if (!env.OWNER_KEY || env.OWNER_KEY.length < 20) return '';
  if (safeEqual(bearer, env.OWNER_KEY)) return 'master key';
  if (!bearer.startsWith('o.')) return '';
  const p = await unsign(env, bearer.slice(2)).catch(() => null);
  return p?.kind === 'owner' ? p.via || 'password' : '';
}
/** Is this bearer token the master key or a valid owner session? */
export const isOwner = async (env: any, bearer: string, safeEqual: any) => !!(await ownerVia(env, bearer, safeEqual));

// ---------- settings ----------
export async function getConfig(db: any) {
  const { results } = await db.prepare('SELECT k, v FROM owner_config').all();
  return Object.fromEntries(results.map((r: any) => [r.k, r.v]));
}
const setConfig = (db: any, entries: any) => db.batch(Object.entries(entries).map(([k, v]) => (v == null || v === ''
  ? db.prepare('DELETE FROM owner_config WHERE k = ?1').bind(k)
  : db.prepare('INSERT INTO owner_config (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2').bind(k, String(v)))));

/** The owner password (worker/passwords.ts, step 5): constant-time check, and a right password re-hashed to PBKDF2_ITER.
 *  Stored before step 5 as { salt, hash } only: that is PBKDF2 at 100,000 rounds. */
async function checkPassword(env: any, cfg: any, pw: string) {
  if (!cfg.pw) return false;
  const rec = { algo: 'pbkdf2', iter: FLOOR, ...JSON.parse(cfg.pw) };
  if (!(await verify(rec, pw))) return false;
  try {
    const next = await upgrade(rec, pw, env);
    if (next) await setConfig(env.DB, { pw: JSON.stringify(next) });
  } catch (e: any) { console.warn('owner password re-hash skipped:', e.message); }
  return true;
}

/**
 * Main sign-in page: is this the owner's email and password? Doesn't count wrong tries itself (the caller does that
 * only when nothing else matched, so the owner's own staff sign-ins never lock the owner out).
 * → { match: true, token } | { locked: true } | { owner: true } (owner email, wrong password) | null (not the owner's email)
 */
// 2026-11 audit: wrong owner passwords are counted per address (5, then 15 minutes), plus a slower lock for everyone
// after 50 in 15 minutes. Before, one shared counter let anyone lock the owner out with five wrong tries.
const lockKey = (ip: any) => 'owner:' + String(ip || 'noip').slice(0, 64);
const GLOBAL = 'owner:*', GLOBAL_FAILS = 50;
// 2026-11-17 audit: the counters are changed in one statement each (read-then-write let a burst of concurrent tries
// all pass the lock), and a try is reserved before the password is checked, so a burst can't all be checked at once.
const BUMP = `INSERT INTO login_fail (email, n, until) VALUES (?1, 1, 0) ON CONFLICT(email) DO UPDATE SET
  n = CASE WHEN until > 0 AND until <= ?2 THEN 1 ELSE n + 1 END, until = CASE WHEN until > 0 AND until <= ?2 THEN 0 ELSE until END RETURNING n, until`;
const keysOf = (ip: any) => [[lockKey(ip), MAX_FAILS], [GLOBAL, GLOBAL_FAILS]];
const lockAt = (db: any, k: string | number) => db.prepare('UPDATE login_fail SET n = 0, until = ?2 WHERE email = ?1').bind(k, Date.now() + LOCK_MINUTES * 60000).run();
/** Reserve one try → the lock that refuses it ({ until }) or null */
async function ownerReserve(db: any, ip: any) {
  let locked = null;
  for (const [k, max] of keysOf(ip)) {
    const r = await db.prepare(BUMP).bind(k, Date.now()).first();
    if (r.until > Date.now()) locked = locked || r;
    else if (r.n > max) { await lockAt(db, k); locked = locked || { until: Date.now() + LOCK_MINUTES * 60000 }; }
  }
  if (locked) await ownerRelease(db, ip);
  return locked;
}
/** Give a reserved try back (the password was right, or the caller counts it its own way) */
const ownerRelease = (db: any, ip: any) => db.batch(keysOf(ip).map(([k]) => db.prepare('UPDATE login_fail SET n = MAX(n - 1, 0) WHERE email = ?1 AND until = 0').bind(k)));
/** Count a wrong owner password (one statement per counter) → true when this address is now locked */
async function ownerFail(db: any, ip: any) {
  let mine = false;
  for (const [k, max] of keysOf(ip)) {
    const r = await db.prepare(BUMP).bind(k, Date.now()).first();
    if (r.until <= Date.now() && r.n >= max) { await lockAt(db, k); if (k !== GLOBAL) mine = true; }
  }
  return mine;
}

export async function ownerMainLogin(env: any, email: any, password: any, ip: string | undefined) {
  if (!env.OWNER_KEY || env.OWNER_KEY.length < 20) return null;
  const cfg = await getConfig(env.DB);
  if (!cfg.email || !cfg.pw || String(email || '').trim().toLowerCase() !== cfg.email.toLowerCase()) return null;
  if (await ownerReserve(env.DB, ip)) return { locked: true };
  const right = await checkPassword(env, cfg, String(password || ''));
  await ownerRelease(env.DB, ip); // a wrong one is counted by the caller only when no staff account opened either
  if (!right) return { owner: true };
  await env.DB.prepare('DELETE FROM login_fail WHERE email = ?1').bind(lockKey(ip)).run();
  return { match: true, token: await signedIn(env, cfg, 'password', ip) };
}
/** Count a wrong owner password tried on the main page */
export async function ownerMainFail(env: any, ip: string | undefined) { await ownerFail(env.DB, ip); }

// ---------- Google: verify the ID token from "Sign in with Google" ----------
let googleKeys: { exp: any; keys: any; } | null = null;
export async function verifyGoogle(credential: any, clientId: any) {
  const [h, p, s] = String(credential || '').split('.');
  if (!h || !p || !s) throw new Error('Google sign-in failed.');
  const header = JSON.parse(new TextDecoder().decode(fromB64url(h)));
  if (!googleKeys || googleKeys.exp < Date.now()) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    googleKeys = { keys: (await r.json()).keys, exp: Date.now() + 3600e3 };
  }
  const jwk = googleKeys.keys.find((k: any) => k.kid === header.kid);
  if (!jwk) throw new Error('Google sign-in failed (unknown key).');
  const k = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, fromB64url(s), te.encode(h + '.' + p)))) throw new Error('Google sign-in failed (bad signature).');
  const c = JSON.parse(new TextDecoder().decode(fromB64url(p)));
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(c.iss) || c.aud !== clientId || c.exp * 1000 < Date.now()) throw new Error('Google sign-in expired. Try again.');
  if (!c.email_verified) throw new Error('That Google account email is not verified.');
  return String(c.email).toLowerCase();
}

// ---------- two-step sign-in ----------
const codesLeft = (c: any): string[] => { try { return JSON.parse(c.totp_recovery || '[]'); } catch { return []; } };
/** Uses up a code: 'code' (each only once), 'recovery' (one of the ten, then it is gone) or '' when it is wrong */
async function useOwnerCode(db: any, cfg: any, code: any) {
  // each change names the value it replaces, so the same code can't be used twice by two requests at once
  const swap = async (k: string, from: string, to: string) => ((await db.prepare('UPDATE owner_config SET v = ?2 WHERE k = ?1 AND v = ?3').bind(k, to, from).run()).meta?.changes || 0) > 0;
  if (looksLikeRecovery(code)) {
    const left = codesLeft(cfg), h = await recoveryHash('owner', 'owner', code);
    return left.includes(h) && (await swap('totp_recovery', cfg.totp_recovery, JSON.stringify(left.filter((x) => x !== h)))) ? 'recovery' : '';
  }
  const step = await totpCheck(cfg.totp, code, Number(cfg.totp_step) || 0);
  return step > 0 && (await swap('totp_step', String(cfg.totp_step || '0'), String(step))) ? 'code' : '';
}
/** /api/owner/account/two-step { start } | { enable: code } | { disable: code } | { recovery: code } */
async function ownerTwoStep(env: any, cfg: any, body: any, via: string, json: any) {
  const db = env.DB;
  const note = (action: string) => ownerLog(env, { action, via });
  if (body.start) {
    if (cfg.totp) return json({ error: 'Two-step sign-in is already on.' }, 409);
    const secret = b32encode(crypto.getRandomValues(new Uint8Array(20)));
    await setConfig(db, { totp_pending: secret });
    return json({ secret, uri: `otpauth://totp/RxPOS:${encodeURIComponent(cfg.email || 'owner console')}?secret=${secret}&issuer=RxPOS&digits=6&period=30` });
  }
  if (body.enable) {
    const step = await totpCheck(cfg.totp_pending, body.enable);
    if (step < 0) return json({ error: 'That code is not right. Check that the phone\'s time is correct and type the newest code.' }, 400);
    const rc = await newRecoveryCodes('owner', 'owner');
    await setConfig(db, { totp: cfg.totp_pending, totp_pending: null, totp_step: step, totp_recovery: JSON.stringify(rc.hashes) });
    await note('Two-step sign-in switched on');
    return json({ enabled: true, recovery: rc.codes });
  }
  if (!cfg.totp) return json({ error: 'Two-step sign-in is off.' }, 400);
  // signed in with the master key: the phone may be lost, so no code is asked
  const right = via === 'master key' || (await useOwnerCode(db, cfg, body.disable || body.recovery));
  if (!right) return json({ error: 'That code is not right. Type the newest one from the app.' }, 400);
  if (body.recovery) {
    const rc = await newRecoveryCodes('owner', 'owner');
    await setConfig(db, { totp_recovery: JSON.stringify(rc.hashes) });
    await note('New two-step recovery codes made');
    return json({ enabled: true, recovery: rc.codes });
  }
  if (!body.disable) return json({ error: 'Bad request' }, 400);
  await setConfig(db, { totp: null, totp_pending: null, totp_step: null, totp_recovery: null });
  await note('Two-step sign-in switched off');
  return json({ enabled: false });
}

// ---------- routes ----------
/** Public: /api/owner-auth/* (sign in, recovery). */
export async function ownerAuthRoutes(env: any, req: any, url: URL, body: any, { json, safeEqual }: any) {
  const db = env.DB;
  const path = url.pathname.replace('/api/owner-auth', '');
  const publicUrl = (env.PUBLIC_URL || url.origin).replace(/\/+$/, '');
  if (!env.OWNER_KEY || env.OWNER_KEY.length < 20) return json({ error: 'The owner console is not enabled (OWNER_KEY secret missing).' }, 503);
  const cfg = await getConfig(db);

  if (path === '/config' && req.method === 'GET') {
    return json({ password: !!cfg.pw, google: cfg.google_client_id && cfg.google_email ? { clientId: cfg.google_client_id } : null, github: !!(cfg.github_client_id && cfg.github_client_secret && cfg.github_login) });
  }

  if (path === '/login' && req.method === 'POST') {
    const ip = req.headers.get('CF-Connecting-IP') || 'noip';
    const secret = String(body.password || '');
    // The master key (long and random) always works, even during a lock: it is the emergency way back in
    const master = safeEqual(secret, env.OWNER_KEY);
    const fail = master ? null : await ownerReserve(db, ip);
    if (fail) return json({ error: `Too many wrong tries. Try again in ${Math.max(1, Math.ceil((fail.until - Date.now()) / 60000))} minutes, sign in with Google / GitHub, or use the master key.` }, 429);
    let via = null;
    if (master) via = 'master key';
    else if (await checkPassword(env, cfg, secret)) via = 'password';
    if (!master) await ownerRelease(db, ip);
    if (!via) {
      const until = await ownerFail(db, ip);
      if (until) await ownerLog(env, { action: 'Sign-in locked for 15 minutes', details: 'wrong passwords', ip });
      return json({ error: until ? `Too many wrong tries. Locked for ${LOCK_MINUTES} minutes; use Google / GitHub to sign in.` : cfg.pw ? 'Wrong password.' : 'Wrong owner key.' }, until ? 429 : 401);
    }
    await db.prepare('DELETE FROM login_fail WHERE email = ?1').bind(lockKey(ip)).run();
    if (master) { await ownerLog(env, { action: 'Signed in', via, ip }); return json({ token: await ownerSession(env, via), via, mustSetPassword: !cfg.pw }); }
    return json({ token: await signedIn(env, cfg, via, ip), via, mustSetPassword: false });
  }

  // the second step: the half pass and a code. Wrong codes count as wrong passwords do (5, then 15 minutes)
  if (path === '/code' && req.method === 'POST') {
    const ip = req.headers.get('CF-Connecting-IP') || 'noip';
    const half = String(body.token || '').startsWith('h.') ? await unsign(env, String(body.token).slice(2)).catch(() => null) : null;
    if (half?.kind !== 'owner-half') return json({ error: 'That took too long. Sign in again.', again: true }, 401);
    const locked = await ownerReserve(db, ip);
    if (locked) return json({ error: `Too many wrong tries. Try again in ${Math.max(1, Math.ceil((locked.until - Date.now()) / 60000))} minutes, or use the master key.` }, 429);
    const ok = !cfg.totp || (await useOwnerCode(db, cfg, body.code));
    await ownerRelease(db, ip);
    if (!ok) {
      const until = await ownerFail(db, ip);
      if (until) await ownerLog(env, { action: 'Sign-in locked for 15 minutes', details: 'wrong two-step codes', ip });
      return json({ error: until ? `Too many wrong tries. Locked for ${LOCK_MINUTES} minutes.` : 'That code is not right. Type the newest one from the app.' }, until ? 429 : 400);
    }
    await db.prepare('DELETE FROM login_fail WHERE email = ?1').bind(lockKey(ip)).run();
    await ownerLog(env, { action: 'Signed in', details: ok === 'recovery' ? 'with a recovery code' : '', via: half.via, ip });
    return json({ token: await ownerSession(env, half.via), via: half.via });
  }

  if (path === '/google' && req.method === 'POST') {
    if (!cfg.google_client_id || !cfg.google_email) return json({ error: 'Google sign-in is not set up yet.' }, 400);
    try {
      const email = await verifyGoogle(body.credential, cfg.google_client_id);
      if (email !== cfg.google_email.toLowerCase()) return json({ error: `${email} is not the owner's Google account.` }, 403);
      return json({ token: await signedIn(env, cfg, 'google', req.headers.get('CF-Connecting-IP')), via: 'google' });
    } catch (e: any) { return json({ error: e.message }, 401); }
  }

  if (path === '/github/start' && req.method === 'GET') {
    if (!cfg.github_client_id || !cfg.github_login) return Response.redirect(publicUrl + '/#/owner?oerr=' + encodeURIComponent('GitHub sign-in is not set up yet.'), 302);
    const state = await sign(env, { kind: 'gh-state', exp: Date.now() + 10 * 60000, n: crypto.randomUUID() });
    const u = new URL('https://github.com/login/oauth/authorize');
    u.search = new URLSearchParams({ client_id: cfg.github_client_id, redirect_uri: publicUrl + '/api/owner-auth/github/callback', scope: 'read:user', state, allow_signup: 'false' }).toString();
    return Response.redirect(u.toString(), 302);
  }
  if (path === '/github/callback' && req.method === 'GET') {
    const back = (q: string) => Response.redirect(publicUrl + '/#/owner?' + q, 302);
    try {
      const st = await unsign(env, url.searchParams.get('state'));
      if (st?.kind !== 'gh-state') return back('oerr=' + encodeURIComponent('GitHub sign-in expired. Try again.'));
      const t = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: cfg.github_client_id, client_secret: cfg.github_client_secret, code: url.searchParams.get('code'), redirect_uri: publicUrl + '/api/owner-auth/github/callback' }),
      }).then((r) => r.json());
      if (!t.access_token) return back('oerr=' + encodeURIComponent('GitHub did not confirm the sign-in.'));
      const u = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + t.access_token, 'User-Agent': 'RxPOS', Accept: 'application/vnd.github+json' } }).then((r) => r.json());
      if (String(u.login || '').toLowerCase() !== String(cfg.github_login).toLowerCase()) return back('oerr=' + encodeURIComponent(`GitHub user ${u.login} is not the owner's account.`));
      return back('ot=' + encodeURIComponent(await signedIn(env, cfg, 'github', req.headers.get('CF-Connecting-IP'))));
    } catch (e: any) { return back('oerr=' + encodeURIComponent('GitHub sign-in failed: ' + e.message)); }
  }
  return json({ error: 'Not found' }, 404);
}

/** Owner-only: /api/owner/account (already authenticated by the caller). */
export async function ownerAccount(env: any, req: any, url: URL, body: any, { json, via = '' }: any) {
  const db = env.DB;
  const cfg = await getConfig(db);
  if (url.pathname.endsWith('/two-step') && req.method === 'POST') return ownerTwoStep(env, cfg, body, via, json);
  const publicUrl = (env.PUBLIC_URL || url.origin).replace(/\/+$/, '');
  const view = (c: any) => ({
    hasPassword: !!c.pw, twoStep: !!c.totp, codesLeft: c.totp ? codesLeft(c).length : 0, via, email: c.email || '', googleEmail: c.google_email || '', googleClientId: c.google_client_id || '',
    githubLogin: c.github_login || '', githubClientId: c.github_client_id || '', githubSecretSet: !!c.github_client_secret,
    githubCallback: publicUrl + '/api/owner-auth/github/callback', origin: publicUrl,
  });
  if (req.method === 'GET') return json(view(cfg));
  if (body.password != null) {
    const pw = String(body.password);
    if (pw.length < 10) return json({ error: 'Use at least 10 characters for the owner password.' }, 400);
    if (cfg.pw && !(await checkPassword(env, cfg, String(body.current || ''))) && String(body.current || '') !== env.OWNER_KEY) return json({ error: 'Your current password is wrong.' }, 400);
    await setConfig(db, { pw: JSON.stringify(await hashNew(env, pw)) });
  }
  const allowed = { email: 'email', googleEmail: 'google_email', googleClientId: 'google_client_id', githubLogin: 'github_login', githubClientId: 'github_client_id', githubClientSecret: 'github_client_secret' };
  const updates: Record<string, any> = {};
  for (const [k, col] of Object.entries(allowed)) if (body[k] !== undefined) updates[col] = String(body[k]).trim();
  if (updates.google_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(updates.google_email)) return json({ error: 'Enter a valid Google (Gmail) address.' }, 400);
  if (updates.email) updates.email = updates.email.toLowerCase();
  if (updates.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(updates.email)) return json({ error: 'Enter a valid email for the owner.' }, 400);
  if (Object.keys(updates).length) await setConfig(db, updates);
  return json(view(await getConfig(db)));
}
