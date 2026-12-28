// Mobile Money and SMS providers: MTN, Airtel, Africa's Talking (split out of worker/index.ts, 2026-12; code unchanged)
import { MAIN, json } from './index.ts';


// ---------- Mobile Money (per pharmacy) ----------
/** Payment/SMS keys for a pharmacy: the main pharmacy uses the Worker secrets, client pharmacies their own stored keys. */
export function providerEnv(env: any, t: any) {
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


export const mtn = {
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


export const airtel = {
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

export const PROVIDERS: Record<string, any> = { mtn, airtel };


// ---------- SMS (Africa's Talking) ----------
export async function sendSms(env: any, { to, message }: any) {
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
