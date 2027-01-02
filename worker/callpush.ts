// Incoming-call push notifications (Firebase Cloud Messaging, HTTP v1) for the Android app.
// A phone whose RxPOS app is closed or asleep has no live line, so a ring sent only over the live line or the database
// never reaches it. When a colleague rings, the cloud also sends a high-priority FCM message to every phone the callee
// is signed in on: Android shows "Incoming call" even with the app closed, and tapping it opens RxPOS, which picks up
// the waiting call set-up messages from /api/rtc. Nothing here touches pharmacy records.
// Set-up (once): Worker secret FCM_SERVICE_ACCOUNT = the Firebase service-account JSON (Firebase console → Project
// settings → Service accounts → Generate new private key), and GitHub secret GOOGLE_SERVICES_JSON for the Android build.

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const te = new TextEncoder();
const b64url = (bytes: any) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s: string | undefined) => b64url(te.encode(s));

/** The service account from the secret, or null when push isn't set up (or the secret isn't valid JSON) */
export function serviceAccount(env: any) {
  if (!env?.FCM_SERVICE_ACCOUNT) return null;
  try {
    const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT);
    return sa.project_id && sa.client_email && sa.private_key ? sa : null;
  } catch { return null; }
}

/** PEM "-----BEGIN PRIVATE KEY-----" → the PKCS#8 bytes */
const pemBytes = (pem: any) => Uint8Array.from(atob(String(pem).replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));

/** A signed JWT for Google's token endpoint (RS256) */
export async function googleJwt(sa: any, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const head = b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64urlText(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }));
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, te.encode(head + '.' + claims));
  return head + '.' + claims + '.' + b64url(sig);
}

let accessCache: { who: any; until: any; token: any; } | null = null; // { token, until, who }
async function accessToken(sa: any, fetchFn: any) {
  if (accessCache && accessCache.who === sa.client_email && accessCache.until > Date.now()) return accessCache.token;
  const r = await fetchFn(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + (await googleJwt(sa)),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('FCM sign-in ' + r.status + (j.error ? ' ' + j.error : ''));
  accessCache = { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in || 3600) - 300) * 1000, who: sa.client_email };
  return j.access_token;
}
export const _resetPushCache = () => { accessCache = null; };

/** The FCM message for a ring: shown by Android itself when the app is closed (channel "calls", made by the app) */
export function callMessage(token: any, { callId, fromName }: any) {
  const name = String(fromName || 'A colleague').slice(0, 60);
  return {
    message: {
      token,
      data: { kind: 'call', callId: String(callId), fromName: name },
      android: {
        priority: 'HIGH',
        ttl: '45s', // a ring older than this is a missed call, not a call to answer
        collapse_key: 'call',
        notification: { channel_id: 'calls', title: 'Incoming call', body: `${name} is calling you on RxPOS`, tag: 'call', notification_priority: 'PRIORITY_MAX', visibility: 'PUBLIC', default_sound: true, default_vibrate_timings: true },
      },
    },
  };
}

/**
 * The new Android app (com.rxpos.v2test) registers with its own platform name. Its phones get data only: Android then
 * wakes the app, which opens its own ringing call screen. A ready-made notification, as today's app gets, is shown by
 * Android itself and never wakes the app.
 */
export const DATA_ONLY = 'android-v2';
const dataMessage = (token: any, data: Record<string, string>, ttl: string, collapse: string) => ({ message: { token, data, android: { priority: 'HIGH', ttl, collapse_key: collapse } } });
export const callData = (token: any, { callId, fromName, from }: any) => dataMessage(token, { kind: 'call', callId: String(callId), fromName: String(fromName || 'A colleague').slice(0, 60), from: String(from || ''), at: String(Date.now()) }, '45s', 'call');
/** Says only that there is a message and from which colleague: never its text, a client or a medicine */
export const chatData = (token: any, { conv, fromName }: any) => dataMessage(token, { kind: 'chat', conv: String(conv), fromName: String(fromName || 'A colleague').slice(0, 60) }, '86400s', 'chat');

/** The same for today's app, whose closed app can't make a notification itself: Android shows this one. Never the text. */
export const chatMessage = (token: any, { conv, fromName }: any) => ({
  message: {
    token, data: { kind: 'chat', conv: String(conv) },
    android: { priority: 'HIGH', ttl: '86400s', collapse_key: 'chat', notification: { channel_id: 'messages', title: String(fromName || 'A colleague').slice(0, 60) + (conv === 'team' ? ' · General' : ''), body: 'New message', tag: 'chat-' + String(conv).slice(0, 100), visibility: 'PRIVATE', default_sound: true } },
  },
});
/** Nobody answered: takes the place of "Incoming call" on today's app, and its ringing stops */
export const missedMessage = (token: any, { callId, fromName }: any) => ({
  message: {
    token, data: { kind: 'missed', callId: String(callId) },
    android: { priority: 'HIGH', ttl: '86400s', collapse_key: 'call', notification: { channel_id: 'messages', title: 'Missed call', body: `${String(fromName || 'A colleague').slice(0, 60)} called you on RxPOS`, tag: 'call', visibility: 'PUBLIC' } },
  },
});

