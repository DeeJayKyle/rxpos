// Forgotten passwords: codes by email, Google (split out of worker/index.ts, 2026-12; code unchanged)
import { pickUser, takeHourly, RESET_PER_TENANT, json, RESET_PER_ACCOUNT, tenantById, httpError, sendEmail, sha256, mask, safeEqual, endSessions, serverWrite, closeLive, throttleClear } from './index.ts';
import { sendSms, providerEnv } from './momo.ts';
import { hashNew } from './passwords.ts';
import { getConfig, verifyGoogle } from './owner-auth.ts';


export async function forgotPassword(env: any, body: any, ip = 'noip') {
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


export async function resetPassword(env: any, body: any) {
  const { email, tenant, match } = await pickUser(env, body);
  const pw = String(body.password || '');
  if (pw.length < 10) return json({ error: 'Use a password of at least 10 characters.' }, 400);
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
export async function resetWithGoogle(env: any, body: any) {
  const cfg = await getConfig(env.DB);
  if (!cfg.google_client_id) return json({ error: 'Google sign-in is not set up yet. Ask your administrator to reset your password.' }, 400);
  const pw = String(body.password || '');
  if (pw.length < 10) return json({ error: 'Use a password of at least 10 characters.' }, 400);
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
