// No server secret in what runs on people's devices (scripts/secret-scan.mjs), and the check itself works.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findIn, scan, NAMES } from '../scripts/secret-scan.mjs';

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS  ' + name); };
ok('it finds each name, also inside a longer one, and a Google key without printing it', () => {
  for (const n of NAMES) assert.equal(findIn(`a\nconst x = env.VITE_${n};`)[0].line, 2, n);
  const key = 'AIza' + 'b'.repeat(35);
  assert.equal(findIn(`"${key}"`)[0].what.includes(key), false);
  assert.equal(findIn('AIzaShort and the word key').length, 0);
});
ok('nothing in the app, the Windows shell, Android, the plugins or the website', () => {
  const root = new URL('..', import.meta.url).pathname;
  const { hits, files } = scan(['src', 'electron', 'android', 'plugins', 'website/src', ...(fs.existsSync(root + 'dist') ? ['dist'] : [])].map((r) => root + r));
  assert.deepEqual(hits, []); assert.ok(files > 200);
});
console.log(`${passed} passed, 0 failed`);
