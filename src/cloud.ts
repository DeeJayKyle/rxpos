// Calls to the RxPOS cloud (Cloudflare Worker) for things that need the internet:
// staff sign-in, Mobile Money payment requests and SMS. Sync itself lives in sync.js.
import { isNative } from './platform.ts';

import { plainHttpToInternet, INSECURE_LINK } from '../server/netaddr.js';
import { freshCfg, renewable, SESSION_VERSION } from './session.ts';

export const DEFAULT_CLOUD = 'https://rxposug.com';
/** The Worker itself (live connection). The website addresses below only forward normal requests to it. */
export const LIVE_CLOUD = 'https://api.rxposug.com';
export const OWN_SITES = ['https://rxposug.com', 'https://www.rxposug.com'];
/** The cloud this app talks to: the site itself on the web, the RxPOS cloud in the desktop and Android apps. */
export const cloudUrl = () => (!isNative && /^https?:$/.test(location.protocol) && !import.meta.env.DEV ? location.origin : DEFAULT_CLOUD);

export const cleanUrl = (u: any) => {
  let url = String(u || '').trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\//.test(url)) url = (/^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?$/.test(url) ? 'http://' : 'https://') + url;
  return url;
};

// Audit P2-7, option 1 (owner's decision, 17 Nov 2026): a device keeps the sign-in token of the last person who signed
// in with their password. Someone else unlocking it with a PIN or offline password still syncs and sells with it, but
// a call that acts as a PERSON in the cloud (sessions, two-step sign-in, links, sending reports) first asks for their
// own password (App.jsx installs the guard): the device then holds their own token, and the call goes as them.
let personGuard: ((arg0: any) => any) | null = null;
export const setPersonGuard = (fn: any) => { personGuard = fn; };
/** Does the device's token belong to someone other than the person signed in? (a pharmacy sync key never does) */
export const borrowedToken = (cfg: { key: any; keyUser: any; }, userId: any) => !!cfg?.key && String(cfg.key).startsWith('u.') && !!userId && cfg.keyUser !== userId;

async function call(cfg: any, path: string, { method = 'GET', body, timeout = 20000, personal = false, headers: extra }: Record<string, any> = {}) {
  if (personal && personGuard) cfg = await personGuard(cfg); // throws when the person does not confirm
  if (!cfg?.url) throw new Error('This device is not connected to the RxPOS cloud. Set it up in Settings → Online sync.');
  if (plainHttpToInternet(cfg.url)) throw new Error(INSECURE_LINK); // 2026-11 audit: no secrets over plain http to the internet
  if (!navigator.onLine) throw new Error('No internet connection right now.');
  if (cfg.key) cfg = await freshCfg(cfg); // a short pass about to run out is renewed first (src/session.ts)
  return send(cfg, path, { method, body, timeout, extra, retry: renewable(cfg) });
}

async function send(cfg: { url: any; key: string; }, path: any, { method, body, timeout, extra, retry }: { method: any; body: any; timeout: any; extra: any; retry: boolean; }) {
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
  } catch (e: any) {
    throw e.name === 'AbortError' ? new Error('The cloud took too long to answer. Check the internet connection.') : e;
  } finally {
    clearTimeout(t);
  }
}