/** Save the phone's push token for this person (one row per token: a phone used by someone else moves to them) */
export async function saveToken(db: any, who: any, token: any, platform = 'android') {
  const t = String(token || '');
  if (t.length < 20 || t.length > 4096) return false;
  await db.prepare('INSERT INTO push_tokens (token, tenant, uid, platform, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(token) DO UPDATE SET tenant = ?2, uid = ?3, platform = ?4, at = ?5')
    .bind(t, who.tenant, String(who.uid), String(platform).slice(0, 20), Date.now()).run();
  return true;
}
export async function dropToken(db: any, who: any, token: any) {
  await db.prepare('DELETE FROM push_tokens WHERE token = ?1 AND tenant = ?2').bind(String(token || ''), who.tenant).run();
}

/**
 * Ring the callee's phones. → number of phones the message was accepted for (0 when push isn't set up or the callee
 * has no phone registered). Tokens Google says are gone are removed.
 */
export async function pushRing(env: any, db: any, { tenant, to, callId, fromName, from }: any, fetchFn = fetch) {
  const sa = serviceAccount(env);
  if (!sa) return 0;
  const { results } = await db.prepare('SELECT token, platform FROM push_tokens WHERE tenant = ?1 AND uid = ?2 ORDER BY at DESC LIMIT 5').bind(tenant, String(to)).all();
  if (!results?.length) return 0;
  return send(sa, db, results.map(({ token, platform }: any) => ({ token, body: platform === DATA_ONLY ? callData(token, { callId, fromName, from }) : callMessage(token, { callId, fromName }) })), fetchFn);
}

/** The caller hung up: the new app's phones stop ringing; on today's app a call nobody took becomes "Missed call" */
export async function pushHangup(env: any, db: any, { tenant, to, callId, from, fromName }: any, fetchFn = fetch) {
  const sa = serviceAccount(env);
  if (!sa) return 0;
  const { results } = await db.prepare('SELECT token, platform FROM push_tokens WHERE tenant = ?1 AND uid = ?2 ORDER BY at DESC LIMIT 5').bind(tenant, String(to)).all();
  if (!results?.length) return 0;
  // missed: this person rang, and the call was neither taken nor declined
  const said = await db.prepare("SELECT SUM(type = 'ring' AND from_uid = ?3) rang, SUM(type IN ('answer', 'decline', 'busy')) took FROM rtc WHERE tenant = ?1 AND call_id = ?2").bind(tenant, String(callId), String(from)).first();
  const missed = said?.rang > 0 && !said.took;
  return send(sa, db, results.filter((r: any) => r.platform === DATA_ONLY || missed).map(({ token, platform }: any) => ({ token, body: platform === DATA_ONLY ? dataMessage(token, { kind: 'call-end', callId: String(callId), ...(missed ? { missed: '1', fromName: String(fromName || 'A colleague').slice(0, 60) } : {}) }, missed ? '86400s' : '45s', 'call') : missedMessage(token, { callId, fromName }) })), fetchFn);
}

/**
 * New staff messages: one push for each conversation, to the phones of the people in it, never the sender's.
 * messages: the records just saved, already checked to be the sender's own.
 */
export async function pushChat(env: any, db: any, { tenant, uid, messages }: any, fetchFn = fetch) {
  const sa = serviceAccount(env);
  const byConv = new Map<string, any>();
  for (const m of messages || []) if (m?.conv === 'team' || String(m?.conv || '').startsWith('dm:')) byConv.set(m.conv, m); // a client's log is not a message to staff
  if (!sa || !byConv.size) return 0;
  const { results } = await db.prepare('SELECT token, uid, platform FROM push_tokens WHERE tenant = ?1 AND uid != ?2 ORDER BY at DESC LIMIT 20').bind(tenant, String(uid)).all();
  const out = [];
  for (const [conv, m] of byConv) for (const r of results || []) {
    if (conv.startsWith('dm:') && !conv.slice(3).split(':').includes(String(r.uid))) continue;
    if (m.call) continue; // the line about a call: "Missed call" has said it (pushHangup)
    out.push({ token: r.token, body: (r.platform === DATA_ONLY ? chatData : chatMessage)(r.token, { conv, fromName: m.fromName }) });
  }
  return send(sa, db, out.slice(0, 20), fetchFn);
}

async function send(sa: any, db: any, list: { token: any; body: any }[], fetchFn: any) {
  if (!list.length) return 0;
  const bearer = await accessToken(sa, fetchFn);
  let sent = 0;
  await Promise.all(list.map(async ({ token, body: message }) => {
    const r = await fetchFn(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' }, body: JSON.stringify(message),
    }).catch(() => null);
    if (r?.ok) { sent++; return; }
    const body = r ? await r.text().catch(() => '') : '';
    if (r && (r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(body))) await db.prepare('DELETE FROM push_tokens WHERE token = ?1').bind(token).run().catch(() => {});
    else console.log('call push failed', r?.status ?? 'network', body.slice(0, 200));
  }));
  return sent;
}
