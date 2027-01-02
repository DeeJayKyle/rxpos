// Voice and video calls: relays and the call routes (split out of worker/index.ts, 2026-12; code unchanged)
import { serviceAccount, dropToken, saveToken, pushRing, pushHangup } from './callpush.ts';
import { json } from './index.ts';


/** Short-lived relay logins from Cloudflare Realtime TURN, shared by every call for a few hours */
let turnCache: { until: any; servers: any; } | null = null;

async function cloudflareTurn(env: any) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return null;
  if (turnCache && turnCache.until > Date.now()) return turnCache.servers;
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 }),
    signal: AbortSignal.timeout(4000), // a slow relay service must not hold up the call itself
  });
  if (!r.ok) throw new Error('TURN ' + r.status);
  const j = await r.json();
  const servers = [].concat(j.iceServers || []).filter((x: any) => x.username); // keep the relay entries; STUN is added above
  turnCache = { servers, until: Date.now() + 6 * 3600e3 };
  return servers;
}


// ---------- in-app voice calls between staff (WebRTC; the cloud only passes the call set-up messages) ----------
/** What in-app calls can count on from this cloud: a relay for mobile data, push to ring closed apps (also on /api/health) */
export const callSetup = (env: any) => ({ relay: !!((env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) || env.TURN_URLS), push: !!serviceAccount(env) });


export async function rtc(env: any, req: any, url: URL, body: any, who: any, ctx: any) {
  const db = env.DB;
  if (url.pathname.endsWith('/push')) { // this phone's Firebase token, so calls ring it with the app closed
    if (!who.uid) return json({ error: 'Sign in with your own account to receive calls.' }, 403);
    if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
    if (body?.off) { await dropToken(db, who, body?.token); return json({ ok: true }); } // signing out of this phone
    return (await saveToken(db, who, body?.token, body?.platform)) ? json({ ok: true, push: callSetup(env).push }) : json({ error: 'Bad push token' }, 400);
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
    const callId = String(body.callId).slice(0, 60), at = Date.now();
    await db.prepare('INSERT INTO rtc (tenant, to_uid, from_uid, from_name, type, call_id, data, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
      .bind(who.tenant, String(body.to), who.uid, who.name || '', type, callId, data, at).run();
    // 2027-01-01: the other person may have an open line while this one's is down. They don't look in the cloud then, so
    // a call between the two never connected. copy: the sender's own line has already carried it.
    if (env.HUB && !body.copy) {
      await env.HUB.get(env.HUB.idFromName(who.tenant)).fetch('https://hub/rtc', { method: 'POST', signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ to: String(body.to), from: who.uid, device: String(body.device || ''), msg: { kind: type, call_id: callId, from_uid: who.uid, from_name: who.name || '', data: body.data ?? null, at } }) }).catch(() => null);
    }
    if (type === 'ring') { // wake the callee's phones too: an app that is closed or asleep has no live line
      const pushed = pushRing(env, db, { tenant: who.tenant, to: body.to, callId: String(body.callId).slice(0, 60), fromName: who.name, from: who.uid }).catch((e) => { console.log('call push failed', e.message); return 0; });
      if (ctx?.waitUntil) ctx.waitUntil(pushed);
      const phones = await db.prepare('SELECT COUNT(*) n FROM push_tokens WHERE tenant = ?1 AND uid = ?2').bind(who.tenant, String(body.to)).first('n').catch(() => 0);
      return json({ ok: true, push: callSetup(env).push && phones > 0 });
    }
    if (type === 'hangup') { // a closed phone that a push rang stops ringing
      const told = pushHangup(env, db, { tenant: who.tenant, to: body.to, callId: String(body.callId).slice(0, 60), from: who.uid, fromName: who.name }).catch((e) => { console.log('call-end push failed', e.message); return 0; });
      if (ctx?.waitUntil) ctx.waitUntil(told);
    }
    return json({ ok: true });
  }
  // GET: messages for me since an id (kept 2 minutes); the ring of a call that is over never rings again
  const since = Number(url.searchParams.get('since')) || 0;
  const { results } = await db.prepare(`SELECT id, from_uid, from_name, type, call_id, data, at FROM rtc r WHERE tenant = ?1 AND to_uid = ?2 AND id > ?3 AND at > ?4
    AND NOT (type IN ('ring', 'offer') AND EXISTS (SELECT 1 FROM rtc e WHERE e.tenant = ?1 AND e.to_uid IN (r.to_uid, r.from_uid) AND e.call_id = r.call_id AND e.type IN ('hangup', 'decline', 'busy')))
    ORDER BY id LIMIT 50`)
    .bind(who.tenant, who.uid, since, Date.now() - 120000).all();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM rtc WHERE at < ?1').bind(Date.now() - 600000).run();
  const last = since || (await db.prepare('SELECT MAX(id) m FROM rtc').first('m')) || 0;
  return json({ messages: results.map((r: any) => ({ ...r, data: r.data ? JSON.parse(r.data) : null })), last: results.at(-1)?.id ?? last });
}
