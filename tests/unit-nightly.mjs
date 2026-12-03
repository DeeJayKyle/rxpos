// The 21:00 jobs one pharmacy at a time, with retries (worker/nightly.ts, 1 Dec 2026 audit): a refused email is
// tried again by a later run, a sent one is never sent twice, two runs at once don't both send, tries stop at 3, and
// the scheduled reports work the same way per report. The whole cloud (worker/index.ts) runs in Node on a throw-away
// libSQL file; Brevo is a stand-in. Fictional pharmacies only.   node unit-nightly.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import { createClient } from '@libsql/client';
import { nightlyLedger, tryAgain, inCatchUp, MAX_TRIES, BUSY_MS } from '../worker/nightly.ts';
import { dailySummaries } from '../worker/summary.ts';
import { scheduledReports } from '../worker/reports.ts';

crypto.subtle.timingSafeEqual ??= (a, b) => nodeCrypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
let passed = 0, failed = 0;
const ok = async (name, fn) => {
  try { await fn(); passed++; console.log('PASS ', name); }
  catch (e) { failed++; console.log('FAIL ', name, ' ', String(e?.message || e).slice(0, 300)); }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-nightly-'));
const { d1FromLibsql } = await import('../worker/libsql-d1.ts');
const { default: worker } = await import('../worker/index.ts');
const OWNER_KEY = 'local-owner-key-0123456789abcdef';
const env = {
  DB: d1FromLibsql(createClient({ url: 'file:' + path.join(dir, 'd1.db').replace(/\\/g, '/') })),
  DB_BACKEND: '', SYNC_KEY: 'test-only-sync-key-0123456789abcdefghijkl', OWNER_KEY, TEST_CLOUD: '1',
  BREVO_API_KEY: 'test-brevo-key', BREVO_SENDER_EMAIL: 'reports@pharmacy.test',
  ASSETS: { fetch: () => new Response('app', { headers: { 'Content-Type': 'text/html' } }) },
};
const req = (p, body) => worker.fetch(new Request('http://localhost' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + OWNER_KEY }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} });
const owner = (p, body) => req('/api/owner' + p, body).then((r) => r.json());

// Brevo stand-in: answers from a queue of statuses (200 when empty), records who was emailed
const realFetch = globalThis.fetch;
let brevo = [], mails = [];
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.brevo.com/')) {
    const status = brevo.length ? brevo.shift() : 200;
    if (status === 200) mails.push(JSON.parse(init.body));
    return new Response('{}', { status });
  }
  return realFetch(url, init);
};

const tenants = [];
await ok('two pharmacies with an evening summary address, and a weekly report', async () => {
  for (const [name, email] of [['Nightly One Pharmacy', 'one@pharmacy.test'], ['Nightly Two Pharmacy', 'two@pharmacy.test']]) {
    const t = (await owner('/tenants', { name, admin: { name: 'Admin ' + name, email: 'admin.' + email, password: 'pass-' + name.length + '-abcd' } })).tenant;
    assert.ok(t?.id, name);
    await owner('/tenants/' + t.id + '/records', { records: [
      { t: 'settings', id: 'settings', rec: { name, summaryEmails: email } },
      { t: 'reportSchedules', id: 'rs1', rec: { id: 'rs1', name: 'Weekly', frequency: 'weekly', emails: email, reports: ['sales'], active: true } },
    ] });
    tenants.push(t);
  }
});

const sunday = new Date('2026-11-29T18:00:00Z'); // a Sunday: weekly reports are due
let clock = sunday.getTime();
const ledger = (job) => nightlyLedger(env.DB, job, '2026-11-29', { now: () => clock });
const toOf = (m) => m.to.map((x) => x.email).join(',');