/** Sign in to the cloud with a staff account → { token, user } */
export const cloudLogin = (url: any, email: any, password: any, tenant: any, otp?: any, uid?: any) => call({ url: cleanUrl(url) }, '/api/login', { method: 'POST', body: { email, uid: email ? undefined : uid, password, tenant: tenant || undefined, otp: otp || undefined, session: SESSION_VERSION } });
export const offerPrice = (cfg: any, body: { id: string; price: number }) => call(cfg, '/api/offer-price', { method: 'POST', body, timeout: 8000 });
export const forgotPassword = (url: any, body: any) => call({ url: cleanUrl(url) }, '/api/password/forgot', { method: 'POST', body });
export const resetPassword = (url: any, body: any) => call({ url: cleanUrl(url) }, '/api/password/reset', { method: 'POST', body });
export const googleClient = (url: any) => call({ url: cleanUrl(url) }, '/api/google-client', { timeout: 10000 });
export const resetWithGoogle = (url: any, body: any) => call({ url: cleanUrl(url) }, '/api/password/google', { method: 'POST', body, timeout: 30000 });
// Owner console (RxPOS vendor): the owner key is sent as the bearer token
// the owner's console: the owner, signed in and clicking, is the approval the owner's law asks for (worker/ownerlaw.ts)
export const ownerApi = (url: any, ownerKey: any, path: string, body?: any) => call({ url: cleanUrl(url), key: ownerKey }, '/api/owner' + path, { method: body ? 'POST' : 'GET', body, timeout: 60000, headers: body ? { 'X-Owner-Approved': 'yes' } : undefined });
// Owner sign-in (password / master key, Google, GitHub)
export const ownerAuthConfig = (url: any) => call({ url: cleanUrl(url) }, '/api/owner-auth/config', { timeout: 15000 });
export const ownerLogin = (url: any, password: any) => call({ url: cleanUrl(url) }, '/api/owner-auth/login', { method: 'POST', body: { password }, timeout: 30000 });
/** The second step of the owner's sign-in: the half pass and a code from the app, or a recovery code */
export const ownerCode = (url: any, token: any, code: any) => call({ url: cleanUrl(url) }, '/api/owner-auth/code', { method: 'POST', body: { token, code }, timeout: 30000 });
export const ownerGoogleLogin = (url: any, credential: any) => call({ url: cleanUrl(url) }, '/api/owner-auth/google', { method: 'POST', body: { credential }, timeout: 30000 });
/** Public name of the pharmacy at a web address (for its sign-in page) */
export const pharmacyInfo = (url: any, slug: string | number | boolean) => call({ url: cleanUrl(url) }, '/api/pharmacy/' + encodeURIComponent(slug), { timeout: 8000 });
export const calendarLink = (cfg: any, renew = false) => call(cfg, '/api/calendar-link', { method: renew ? 'POST' : 'GET', body: renew ? {} : undefined, timeout: 8000, personal: true });
/** Initials only, no medicines, for refills in the calendar feed (2026-11 audit) */
export const calendarPrivacy = (cfg: any, on: any) => call(cfg, '/api/calendar-link', { method: 'POST', body: { private: !!on }, timeout: 8000, personal: true });
/** step 7: this device's till number in its pharmacy (src/docnumbers.ts) */
// 2026-11 audit: end this sign-in in the cloud (the web version signing out), or every other one of this person
export const cloudLogout = (cfg: any) => call(cfg, '/api/logout', { method: 'POST', body: {}, timeout: 5000 });
export const endOtherSessions = (cfg: any) => call(cfg, '/api/sessions/others', { method: 'POST', body: {}, timeout: 15000, personal: true });
export const endSessionsOf = (cfg: any, uid: any) => call(cfg, '/api/sessions/end', { method: 'POST', body: { uid }, timeout: 15000, personal: true });
export const tillNumber = (cfg: any) => call(cfg, '/api/till', { method: 'POST', body: { deviceId: cfg.deviceId }, timeout: 15000 });
/** The pharmacy's daily stock sheet link for a Google Sheet (=IMPORTDATA); renew = a new link, the old one stops */
export const dailyStockLink = (cfg: any, renew = false) => call(cfg, '/api/daily-stock-link', { method: renew ? 'POST' : 'GET', body: renew ? {} : undefined, timeout: 15000, personal: true });
// AI (Cloudflare Workers AI): read a prescription photo; make a drug quiz
export const aiPrescription = (cfg: any, image: any, text?: any) => call(cfg, '/api/ai/prescription', { method: 'POST', body: { image, ...(text ? { text } : {}) }, timeout: 90000 });
export const aiInvoice = (cfg: any, image: any, text?: any) => call(cfg, '/api/ai/invoice', { method: 'POST', body: { image, ...(text ? { text } : {}) }, timeout: 120000 });
export const aiNames = (cfg: any, items: any) => call(cfg, '/api/ai/names', { method: 'POST', body: { items }, timeout: 90000 });
export const aiQuiz = (cfg: any, drugs: any, count = 8) => call(cfg, '/api/ai/quiz', { method: 'POST', body: { drugs, count }, timeout: 90000 });
export const cloudConfig = (cfg: any) => call(cfg, '/api/config', { timeout: 8000 });
export const payRequest = (cfg: any, body: any) => call(cfg, '/api/pay/request', { method: 'POST', body, timeout: 30000 });
export const payStatus = (cfg: any, provider: any, ref: string | number | boolean) => call(cfg, `/api/pay/status?provider=${provider}&ref=${encodeURIComponent(ref)}`);
// URA EFRIS (worker/efris.ts): fiscalise a sale the cloud has, apply for / check a refunded sale's credit note, test the keys
export const efrisSale = (cfg: any, id: any) => call(cfg, '/api/efris/sale', { method: 'POST', body: { id }, timeout: 45000 });
export const efrisRefund = (cfg: any, id: any) => call(cfg, '/api/efris/refund', { method: 'POST', body: { id }, timeout: 45000 });
export const efrisCredit = (cfg: any, id: any) => call(cfg, '/api/efris/credit', { method: 'POST', body: { id }, timeout: 45000 });
export const efrisStatus = (cfg: any) => call(cfg, '/api/efris/status', { timeout: 10000 });
export const efrisTest = (cfg: any) => call(cfg, '/api/efris/test', { method: 'POST', body: {}, timeout: 45000 });
// 2026-11-26 (worker/payments.ts): payments received and not recorded as a sale, on any till of this pharmacy; and
// linking a payment to its sale ({ saleId, saleNumber }) or marking it handled ({ note }). One payment, one sale (409).
export const payOpen = (cfg: any) => call(cfg, '/api/pay/open', { timeout: 20000 });
// "Verify payment now": ask the network about one request again; and the requests it has not settled yet (Sales History)
export const payVerify = (cfg: any, provider: any, ref: any) => call(cfg, '/api/payments/verify-status', { method: 'POST', body: { provider, ref }, timeout: 30000 });
export const payPending = (cfg: any) => call(cfg, '/api/payments/pending', { timeout: 15000 });
export const payLink = (cfg: any, body: any) => call(cfg, '/api/pay/link', { method: 'POST', body, timeout: 20000 });
export const sendSms = (cfg: any, to: any, message: any) => call(cfg, '/api/sms', { method: 'POST', body: { to, message } });

