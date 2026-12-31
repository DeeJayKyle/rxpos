// The built app, looked at from outside: what it may ask Android for, which of its parts other apps can reach, that it
// can't be debugged or backed up, secrets left inside, and 16 KB pages.
//   node apps/android/tool/check-apk.mjs <the app.apk>        needs Android's build tools (aapt2, zipalign) and unzip
/* global console, process, Buffer */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const APP = 'com.rxpos.v2test', A = 'android.permission.';
// every permission the app may have, with who needs it; a new one fails until it is written down here
const MAY = [
  'INTERNET', 'ACCESS_NETWORK_STATE', 'USE_BIOMETRIC', 'CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'BLUETOOTH_CONNECT', 'BLUETOOTH_SCAN', 'BLUETOOTH', 'BLUETOOTH_ADMIN',
  'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS', 'USE_FULL_SCREEN_INTENT', 'VIBRATE', 'WAKE_LOCK', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MICROPHONE',
  'USE_FINGERPRINT', // androidx.biometric, Android 8 and older
  'RECEIVE_BOOT_COMPLETED', // WorkManager: the background sending goes on after a restart
].map((p) => A + p).concat(`${APP}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, 'com.google.android.c2dm.permission.RECEIVE');
// parts other apps may start: the app itself, and library parts only Android (or Google's push service) can reach
const OPEN = [`${APP}.MainActivity`], ONLY_ANDROID = [`${A}DUMP`, `${A}BIND_JOB_SERVICE`, 'com.google.android.c2dm.permission.SEND'];
const SECRETS = [
  ['a private key', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----\s*[A-Za-z0-9+/]{20}/], ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['an AI key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/], ['an Amazon key', /\bAKIA[A-Z0-9]{16}\b/], ['a Google key', /\bAIza[A-Za-z0-9_-]{35}/], ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ['a service account', /"type"\s*:\s*"service_account"/], ['a signed pass', /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/], ['a password in an address', /https?:\/\/[^/\s:@"']{2,40}:[^/\s:@"']{4,60}@[a-z]/],
  ["the owner's approval", /X-Owner-Approved/i],
];

/** aapt2's text of the manifest as elements: { tag, at: {name: value}, in: [parents] } */
export function manifest(text) {
  const out = [], open = [];
  for (const line of text.split('\n')) {
    const e = /^( *)E: (\S+)/.exec(line), a = /^ *A: (?:[^=\s]*:)?([A-Za-z]+)(?:\(0x[0-9a-f]+\))?=(?:"([^"]*)"|(\S+))/.exec(line);
    if (e) {
      const el = { tag: e[2], at: {}, in: [] };
      open.length = open.findIndex((o) => o.indent >= e[1].length) < 0 ? open.length : open.findIndex((o) => o.indent >= e[1].length);
      el.in = open.map((o) => o.el);
      open.push({ indent: e[1].length, el });
      out.push(el);
    } else if (a && out.length) out.at(-1).at[a[1]] = a[2] ?? a[3];
  }
  return out;
}

export function manifestProblems(els) {
  const bad = [], app = els.find((e) => e.tag === 'application')?.at ?? {}, yes = (v) => v === 'true' || v === '0xffffffff' || v === '-1';
  for (const e of els.filter((x) => /^uses-permission/.test(x.tag))) if (!MAY.includes(e.at.name)) bad.push(`asks for ${e.at.name}, which is not on the list`);
  if (yes(app.debuggable)) bad.push('can be debugged');
  if (app.allowBackup === undefined || yes(app.allowBackup)) bad.push('its data can be backed up');
  if (yes(app.usesCleartextTraffic)) bad.push('allows unencrypted connections everywhere');
  const full = (n) => (`${n}`.startsWith('.') ? APP + n : `${n}`);
  for (const e of els.filter((x) => ['activity', 'activity-alias', 'service', 'receiver', 'provider'].includes(x.tag) && yes(x.at.exported))) {
    if (!OPEN.includes(full(e.at.name)) && !ONLY_ANDROID.includes(e.at.permission)) bad.push(`other apps can reach ${e.tag} ${full(e.at.name)}`);
  }
  return bad;
}

export const secretsIn = (bytes) => SECRETS.filter(([, re]) => re.test(bytes.toString('latin1'))).map(([what]) => what);

/** The smallest page size a native library's parts are laid out for (64-bit ELF), or null for anything else */
export function pageSize(b) {
  if (b.length < 64 || b.readUInt32BE(0) !== 0x7f454c46 || b[4] !== 2) return null;
  const at = Number(b.readBigUInt64LE(32)), size = b.readUInt16LE(54), n = b.readUInt16LE(56);
  const load = [];
  for (let i = 0; i < n; i++) if (b.readUInt32LE(at + i * size) === 1) load.push(Number(b.readBigUInt64LE(at + i * size + 48)));
  return load.length ? Math.min(...load) : null;
}

function main(apk) {
  const tools = path.join(process.env.ANDROID_HOME, 'build-tools'), newest = fs.readdirSync(tools).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  const run = (cmd, ...args) => execFileSync(cmd, args, { maxBuffer: 1 << 30 }), tool = (t) => path.join(tools, newest, t);
  const els = manifest(run(tool('aapt2'), 'dump', 'xmltree', '--file', 'AndroidManifest.xml', apk).toString());
  if (!els.some((e) => e.tag === 'application')) throw new Error('The manifest could not be read');
  const bad = manifestProblems(els);
  const files = run('unzip', '-Z1', apk).toString().trim().split('\n');
  const google = files.length && els.some((e) => e.at.permission === 'com.google.android.c2dm.permission.SEND'); // built with the Firebase file: its public key is in the app, as Firebase means it to be
  let libs = 0;
  for (const f of files) {
    if (/\.(jks|keystore|p12|pem)$|google-services\.json$|key\.properties$|\.env$/i.test(f)) bad.push(`holds ${f}`);
    const b = run('unzip', '-p', apk, f.replace(/[[\]*?\\]/g, '\\$&'));
    for (const s of secretsIn(Buffer.from(b))) if (!(google && s === 'a Google key')) bad.push(`${f} holds ${s}`);
    if (/^lib\/(arm64-v8a|x86_64)\/.*\.so$/.test(f)) {
      libs++;
      const p = pageSize(b);
      if (p === null || p < 16384) bad.push(`${f} does not support 16 KB pages (${p})`);
    }
  }
  if (!libs) bad.push('no 64-bit libraries found');
  try {
    run(tool('zipalign'), '-c', '-P', '16', '4', apk);
  } catch {
    bad.push('its libraries are not placed for 16 KB pages (zipalign)');
  }
  console.log(`${files.length} files, ${libs} 64-bit libraries, ${els.filter((e) => /^uses-permission/.test(e.tag)).length} permissions looked at`);
  for (const b of bad) console.log(`PROBLEM  ${b}`);
  if (!bad.length) console.log('Nothing wrong found in the built app');
  process.exit(bad.length ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.argv[2]);
