// The app's side of the AI helpers (src/ai/): which reader is asked, what happens when none can answer (no internet, 429,
// no key), scans that wait, medicine facts kept on the device; and where that is kept: in memory on the web, sealed in
// the on-device database in the apps. This file runs twice: as the web, and (started by itself) as the Windows app with
// a small stand-in for IndexedDB.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const APP = process.env.RXPOS_AS_APP === '1';
const store = new Map(); // what a copy of the app's data folder would hold
const nav = { userAgent: APP ? 'Chrome Electron/40' : 'Chrome', onLine: true };
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
const later = (r, v) => { queueMicrotask(() => { r.result = v; r.onsuccess?.(); }); return r; };
globalThis.indexedDB = { open: () => {
  if (!APP) throw new Error('the web version opened IndexedDB');
  const os = { get: (k) => later({}, store.get(k)), getAllKeys: () => later({}, [...store.keys()]), put: (v, k) => { store.set(k, v); return later({}); }, add: (v, k) => { store.set(k, v); return later({}); }, delete: (k) => { store.delete(k); return later({}); } };
  return later({}, { objectStoreNames: { contains: () => true }, transaction: () => { const tx = { objectStore: () => os }; setTimeout(() => tx.oncomplete?.(), 0); return tx; } });
} };

const { readPage, readScan, confidenceOf, clampBox, boxPixels, cantAnswer } = await import('../src/ai/client.ts');
const { keepScan, scans, readWaiting, scanResult, dropScan, MAX_WAITING } = await import('../src/ai/scans.ts');
const { drugInfo, infoKey } = await import('../src/ai/druginfo.ts');
const { SEALED } = await import('../src/idb.ts');
const err = (status, message = 'x') => Object.assign(new Error(message), status ? { status } : {});
const cfg = { url: 'https://c', key: 'k', tenant: 't1' };
let passed = 0;
const ok = (name, fn) => test(name, async () => { await fn(); passed++; });

ok('Gemini reads first; when it can\'t (429, 503, offline, old hub) the other reader does', async () => {
  const scan = async () => ({ lines: [{ name: 'A' }] }), vision = async () => ({ lines: [{ name: 'B' }] });
  assert.equal((await readPage(cfg, 'invoice', 'p', '', { scan, vision })).lines[0].name, 'A');
  for (const s of [429, 503, 502, 404, 0]) assert.equal((await readPage(cfg, 'invoice', 'p', '', { scan: async () => { throw err(s); }, vision })).lines[0].name, 'B');
});
ok('a refusal is not hidden behind the other reader, and is not tried again', async () => {
  let asked = 0;
  await assert.rejects(readPage(cfg, 'invoice', 'p', '', { scan: async () => { throw err(403, 'no'); }, vision: async () => { asked++; } }), (e) => e.status === 403 && !e.later);
  assert.equal(asked, 0);
  assert.equal(cantAnswer(err(401)), false);
});
ok('neither answers: busy or offline may work later, "no AI set up" may not', async () => {
  const readers = (a, b) => ({ scan: async () => { throw err(a); }, vision: async () => { throw err(b); } });
  await assert.rejects(readPage(cfg, 'invoice', 'p', '', readers(429, 503)), (e) => e.later === true);
  await assert.rejects(readPage(cfg, 'invoice', 'p', '', readers(0, 0)), (e) => e.later === true);
  await assert.rejects(readPage(cfg, 'invoice', 'p', '', readers(503, 503)), (e) => e.later === false);
});
ok('pages already read are not paid for again, and a prescription never brings a patient', async () => {
  const seen = [];
  const readers = { scan: async (_c, _k, p) => { seen.push(p); return { patient: 'Jane', prescriber: 'Dr K', items: [{ name: p }] }; }, vision: null };
  const r = await readScan(cfg, 'prescription', ['p1', 'p2'], [], { parts: [{ items: [{ name: 'p1' }], patient: 'Jane' }], readers });
  assert.deepEqual(seen, ['p2']);
  assert.deepEqual([r.items.map((x) => x.name), r.patient, r.prescriber], [['p1', 'p2'], '', 'Dr K']);
});
ok('confidence badges and the crop box', () => {
  assert.deepEqual([0.95, 0.7, 0.3].map((x) => confidenceOf(x)[0]), ['ok', 'warn', 'danger']);
  assert.equal(confidenceOf(undefined), null);
  assert.deepEqual(clampBox({ x: -1, y: 0.9, w: 0.5, h: 0.5 }), { x: 0, y: 0.5, w: 0.5, h: 0.5 });
  const p = boxPixels({ x: 0.1, y: 0.5, w: 0.8, h: 0.5 }, 1000, 2000);
  assert.deepEqual(p, { sx: 100, sy: 1000, sw: 800, sh: 1000 }); // nothing above the middle leaves the device
});

