// The apps' downloads from the cloud (worker/appfiles.ts): whole, resumed, only plain names. node tests/unit-appfiles.mjs
import assert from 'node:assert/strict';
import { appFile, rangeOf } from '../worker/appfiles.ts'; import { downloadLinks } from '../src/appDownloads.ts';
const data = Buffer.from('0123456789'), files = { 'RxPOS-Setup.exe': data, 'RxPOS-Android.apk': data, 'snapshots/t1/x': data, 'RxPOS-apps.json': Buffer.from('{}') };
let etag = 'e1', swap = false;
const APPS = {
  head: async (k) => { const f = files[k]; const h = f && { size: f.length, etag, httpEtag: `"${etag}"` }; if (swap) etag = 'e2'; return h || null; },
  get: async (k, o) => { const f = files[k]; if (!f) return null; if (o?.onlyIf && o.onlyIf.etagMatches !== etag) return { size: f.length }; const r = o?.range; return { body: r ? f.subarray(r.offset, r.offset + r.length) : f }; },
};
const ask = (name, headers = {}, method = 'GET') => appFile({ APPS }, name, new Request('https://x/api/app/f', { method, headers }), { 'Access-Control-Allow-Origin': '*' });
let r = await ask('RxPOS-Setup.exe');
assert.equal(r.status, 200); assert.equal(await r.text(), '0123456789'); assert.match(r.headers.get('content-disposition'), /attachment; filename="RxPOS-Setup.exe"/); assert.equal(r.headers.get('accept-ranges'), 'bytes');
r = await ask('RxPOS-Setup.exe', { Range: 'bytes=4-' });
assert.equal(r.status, 206); assert.equal(await r.text(), '456789'); assert.equal(r.headers.get('content-range'), 'bytes 4-9/10'); assert.equal(r.headers.get('content-length'), '6');
assert.equal((await ask('RxPOS-Setup.exe', { Range: 'bytes=4-', 'If-Range': '"e1"' })).status, 206);
assert.equal((await ask('RxPOS-Setup.exe', { Range: 'bytes=4-', 'If-Range': '"old"' })).status, 200, 'a changed file starts again');
assert.equal((await ask('RxPOS-Setup.exe', { Range: 'bytes=10-' })).status, 416);
assert.deepEqual([rangeOf('bytes=-3', 10), rangeOf('bytes=2-99', 10), rangeOf('bytes=5-2', 10), rangeOf('bytes=0-1,4-5', 10), rangeOf(null, 10)], [{ offset: 7, length: 3 }, { offset: 2, length: 8 }, null, null, null]);
r = await ask('RxPOS-Android.apk', {}, 'HEAD'); assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive'); assert.equal(r.headers.get('content-length'), '10');
for (const n of ['snapshots/t1/x', '../x', '.hidden', 'missing.exe', '']) assert.equal((await ask(n)).status, 404, n);
assert.equal((await appFile({}, 'RxPOS-Setup.exe', new Request('https://x/'), {})).status, 404, 'a hub has no bucket');
swap = true; assert.equal((await ask('RxPOS-Setup.exe')).status, 503, 'replaced in between: never two files mixed');
assert.deepEqual(Object.values(downloadLinks()).map((l) => l.url), ['https://api.rxposug.com/api/app/RxPOS-Setup.exe', 'https://api.rxposug.com/api/app/RxPOS-Android.apk']);
console.log('PASS  app downloads: whole, resumed, only plain names');
console.log('1 passed, 0 failed'); // tests/run-all.mjs counts this line
