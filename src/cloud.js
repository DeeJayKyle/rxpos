// Calls to the RxPOS cloud (Cloudflare Worker) for things that need the internet:
// staff sign-in, Mobile Money payment requests and SMS. Sync itself lives in sync.js.
import { isNative } from './platform.js';

import { plainHttpToInternet, INSECURE_LINK } from '../server/netaddr.js';
import { freshCfg, renewable, SESSION_VERSION } from './session.js';

export const DEFAULT_CLOUD = 'https://rxposug.com';
/** The Worker itself (live connection). The website addresses below only forward normal requests to it. */
export const LIVE_CLOUD = 'https://api.rxposug.com';
export const OWN_SITES = ['https://rxposug.com', 'https://www.rxposug.com'];
/** The cloud this app talks to: the site itself on the web, the RxPOS cloud in the desktop and Android apps. */
export const cloudUrl = () => (!isNative && /^https?:$/.test(location.protocol) && !import.meta.env.DEV ? location.origin : DEFAULT_CLOUD);

export const cleanUrl = (u) => {
  let url = String(u || '').trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\//.test(url)) url = (/^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?$/.test(url) ? 'http://' : 'https://') + url;
  return url;
};

// Audit P2-7, option 1 (owner's decision, 17 Nov 2026): a device keeps the sign-in token of the last person who signed
// in with their password. Someone else unlocking it with a PIN or offline password still syncs and sells with it, but
// a call that acts as a PERSON in the cloud (sessions, two-step sign-in, links, sending reports) first asks for their
// own password (App.jsx installs the guard): the device then holds their own token, and the call goes as them.
let personGuard = null;
export const setPersonGuard = (fn) => { personGuard = fn; };
/** Does the device's token belong to someone other than the person signed in? (a pharmacy sync key never does) */
export const borrowedToken = (cfg, userId) => !!cfg?.key && String(cfg.key).startsWith('u.') && !!userId && cfg.keyUser !== userId;

async function call(cfg, path, { method = 'GET', body, timeout = 20000, personal = false, headers: extra } = {}) {
  if (personal && personGuard) cfg = await personGuard(cfg); // throws when the person does not confirm
  if (!cfg?.url) throw new Error('This device is not connected to the RxPOS cloud. Set it up in Settings → Online sync.');
  if (plainHttpToInternet(cfg.url)) throw new Error(INSECURE_LINK); // 2026-11 audit: no secrets over plain http to the internet
  if (!navigator.onLine) throw new Error('No internet connection right now.');
  if (cfg.key) cfg = await freshCfg(cfg); // a short pass about to run out is renewed first (src/session.js)
  return send(cfg, path, { method, body, timeout, extra, retry: renewable(cfg) });
}

async function send(cfg, path, { method, body, timeout, extra, retry }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(cfg.url + path, {
      method, signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 && retry) { // the pass ended early (the clock, a sleep): renew once and try again
      const next = await freshCfg(cfg, { force: true });
      if (next.key !== cfg.key) return send(next, path, { method, body, timeout, extra, retry: false });
    }
    if (!res.ok) throw Object.assign(new Error(j.error || `Cloud replied ${res.status}`), { status: res.status });
    return j;
  } catch (e) {
    throw e.name === 'AbortError' ? new Error('The cloud took too long to answer. Check the internet connection.') : e;
  } finally {
    clearTimeout(t);
  }
}

