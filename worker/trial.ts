// "Start 14-day free trial" on the website (23 Dec 2026): a pharmacy opens its own workspace without waiting for us.
//
//   POST /api/trial/start    { pharmacy, name, email, phone }                   → a 6-digit code goes to that email
//   POST /api/trial/confirm  { …the same, code, password }                      → the workspace, its first branch, its administrator
//
// Nothing is created until the code from the email comes back, so no one can open a workspace with someone else's
// address. Against abuse: a hidden field only robots fill, hourly limits per address, per email and in all, five tries
// at a code, and one trial per email and per phone (table `trials`, hashes only). A trial is a new, empty pharmacy:
// it touches no other pharmacy's data. TRIALS=off (a Worker variable) closes the form. As with every plan (src/plan.ts), the end of
// a trial only reminds: nothing locks and no data is hidden.
export const TRIAL_DDL = 'CREATE TABLE trials (email_hash TEXT PRIMARY KEY, phone_hash TEXT NOT NULL UNIQUE, tenant TEXT NOT NULL, at INTEGER NOT NULL)';
export const TRIAL_DAYS = 14;
export const TRIAL_PLAN = 'Free trial';
export const LIMITS = { startIp: 5, startEmail: 3, startAll: 30, confirmIp: 15, createAll: 10 }; // an hour
const CODE_MINUTES = 15, MAX_TRIES = 5;