/** Guess the mobile network from a Ugandan number: MTN 076/077/078/079/039, Airtel 070/074/075/020 */
export function guessNetwork(msisdn: any) {
  const local = String(msisdn).replace(/^256/, '').replace(/^0/, '');
  if (/^(7[045]|20)/.test(local)) return 'airtel';
  return 'mtn';
}

/** WhatsApp click-to-chat link (works on phone and desktop, no API needed) */
export const whatsappLink = (phone: any, text: string | number | boolean) => `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

/** Today's owner summary (worker/summary.ts): preview, or email it now to the addresses in Settings */
// step 26: a scheduled report email, previewed (what would be sent) or sent now (worker/reports.ts)
export const reportSend = (cfg: any, id: string | number | boolean, send = false) => call(cfg, '/api/reports/send' + (send ? '' : '?id=' + encodeURIComponent(id)), { method: send ? 'POST' : 'GET', body: send ? { id } : undefined, personal: send, timeout: 60000 });
/** 1.57: last month's report: its text, or emailed now (worker/monthly.ts) */
export const monthReport = (cfg: any, send = false) => call(cfg, '/api/summary' + (send ? '' : '?month=1'), { method: send ? 'POST' : 'GET', body: send ? { month: true } : undefined, personal: send, timeout: 60000 });
export const daySummary = (cfg: any, send = false) => call(cfg, '/api/summary', { method: send ? 'POST' : 'GET', body: send ? {} : undefined, personal: send });

/** Two-step sign-in for the signed-in person (worker/twostep.ts) */
export const twoStep = (cfg: any, path = '', body?: any) => call(cfg, '/api/2fa' + path, { method: body ? 'POST' : 'GET', body, personal: true });
// AI copilot (till commands, owner questions, device diagnosis) and vision (invoice / prescription photo → strict JSON)
export const aiCopilot = (cfg: any, body: any) => call(cfg, '/api/ai/copilot', { method: 'POST', body, timeout: 60000 });
// Gemini through the cloud (worker/gemini.ts): reading a page, the command bar, medicine facts. A prescription is sent
// only after it was cropped to the medicines on this device (src/ai/CropBox.tsx)
export const aiScan = (cfg: any, kind: any, image: any, text?: any) => call(cfg, '/api/ai/scan', { method: 'POST', body: { kind, image, ...(kind === 'prescription' ? { cropped: true } : {}), ...(text ? { text } : {}) }, timeout: 90000 });
export const aiOmni = (cfg: any, text: any) => call(cfg, '/api/ai/omnibar', { method: 'POST', body: { text }, timeout: 15000 });
export const aiDrugInfo = (cfg: any, mode: any, drugs: any) => call(cfg, '/api/ai/drug-info', { method: 'POST', body: { mode, drugs }, timeout: 40000 });
// The pharmacy's own RxPOS plan: what is paid, and a renewal by Mobile Money (worker/billing.ts)
export const billingView = (cfg: any) => call(cfg, '/api/billing');
export const billingRenew = (cfg: any, provider: any, phone: any) => call(cfg, '/api/billing/renew', { method: 'POST', body: { provider, phone }, timeout: 40000 });
export const billingStatus = (cfg: any, id: any) => call(cfg, '/api/billing/status', { method: 'POST', body: { id }, timeout: 30000 });
export const aiVision = (cfg: any, mode: any, image: any, text: any) => call(cfg, '/api/ai/vision', { method: 'POST', body: { mode, image, ...(text ? { text } : {}) }, timeout: 120000 });
// The idle screen: today's AI-picked cards and wording, and a topic illustration (worker/ai-routes.ts idleRoutes)
export const aiIdleCards = (cfg: any, body: any) => call(cfg, '/api/ai/idle-cards', { method: 'POST', body, timeout: 60000 });
export const aiIdleImage = (cfg: any, subject: any, tone: any) => call(cfg, '/api/ai/idle-image', { method: 'POST', body: { subject, tone }, timeout: 60000 });