/** Sign in to the cloud with a staff account → { token, user } */
export const cloudLogin = (url, email, password, tenant, otp) => call({ url: cleanUrl(url) }, '/api/login', { method: 'POST', body: { email, password, tenant: tenant || undefined, otp: otp || undefined, session: SESSION_VERSION } });
export const forgotPassword = (url, body) => call({ url: cleanUrl(url) }, '/api/password/forgot', { method: 'POST', body });
export const resetPassword = (url, body) => call({ url: cleanUrl(url) }, '/api/password/reset', { method: 'POST', body });
export const googleClient = (url) => call({ url: cleanUrl(url) }, '/api/google-client', { timeout: 10000 });
export const resetWithGoogle = (url, body) => call({ url: cleanUrl(url) }, '/api/password/google', { method: 'POST', body, timeout: 30000 });
// Owner console (RxPOS vendor): the owner key is sent as the bearer token
// the owner's console: the owner, signed in and clicking, is the approval the owner's law asks for (worker/ownerlaw.js)
export const ownerApi = (url, ownerKey, path, body) => call({ url: cleanUrl(url), key: ownerKey }, '/api/owner' + path, { method: body ? 'POST' : 'GET', body, timeout: 60000, headers: body ? { 'X-Owner-Approved': 'yes' } : undefined });
// Owner sign-in (password / master key, Google, GitHub)
export const ownerAuthConfig = (url) => call({ url: cleanUrl(url) }, '/api/owner-auth/config', { timeout: 15000 });
export const ownerLogin = (url, password) => call({ url: cleanUrl(url) }, '/api/owner-auth/login', { method: 'POST', body: { password }, timeout: 30000 });
export const ownerGoogleLogin = (url, credential) => call({ url: cleanUrl(url) }, '/api/owner-auth/google', { method: 'POST', body: { credential }, timeout: 30000 });
/** Public name of the pharmacy at a web address (for its sign-in page) */
export const pharmacyInfo = (url, slug) => call({ url: cleanUrl(url) }, '/api/pharmacy/' + encodeURIComponent(slug), { timeout: 8000 });
export const calendarLink = (cfg, renew = false) => call(cfg, '/api/calendar-link', { method: renew ? 'POST' : 'GET', body: renew ? {} : undefined, timeout: 8000, personal: true });
/** Initials only, no medicines, for refills in the calendar feed (2026-11 audit) */
export const calendarPrivacy = (cfg, on) => call(cfg, '/api/calendar-link', { method: 'POST', body: { private: !!on }, timeout: 8000, personal: true });
/** step 7: this device's till number in its pharmacy (src/docnumbers.js) */
// 2026-11 audit: end this sign-in in the cloud (the web version signing out), or every other one of this person
export const cloudLogout = (cfg) => call(cfg, '/api/logout', { method: 'POST', body: {}, timeout: 5000 });
export const endOtherSessions = (cfg) => call(cfg, '/api/sessions/others', { method: 'POST', body: {}, timeout: 15000, personal: true });
export const endSessionsOf = (cfg, uid) => call(cfg, '/api/sessions/end', { method: 'POST', body: { uid }, timeout: 15000, personal: true });
export const tillNumber = (cfg) => call(cfg, '/api/till', { method: 'POST', body: { deviceId: cfg.deviceId }, timeout: 15000 });
/** The pharmacy's daily stock sheet link for a Google Sheet (=IMPORTDATA); renew = a new link, the old one stops */
export const dailyStockLink = (cfg, renew = false) => call(cfg, '/api/daily-stock-link', { method: renew ? 'POST' : 'GET', body: renew ? {} : undefined, timeout: 15000, personal: true });
// AI (Cloudflare Workers AI): read a prescription photo; make a drug quiz
export const aiPrescription = (cfg, image, text) => call(cfg, '/api/ai/prescription', { method: 'POST', body: { image, ...(text ? { text } : {}) }, timeout: 90000 });
export const aiInvoice = (cfg, image, text) => call(cfg, '/api/ai/invoice', { method: 'POST', body: { image, ...(text ? { text } : {}) }, timeout: 120000 });
export const aiNames = (cfg, items) => call(cfg, '/api/ai/names', { method: 'POST', body: { items }, timeout: 90000 });
export const aiQuiz = (cfg, drugs, count = 8) => call(cfg, '/api/ai/quiz', { method: 'POST', body: { drugs, count }, timeout: 90000 });
export const cloudConfig = (cfg) => call(cfg, '/api/config', { timeout: 8000 });
export const payRequest = (cfg, body) => call(cfg, '/api/pay/request', { method: 'POST', body, timeout: 30000 });
export const payStatus = (cfg, provider, ref) => call(cfg, `/api/pay/status?provider=${provider}&ref=${encodeURIComponent(ref)}`);
// URA EFRIS (worker/efris.js): fiscalise a sale the cloud has, apply for / check a refunded sale's credit note, test the keys
export const efrisSale = (cfg, id) => call(cfg, '/api/efris/sale', { method: 'POST', body: { id }, timeout: 45000 });
export const efrisRefund = (cfg, id) => call(cfg, '/api/efris/refund', { method: 'POST', body: { id }, timeout: 45000 });
export const efrisCredit = (cfg, id) => call(cfg, '/api/efris/credit', { method: 'POST', body: { id }, timeout: 45000 });
export const efrisStatus = (cfg) => call(cfg, '/api/efris/status', { timeout: 10000 });
export const efrisTest = (cfg) => call(cfg, '/api/efris/test', { method: 'POST', body: {}, timeout: 45000 });
// 2026-11-26 (worker/payments.js): payments received and not recorded as a sale, on any till of this pharmacy; and
// linking a payment to its sale ({ saleId, saleNumber }) or marking it handled ({ note }). One payment, one sale (409).
export const payOpen = (cfg) => call(cfg, '/api/pay/open', { timeout: 20000 });
export const payLink = (cfg, body) => call(cfg, '/api/pay/link', { method: 'POST', body, timeout: 20000 });
export const sendSms = (cfg, to, message) => call(cfg, '/api/sms', { method: 'POST', body: { to, message } });

