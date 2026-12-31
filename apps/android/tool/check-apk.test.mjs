// check-apk.mjs on two tiny apps made here with Android's own tools: a proper one, and one with everything wrong.
//   node --test apps/android/tool/check-apk.test.mjs
/* global process, Buffer, URL */
import assert from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const sdk = process.env.ANDROID_HOME, tools = path.join(sdk, 'build-tools', fs.readdirSync(path.join(sdk, 'build-tools')).at(-1));
const elf = (page) => {
  const b = Buffer.alloc(200);
  b.writeUInt32BE(0x7f454c46, 0); b[4] = 2; b.writeBigUInt64LE(64n, 32); b.writeUInt16LE(56, 54); b.writeUInt16LE(1, 56);
  b.writeUInt32LE(1, 64); b.writeBigUInt64LE(BigInt(page), 64 + 48);
  return b;
};
function build(manifest, page, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-')), at = (f) => path.join(dir, f);
  fs.writeFileSync(at('AndroidManifest.xml'), `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.rxpos.v2test">${manifest}</manifest>`);
  execFileSync(path.join(tools, 'aapt2'), ['link', '-o', at('raw.apk'), '-I', path.join(sdk, 'platforms/android-36/android.jar'), '--manifest', at('AndroidManifest.xml')]);
  for (const [f, body] of Object.entries({ 'lib/arm64-v8a/libx.so': elf(page), ...files })) {
    fs.mkdirSync(path.dirname(at(f)), { recursive: true });
    fs.writeFileSync(at(f), body);
    execFileSync('zip', ['-q', '-0', 'raw.apk', f], { cwd: dir });
  }
  execFileSync(path.join(tools, 'zipalign'), ['-P', '16', '4', at('raw.apk'), at('app.apk')]);
  const r = spawnSync(process.execPath, [new URL('check-apk.mjs', import.meta.url).pathname, at('app.apk')], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true });
  return { code: r.status, text: r.stdout + r.stderr };
}
const A = 'android.permission.', main = '<activity android:name=".MainActivity" android:exported="true"/>';

test('a proper app passes', () => {
  const r = build(`<uses-permission android:name="${A}INTERNET"/><application android:allowBackup="false">${main}
    <service android:name="androidx.work.Job" android:exported="true" android:permission="${A}BIND_JOB_SERVICE"/><receiver android:name=".Own" android:exported="false"/></application>`, 16384, { 'assets/a.txt': 'nothing here' });
  assert.equal(r.code, 0, r.text);
});

test('everything wrong is said', () => {
  const r = build(`<uses-permission android:name="${A}READ_CONTACTS"/><application android:allowBackup="true" android:debuggable="true" android:usesCleartextTraffic="true">${main}
    <receiver android:name=".Open" android:exported="true"/></application>`, 4096, { 'assets/a.txt': `x ghp_${'a1'.repeat(18)} x-owner-approved`, 'assets/google-services.json': '{}' });
  assert.equal(r.code, 1);
  for (const say of ['READ_CONTACTS', 'can be debugged', 'backed up', 'unencrypted', 'reach receiver com.rxpos.v2test.Open', 'a GitHub token', "the owner's approval", 'google-services.json', 'does not support 16 KB pages (4096)']) assert.ok(r.text.includes(say), `${say}\n${r.text}`);
});
