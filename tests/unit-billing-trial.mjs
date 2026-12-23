// Plan renewals (worker/billing.ts), the website's free trial (worker/trial.ts), "Verify payment now"
// (worker/payments.ts verifyNow) and shift cash-ups in the owner's summary (worker/cashups.ts), 23 Dec 2026.
// The real cloud code on a throw-away local database; MTN, Airtel and Brevo are played by a fake network.
//   node tests/unit-billing-trial.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import worker from '../worker/index.ts';
import { d1FromLibsql } from '../worker/libsql-d1.ts';
import { nextPaidUntil, planLine } from '../src/plan.ts';
import { cashupLines } from '../worker/cashups.ts';

crypto.subtle.timingSafeEqual ??= (a, b) => nodeCrypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const realNow = Date.now; let shift = 0; Date.now = () => realNow() + shift;

const net = { mtn: new Map(), mails: [], calls: [], down: false };
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url), method = init.method || 'GET';
  const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const j = (b, status = 200) => new Response(JSON.stringify(b), { status });
  if (u.host === 'api.brevo.com') { net.mails.push(JSON.parse(init.body)); return j({}, 201); }
  if (u.host === 'sandbox.momodeveloper.mtn.com') {
    net.calls.push({ path: u.pathname, h, body: init.body });
    if (net.down) throw new Error('unreachable');
    if (u.pathname === '/collection/token/') return j({ access_token: 'token-' + h['ocp-apim-subscription-key'], expires_in: 3600 });
    if (method === 'POST') { net.mtn.set(h['x-reference-id'], { status: 'PENDING', auth: h.authorization }); return new Response(null, { status: 202 }); }
    const s = net.mtn.get(u.pathname.split('/').at(-1));
    return s ? j({ status: s.status, financialTransactionId: s.txid }) : j({}, 404);
  }
  return j({}, 404);
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-billing-'));
const env = { DB: d1FromLibsql(createClient({ url: 'file:' + path.join(dir, 'd1.db') })), SYNC_KEY: 'test-main-sync-key-0123456789abcdef', TOKEN_SECRET: 'test-token-secret-'.padEnd(40, 'x'), OWNER_KEY: 'test-owner-key-0123456789abcdef', TEST_CLOUD: '1',
  MTN_SUBSCRIPTION_KEY: 'till', MTN_API_USER: 'user', MTN_API_KEY: 'key', BILLING_MTN_SUBSCRIPTION_KEY: 'owner', BILLING_MTN_API_USER: 'ouser', BILLING_MTN_API_KEY: 'okey',
  BREVO_API_KEY: 'brevo', BREVO_SENDER_EMAIL: 'no-reply@example.test', ALERT_EMAIL: 'owner@example.test', PAY_CALLBACK_BASE: 'https://api.example.test', ASSETS: { fetch: () => new Response('{}') } };
const call = async (p, body, { token = env.SYNC_KEY, ip = '1.1.1.1', e = env, method } = {}) => {
  const r = await worker.fetch(new Request('http://local' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), e, { waitUntil() {} });
  return { status: r.status, j: await r.json() };
};
const cron = async () => { const jobs = []; await worker.scheduled({ cron: '*/5 * * * *' }, env, { waitUntil: (p) => jobs.push(p) }); await Promise.allSettled(jobs); };
const codeSent = (to) => /is (\d{6})/.exec(net.mails.filter((m) => m.to[0].email === to).at(-1).textContent)[1];
const plan = async (id) => JSON.parse((await env.DB.prepare('SELECT plan FROM tenants WHERE id = ?1').bind(id).first()).plan);
const day = (n = 0) => new Date(Date.now() + 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
await call('/api/health', null, { token: '' });
await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, name, key_hash, created_at) VALUES ('main', 'Main', ?1, '2026-01-01')").bind(nodeCrypto.createHash('sha256').update(env.SYNC_KEY).digest('hex')).run();

