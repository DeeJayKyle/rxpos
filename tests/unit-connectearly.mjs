// 1.46 connect early (src/connectearly.ts): the Windows and Android apps open the connection to the remembered cloud
// address while they start; only a secure address, only the origin, never the web version's own.   node unit-connectearly.mjs
import assert from 'node:assert/strict';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const store = new Map();
const links = [];
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { origin: 'file://' };
globalThis.document = { createElement: () => ({}), head: { appendChild: (l) => links.push(l) } };
const { connectEarly, rememberCloud } = await import('../src/connectearly.ts');
const run = () => { links.length = 0; connectEarly(); return links.map((l) => `${l.rel} ${l.href}`); };

await ok('nothing remembered: nothing opened', () => assert.deepEqual(run(), []));
await ok('the cloud is remembered by its origin only (no path, no key)', () => {
  rememberCloud('https://api.example-cloud.test/sync?key=secret');
  assert.equal(store.get('rxpos-cloud-origin'), 'https://api.example-cloud.test');
});
await ok('the next start looks up and opens it early', () => assert.deepEqual(run(), ['dns-prefetch https://api.example-cloud.test', 'preconnect https://api.example-cloud.test']));
await ok('a plain http address is not remembered', () => { rememberCloud('http://insecure.test'); assert.equal(store.get('rxpos-cloud-origin'), 'https://api.example-cloud.test'); });
await ok('a tampered value is ignored', () => { store.set('rxpos-cloud-origin', 'javascript:alert(1)'); assert.deepEqual(run(), []); store.set('rxpos-cloud-origin', 'https://x.test/path'); assert.deepEqual(run(), []); });
await ok('the page\'s own origin is not opened again', () => { store.set('rxpos-cloud-origin', 'https://same.test'); globalThis.location = { origin: 'https://same.test' }; assert.deepEqual(run(), []); });
console.log(`\n${passed} passed, 0 failed`);