/** Guess the mobile network from a Ugandan number: MTN 076/077/078/079/039, Airtel 070/074/075/020 */
export function guessNetwork(msisdn) {
  const local = String(msisdn).replace(/^256/, '').replace(/^0/, '');
  if (/^(7[045]|20)/.test(local)) return 'airtel';
  return 'mtn';
}

/** WhatsApp click-to-chat link (works on phone and desktop, no API needed) */
export const whatsappLink = (phone, text) => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

/** Today's owner summary (worker/summary.js): preview, or email it now to the addresses in Settings */
// step 26: a scheduled report email, previewed (what would be sent) or sent now (worker/reports.js)
export const reportSend = (cfg, id, send = false) => call(cfg, '/api/reports/send' + (send ? '' : '?id=' + encodeURIComponent(id)), { method: send ? 'POST' : 'GET', body: send ? { id } : undefined, personal: send, timeout: 60000 });
export const daySummary = (cfg, send = false) => call(cfg, '/api/summary', { method: send ? 'POST' : 'GET', body: send ? {} : undefined, personal: send });

/** Two-step sign-in for the signed-in person (worker/twostep.js) */
export const twoStep = (cfg, path = '', body) => call(cfg, '/api/2fa' + path, { method: body ? 'POST' : 'GET', body, personal: true });
// AI copilot (till commands, owner questions, device diagnosis) and vision (invoice / prescription photo → strict JSON)
export const aiCopilot = (cfg, body) => call(cfg, '/api/ai/copilot', { method: 'POST', body, timeout: 60000 });
export const aiVision = (cfg, mode, image, text) => call(cfg, '/api/ai/vision', { method: 'POST', body: { mode, image, ...(text ? { text } : {}) }, timeout: 120000 });
// The idle screen: today's AI-picked cards and wording, and a topic illustration (worker/ai-routes.js idleRoutes)
export const aiIdleCards = (cfg, body) => call(cfg, '/api/ai/idle-cards', { method: 'POST', body, timeout: 60000 });
export const aiIdleImage = (cfg, subject, tone) => call(cfg, '/api/ai/idle-image', { method: 'POST', body: { subject, tone }, timeout: 60000 });