// eslint-disable-next-line no-control-regex -- control characters are what this takes out
const clip = (v: any, n: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** A Ugandan or international phone as digits with its country code; '' when it isn't one */
export function trialPhone(v: any) {
  const d = String(v ?? '').replace(/\D/g, ''), n = d.startsWith('0') && d.length === 10 ? '256' + d.slice(1) : d;
  return n.length >= 11 && n.length <= 15 ? n : '';
}
export function cleanTrial(b: any) {
  if (b?.website) return { error: 'spam' };
  const t = { pharmacy: clip(b?.pharmacy, 80), name: clip(b?.name, 80), email: clip(b?.email, 120).toLowerCase(), phone: trialPhone(b?.phone) };
  if (!/[a-z0-9]{2}/i.test(t.pharmacy)) return { error: "Please give your pharmacy's name." };
  if (t.name.length < 2) return { error: 'Please give your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email)) return { error: 'Please give a working email address: the code goes there.' };
  if (!t.phone) return { error: 'Please give a phone number, for example 0772 123456.' };
  return { t };
}

/** deps: { json, sha256, takeHourly, sendEmail, slugify, freeSlug, createPharmacy, notifyOwner } (worker/index.ts) */
export async function trialRoutes(env: any, path: string, body: any, ip: string, deps: any) {
  const { json } = deps, db = env.DB;
  const busy = () => json({ error: 'Too many tries right now. Please try again in an hour, or call us.' }, 429);
  if (env.TRIALS === 'off' || !env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) return json({ error: 'Free trials can\'t be started online just now. Please call or WhatsApp us and we will set yours up.' }, 503);
  const c: any = cleanTrial(body);
  if (c.error === 'spam') return json({ sent: true });
  if (c.error) return json({ error: c.error }, 400);
  const t = c.t, k = '__trial__:' + t.email;
  const emailHash = await deps.sha256('trial-email:' + t.email), phoneHash = await deps.sha256('trial-phone:' + t.phone);

  if (path === '/api/trial/start') {
    if (!(await deps.takeHourly(env, '__trial_ip__:' + ip, LIMITS.startIp)) || !(await deps.takeHourly(env, '__trial_email__:' + emailHash.slice(0, 24), LIMITS.startEmail)) || !(await deps.takeHourly(env, '__trial_all__', LIMITS.startAll))) return busy();
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    await db.prepare('INSERT INTO reset_codes (k, code_hash, expires, tries, sent, window_start) VALUES (?1, ?2, ?3, 0, 0, 0) ON CONFLICT(k) DO UPDATE SET code_hash = ?2, expires = ?3, tries = 0')
      .bind(k, await deps.sha256(k + ':' + code), Date.now() + CODE_MINUTES * 60000).run();
    await deps.sendEmail(env, t.email, 'Your RxPOS free trial code', `Hello ${t.name},\n\nYour code to start the RxPOS free trial for ${t.pharmacy} is ${code}. It works for ${CODE_MINUTES} minutes.\n\nIf you did not ask for this, ignore this message: nothing is created without the code.`);
    return json({ sent: true });
  }
  if (path !== '/api/trial/confirm') return json({ error: 'Not found' }, 404);
  if (!(await deps.takeHourly(env, '__trial_confirm__:' + ip, LIMITS.confirmIp))) return busy();
  if (String(body.password || '').length < 10) return json({ error: 'Use a password of at least 10 characters.' }, 400);
  // the try is counted before the code is compared, in one statement, so guesses sent together can't pass the limit
  const row = await db.prepare('UPDATE reset_codes SET tries = tries + 1 WHERE k = ?1 AND expires > ?2 AND tries < ?3 RETURNING code_hash').bind(k, Date.now(), MAX_TRIES).first();
  if (!row || row.code_hash !== (await deps.sha256(k + ':' + String(body.code || '').replace(/\D/g, '')))) return json({ error: 'That code is wrong or has expired. Check the newest email, or ask for a new code.' }, 400);
  // from here the person has shown the email is theirs, so telling them about their own account gives nothing away
  if (await db.prepare('SELECT 1 AS x FROM trials WHERE email_hash = ?1 OR phone_hash = ?2').bind(emailHash, phoneHash).first()) return json({ error: 'A free trial was already started with this email or phone. Sign in, or call us if you need help.' }, 409);
  if (await db.prepare("SELECT 1 AS x FROM records WHERE t = 'users' AND deleted = 0 AND json_extract(rec, '$.email') = ?1 LIMIT 1").bind(t.email).first()) return json({ error: 'This email already has an RxPOS account. Sign in with it, or call us to add another pharmacy.' }, 409);
  if (!(await deps.takeHourly(env, '__trial_create__', LIMITS.createAll))) return busy();
  const slug = await deps.freeSlug(env, t.pharmacy);
  // the trial is claimed first: two confirmations sent together make one workspace (UNIQUE email and phone)
  const claim = await db.prepare('INSERT OR IGNORE INTO trials (tenant, email_hash, phone_hash, at) VALUES (?1, ?2, ?3, ?4)').bind(slug, emailHash, phoneHash, Date.now()).run();
  if (!(claim.meta?.changes > 0)) return json({ error: 'Your workspace is being made. Try signing in in a moment.' }, 409);
  const paidUntil = new Date(Date.now() + 3 * 3600e3 + TRIAL_DAYS * 864e5).toISOString().slice(0, 10);
  try {
    await deps.createPharmacy(env, { name: t.pharmacy, slug, phone: '+' + t.phone, notes: 'Free trial started on the website', by: 'RxPOS website', admin: { name: t.name, email: t.email, phone: '+' + t.phone, password: String(body.password) },
      plan: { name: TRIAL_PLAN, price: Number(env.TRIAL_PLAN_PRICE) || 0, period: env.TRIAL_PLAN_PERIOD || 'year', paidUntil, contactEmail: t.email, contactPhone: '+' + t.phone } });
  } catch (e) {
    await db.prepare('DELETE FROM trials WHERE email_hash = ?1').bind(emailHash).run().catch(() => {}); // so they can try again
    throw e;
  }
  await db.prepare('DELETE FROM reset_codes WHERE k = ?1').bind(k).run();
  await deps.notifyOwner(env, `RxPOS free trial: ${t.pharmacy}`, `${t.name} started a free trial for ${t.pharmacy}.\n\nPhone / WhatsApp: +${t.phone}\nEmail: ${t.email}\nWeb address: ${slug}\nTrial ends: ${paidUntil}`);
  return json({ ok: true, tenant: slug, pharmacy: t.pharmacy, email: t.email, paidUntil });
}