test('scans that wait', async (t) => {
  await t.test('a scan waits, is read when the AI answers again, and then waits for a person', async () => {
    const s = await keepScan('t1', { kind: 'invoice', pages: ['data:PAGE-ONE', 'data:PAGE-TWO'], by: 'Ann' });
    await keepScan('t2', { kind: 'invoice', pages: ['other'] });
    assert.deepEqual((await scans('t1')).map((x) => x.id), [s.id]); // another pharmacy's scans stay its own
    assert.equal(await readWaiting(cfg, async (_c, _k, _p, _t, { parts }) => { parts.push({ lines: [{ name: 'One' }] }); throw Object.assign(err(429), { later: true }); }), 0);
    const w = (await scans('t1'))[0];
    assert.deepEqual([w.state, w.tries, w.parts.length], ['waiting', 1, 1]);
    if (APP) {
      const raw = [...store].filter(([k]) => k.startsWith('ai:scan:'));
      assert.equal(raw.length, 2);
      assert.ok(raw.every(([, v]) => v.__enc === 1) && !JSON.stringify(raw).includes('PAGE-ONE'), 'the pictures are sealed on the device');
    } else assert.equal(store.size, 0);
    assert.equal(await readWaiting(cfg, async () => { throw err(401); }), 0); // signed out: it still waits
    assert.equal((await scans('t1'))[0].state, 'waiting');
    nav.onLine = false;
    assert.equal(await readWaiting(cfg, () => assert.fail('asked while offline')), 0);
    nav.onLine = true;
    assert.equal(await readWaiting(cfg, async (_c, _k, _p, _t, { parts }) => { parts.push({ lines: [{ name: 'Two' }] }); }), 1);
    const r = (await scans('t1'))[0];
    assert.deepEqual([r.state, r.pages.length, scanResult(r).lines.map((x) => x.name)], ['ready', 0, ['One', 'Two']]);
    await dropScan('t1', s.id);
    assert.equal((await scans('t1')).length, 0);
    passed++;
  });
  await t.test('a scan that can never be read says so and is not asked again; the list has an end', async () => {
    await keepScan('t1', { kind: 'invoice', pages: ['bad'] });
    await readWaiting(cfg, async () => { throw Object.assign(err(400, 'Not a picture'), { later: false }); });
    assert.deepEqual((await scans('t1')).map((s) => [s.state, s.error]), [['failed', 'Not a picture']]);
    assert.equal(await readWaiting(cfg, () => assert.fail('asked again')), 0);
    for (let i = 1; i < MAX_WAITING; i++) await keepScan('t1', { kind: 'invoice', pages: ['p'] });
    await assert.rejects(keepScan('t1', { kind: 'invoice', pages: ['p'] }), /already waiting/);
    passed++;
  });
  await t.test('medicine facts: asked once, then from the device; an answer from a web search is never kept', async () => {
    let asked = 0;
    const ask = async () => ({ summary: 's' + ++asked, sources: [] });
    await drugInfo(cfg, 'interactions', ['Warfarin', 'aspirin'], ask);
    const again = await drugInfo(cfg, 'interactions', [' ASPIRIN ', 'warfarin'], async () => { throw err(0, 'offline'); });
    assert.deepEqual([again.summary, again.cached, asked], ['s1', true, 1]);
    await drugInfo(cfg, 'info', ['zinc'], async () => ({ summary: 'web', sources: [{ url: 'https://x' }] }));
    await assert.rejects(drugInfo(cfg, 'info', ['zinc'], async () => { throw err(429); }));
    assert.equal(store.has(infoKey('interactions', ['aspirin', 'warfarin'])), APP); // the apps keep it; the web nowhere
    if (!APP) assert.equal(store.size, 0);
    assert.ok(SEALED('ai:scan:t1:x'));
    passed++;
  });
});
if (!APP) ok('the same as the Windows app: kept in the on-device database, pictures sealed', () => {
  const r = spawnSync(process.execPath, ['--no-warnings', import.meta.filename], { env: { ...process.env, RXPOS_AS_APP: '1', NODE_TEST_CONTEXT: '' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /8 passed/);
});
after(() => console.log(`${passed} passed, ${process.exitCode ? 1 : 0} failed`));