// ---------- trial ----------
const T = { pharmacy: 'Kololo Test Pharmacy', name: 'Test Person', email: 'Person@Example.test', phone: '0772 123456' };
const trial = (p, b, o = {}) => call('/api/trial/' + p, b, { token: '', ...o });
await ok('a trial needs the code from the email; nothing exists before it', async () => {
  assert.equal((await trial('start', { ...T, email: 'nope' })).status, 400);
  assert.equal((await trial('start', { ...T, website: 'spam' })).j.sent, true); assert.equal(net.mails.length, 0, 'a robot is told yes and nothing is sent');
  assert.equal((await trial('start', T)).j.sent, true);
  assert.equal((await trial('confirm', { ...T, code: '000000', password: 'long-enough-1' })).status, 400);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM tenants WHERE id LIKE 'kololo%'").first('n'), 0);
});
let trialToken;
await ok('with the code: the workspace, its branch, its administrator who can sign in, and 14 days', async () => {
  const code = codeSent('person@example.test');
  const both = await Promise.all([1, 2].map(() => trial('confirm', { ...T, code, password: 'long-enough-1' })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'sent twice, made once: ' + JSON.stringify(both.map((r) => r.j)));
  const r = both.find((x) => x.status === 200).j;
  assert.equal(r.tenant, 'kololo-test-pharmacy'); assert.equal(r.paidUntil, day(14));
  assert.equal((await plan(r.tenant)).name, 'Free trial');
  const { results } = await env.DB.prepare('SELECT t, id, rec FROM records WHERE tenant = ?1 ORDER BY t').bind(r.tenant).all();
  assert.deepEqual(results.map((x) => x.t), ['audit', 'branches', 'license', 'settings', 'users']);
  assert.equal(JSON.parse(results.find((x) => x.t === 'license').rec).plan.paidUntil, day(14));
  const s = await call('/api/login', { email: T.email, password: 'long-enough-1' }, { token: '' });
  assert.equal(s.status, 200, JSON.stringify(s.j)); trialToken = s.j.token;
  assert.ok(net.mails.some((m) => m.to[0].email === 'owner@example.test' && /free trial/i.test(m.subject)));
  assert.match(planLine(await plan(r.tenant), day(4)), /free trial ends in 10 days/);
  assert.match(planLine(await plan(r.tenant), day(15)), /free trial ended .*Everything keeps working/);
});
await ok('one trial per email and per phone; a used code is dead', async () => {
  shift += 3600_000;
  assert.equal((await trial('confirm', { ...T, code: codeSent('person@example.test'), password: 'long-enough-1' })).status, 400);
  const again = { ...T, email: 'other@example.test' };
  await trial('start', again);
  assert.equal((await trial('confirm', { ...again, code: codeSent('other@example.test'), password: 'long-enough-1' })).status, 409);
});
await ok('five tries at a code, then even the right one is refused', async () => {
  const t = { pharmacy: 'Guess Pharmacy', name: 'Guess', email: 'guess@example.test', phone: '0772 999999' };
  await trial('start', t, { ip: '2.2.2.2' });
  const code = codeSent('guess@example.test'), wrong = code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal((await trial('confirm', { ...t, code: wrong, password: 'long-enough-1' }, { ip: '2.2.2.2' })).status, 400);
  assert.equal((await trial('confirm', { ...t, code, password: 'long-enough-1' }, { ip: '2.2.2.2' })).status, 400);
});
await ok('hourly limits per address, and a switch to close the form', async () => {
  const st = [];
  for (let i = 0; i < 7; i++) st.push((await trial('start', { ...T, email: `p${i}@example.test`, phone: '077200000' + i }, { ip: '3.3.3.3' })).status);
  assert.deepEqual(st, [200, 200, 200, 200, 200, 429, 429]);
  assert.equal((await trial('start', T, { e: { ...env, TRIALS: 'off' } })).status, 503);
  assert.equal((await trial('start', T, { e: { ...env, BREVO_API_KEY: '' } })).status, 503);
});

// ---------- renewals ----------
await ok('the next paid-until date: from the old one, from today when it has passed, month ends kept', () => {
  assert.equal(nextPaidUntil('2027-01-31', 'month', '2027-01-10'), '2027-02-28');
  assert.equal(nextPaidUntil('2026-05-01', 'year', '2026-12-23'), '2027-12-23');
  assert.equal(nextPaidUntil('', 'quarter', '2026-11-30'), '2027-02-28');
  assert.equal(nextPaidUntil('2028-02-29', 'year', '2028-02-01'), '2029-02-28');
});
const tenant = 'kololo-test-pharmacy', as = { token: null };
await ok('no price, no charge; the amount is the owner\'s, never the device\'s', async () => {
  as.token = trialToken;
  shift = 0; const s = await call('/api/login', { email: T.email, password: 'long-enough-1' }, { token: '' }); as.token = s.j.token;
  assert.equal((await call('/api/billing/renew', { provider: 'mtn', phone: '0772123456' }, as)).status, 400);
  await env.DB.prepare('UPDATE tenants SET plan = ?2 WHERE id = ?1').bind(tenant, JSON.stringify({ ...(await plan(tenant)), price: 500000 })).run();
  const r = await call('/api/billing/renew', { provider: 'mtn', phone: '0772123456', amount: 1 }, as);
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.invoice.amount, 500000);
  const sent = net.calls.findLast((c) => c.path.endsWith('/requesttopay'));
  assert.equal(JSON.parse(sent.body).amount, '500000'); assert.equal(sent.h['ocp-apim-subscription-key'], 'owner', 'paid into the owner\'s account, not a till\'s');
  assert.equal((await call('/api/billing/renew', { provider: 'mtn', phone: '0772123456' }, as)).status, 409, 'one request at a time');
});
await ok('the network\'s callback extends the plan exactly once, however often it comes', async () => {
  const sent = net.calls.findLast((c) => c.path.endsWith('/requesttopay')), cb = new URL(sent.h['x-callback-url']);
  const before = (await plan(tenant)).paidUntil;
  assert.equal((await call(cb.pathname + '?id=' + cb.searchParams.get('id') + '&s=forged', { status: 'SUCCESSFUL' }, { token: '' })).status, 403);
  await call(cb.pathname + cb.search, { status: 'SUCCESSFUL' }, { token: '' });
  assert.equal((await plan(tenant)).paidUntil, before, 'the network says pending: the callback\'s word is not enough');
  Object.assign(net.mtn.get(sent.h['x-reference-id']), { status: 'SUCCESSFUL', txid: 'TX9' });
  shift += 10_000;
  await Promise.all([1, 2, 3].map(() => call(cb.pathname + cb.search, {}, { token: '' })));
  await cron(); shift += 120_000; await cron();
  const p = await plan(tenant);
  assert.equal(p.paidUntil, nextPaidUntil(before, 'year', day())); assert.equal(p.name, 'RxPOS');
  const lic = JSON.parse((await env.DB.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'license'").bind(tenant).first()).rec);
  assert.equal(lic.plan.paidUntil, p.paidUntil, 'the devices get it with their next sync');
  const list = await call('/api/billing', null, as);
  assert.equal(list.j.invoices[0].status, 'PAID'); assert.equal(list.j.invoices[0].txid, 'TX9'); assert.equal(list.j.invoices[0].paidUntil, p.paidUntil);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM records WHERE tenant = ?1 AND t = 'audit' AND rec LIKE '%Plan renewed%'").bind(tenant).first('n'), 1);
  assert.equal(net.mails.filter((m) => /renewal paid/.test(m.subject)).length, 1);
});
await ok('a declined payment changes nothing; another pharmacy can\'t read the invoice; without the owner\'s keys nothing is offered', async () => {
  const before = (await plan(tenant)).paidUntil;
  const r = await call('/api/billing/renew', { provider: 'mtn', phone: '0772123456' }, as);
  net.mtn.get(net.calls.findLast((c) => c.path.endsWith('/requesttopay')).h['x-reference-id']).status = 'FAILED';
  assert.equal((await call('/api/billing/status', { id: r.j.invoice.id })).status, 404);
  const s = await call('/api/billing/status', { id: r.j.invoice.id }, as);
  assert.equal(s.j.invoice.status, 'FAILED'); assert.equal((await plan(tenant)).paidUntil, before);
  const e = { ...env, BILLING_MTN_API_KEY: '' };
  assert.deepEqual((await call('/api/billing', null, { ...as, e })).j.networks, { mtn: false, airtel: false });
  assert.equal((await call('/api/billing/renew', { provider: 'mtn', phone: '0772123456' }, { ...as, e })).status, 400);
});

// ---------- verify payment now ----------
await ok('verify payment now: asks the network, keeps the answer, never undoes a success', async () => {
  const q = await call('/api/pay/request', { provider: 'mtn', phone: '256770000001', amount: 9000, reference: 'A', basket: { cart: [{ id: 'x' }] } });
  const v = () => call('/api/payments/verify-status', { provider: 'mtn', ref: q.j.ref });
  assert.equal((await call('/api/payments/pending')).j.payments[0].ref, q.j.ref); assert.ok(!('basket' in (await call('/api/payments/pending')).j.payments[0]));
  net.down = true; assert.equal((await v()).status, 502); net.down = false;
  assert.equal((await v()).j.payment.status, 'PENDING');
  Object.assign(net.mtn.get(q.j.ref), { status: 'SUCCESSFUL', txid: 'TX1' });
  assert.equal((await v()).j.payment.status, 'PENDING', 'pressed again at once: the network is not asked again');
  shift += 4000;
  const r = await v(); assert.equal(r.j.payment.status, 'SUCCESSFUL'); assert.equal(r.j.payment.txid, 'TX1');
  net.mtn.get(q.j.ref).status = 'FAILED'; shift += 4000;
  assert.equal((await v()).j.payment.status, 'SUCCESSFUL');
  assert.equal((await call('/api/payments/verify-status', { provider: 'mtn', ref: 'other' })).status, 404);
  assert.equal((await call('/api/payments/verify-status', { provider: 'constructor', ref: 'x' })).status, 400);
});

// ---------- cash-ups ----------
await ok('a closed shift is one cash-up row, follows an edit, goes with a removal, and shows in the owner\'s summary', async () => {
  const at = new Date(Date.now()).toISOString();
  const rec = { user: 'Till Person', userId: 'u1', branchId: 'main', openedAt: at, float: 0 };
  const push = async (r, deleted, n = 0) => { const x = await call('/api/sync', { deviceId: 'd1', since: 0, changes: [{ t: 'shifts', id: 's1', rec: r, deleted: !!deleted, at: new Date(Date.now() + n).toISOString() }] }); assert.equal(x.j.applied, 1, JSON.stringify(x.j).slice(0, 200)); };
  const row = () => env.DB.prepare("SELECT * FROM shift_cashups WHERE tenant = 'main' AND shift_id = 's1'").first();
  await push(rec); assert.equal(await row() ?? null, null, 'an open shift has no cash-up');
  const closed = { ...rec, closedAt: at, blind: true, expected: 50000, counted: 48500, variance: -1500, momo: { mtn: { expected: 20000, counted: 21000, variance: 1000 }, airtel: { expected: 0, counted: 0, variance: 0 } } };
  await push(closed, false, 1);
  let r = await row(); assert.equal(r.variance, -500); assert.equal(r.blind, 1); assert.equal(r.counted_mtn, 21000);
  await push({ ...closed, counted: 50000, variance: 0 }, false, 2); r = await row(); assert.equal(r.variance, 1000);
  const text = (await call('/api/summary')).j.text; assert.match(text, /Shift cash-ups: 1 \(0 balanced\)/); assert.match(text, /Till Person: MTN MoMo over UGX 1,000/);
  await push(null, true, 3); assert.equal(await row() ?? null, null);
  assert.deepEqual(cashupLines({ count: 0 }, String), []);
});
console.log(`\n${passed} passed, 0 failed`);
fs.rmSync(dir, { recursive: true, force: true });