await ok('first run: one email refused by Brevo, the other sent', async () => {
  brevo = [500]; mails = [];
  const r = await dailySummaries(env, { now: sunday, ledger: ledger('summary') });
  assert.equal(r.length, 2);
  assert.equal(r.filter((x) => x.sent === 1).length, 1);
  assert.equal(mails.length, 1);
});
await ok('a run 5 minutes later leaves the failed one alone (it may still be in flight)', async () => {
  clock += 5 * 60_000; mails = [];
  const r = await dailySummaries(env, { now: sunday, ledger: ledger('summary') });
  assert.equal(r.length, 0);
});
await ok('a later run sends only the pharmacy that had no email', async () => {
  clock += BUSY_MS; mails = [];
  const r = await dailySummaries(env, { now: sunday, ledger: ledger('summary') });
  assert.equal(r.length, 1);
  assert.equal(r[0].sent, 1);
  assert.equal(mails.length, 1);
  clock += BUSY_MS; mails = [];
  assert.equal((await dailySummaries(env, { now: sunday, ledger: ledger('summary') })).length, 0, 'both done: nothing sent again');
  assert.equal(mails.length, 0);
});
await ok('two runs at the same moment: only one sends', async () => {
  const L = (await import('../worker/nightly.ts')).nightlyLedger(env.DB, 'summary', '2026-11-30', { now: () => clock });
  const [a, b] = await Promise.all([L.start('x'), L.start('x')]);
  assert.equal(Number(a) + Number(b), 1);
});
await ok(`a pharmacy that keeps failing is tried ${MAX_TRIES} times, then left (and logged)`, async () => {
  const L = nightlyLedger(env.DB, 'summary', '2026-12-01', { now: () => clock });
  let runs = 0;
  for (let i = 0; i < MAX_TRIES + 3; i++) { if (await L.start('bad')) { runs++; await L.finish('bad', false, 'Brevo 500'); } clock += BUSY_MS + 1; }
  assert.equal(runs, MAX_TRIES);
  const row = await env.DB.prepare("SELECT tries, ok, error FROM nightly_runs WHERE day = '2026-12-01' AND k = 'bad'").first();
  assert.deepEqual({ ...row }, { tries: MAX_TRIES, ok: 0, error: 'Brevo 500' });
});
await ok('the scheduled reports: one refused, sent by the next run, never twice', async () => {
  brevo = [503]; mails = [];
  const first = await scheduledReports(env, { now: sunday, ledger: ledger('report') });
  assert.equal(first.length, 2);
  assert.equal(mails.length, 1);
  const failedTo = first.find((x) => !x.sent).to.join(',');
  clock += BUSY_MS + 1; mails = [];
  const second = await scheduledReports(env, { now: sunday, ledger: ledger('report') });
  assert.equal(second.length, 1);
  assert.equal(mails.length, 1);
  assert.equal(toOf(mails[0]), failedTo);
  clock += BUSY_MS + 1; mails = [];
  assert.equal((await scheduledReports(env, { now: sunday, ledger: ledger('report') })).length, 0);
});
await ok('only a failure where nothing reached anyone is tried again', async () => {
  assert.equal(tryAgain({ error: 'Brevo 500', sent: 0 }), true);
  assert.equal(tryAgain({ error: 'Brevo 500', sent: 1 }), false, 'partly sent: not re-sent to those who had it');
  assert.equal(tryAgain({ error: 'no email addresses', sent: 0 }), false);
  assert.equal(tryAgain({ error: 'email not set up', sent: 0 }), false);
  assert.equal(tryAgain({ error: '', sent: 2 }), false);
  assert.equal(tryAgain({ thrown: true }), true);
});
await ok('the catch-up runs from 18:10 to 19:55 UTC only', async () => {
  const at = (h, m) => inCatchUp(new Date(Date.UTC(2026, 11, 1, h, m)));
  assert.deepEqual([at(18, 0), at(18, 5), at(18, 10), at(19, 55), at(20, 0), at(4, 0)], [false, false, true, true, false, false]);
});
await ok('the cloud\'s 18:00 run uses the ledger (a second run the same evening sends nothing)', async () => {
  // a fresh day for the whole worker: the scheduled() entry point, as Cloudflare calls it
  const ev = { cron: '0 18 * * *', scheduledTime: Date.parse('2026-12-02T18:00:00Z') };
  const run = async (e) => { const jobs = []; await worker.scheduled(e, env, { waitUntil: (p) => jobs.push(p) }); await Promise.allSettled(jobs); };
  mails = []; brevo = [];
  await run(ev);
  const firstMails = mails.length;
  assert.ok(firstMails >= 2, 'both evening summaries sent: ' + firstMails);
  mails = [];
  await run({ cron: '*/5 * * * *', scheduledTime: Date.parse('2026-12-02T18:30:00Z') });
  assert.equal(mails.length, 0, 'the catch-up found nothing left to send');
});

globalThis.fetch = realFetch;
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
