// The sync tests (test/cloud) against today's cloud code, run on this machine: `wrangler dev` with an empty, throw-away
// database, started the way tests/run-all.mjs does. Fictional pharmacies only; it never talks to the live cloud.
//   npm ci                                       once, at the root
//   node apps/android/tool/cloud-tests.mjs [test file, default test/cloud/real_cloud_test.dart]
/* global console, fetch */
import process from 'node:process';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), root = path.resolve(app, '..', '..');
const PORT = '8791', BASE = `http://127.0.0.1:${PORT}`, OWNER = 'local-owner-key-0123456789abcdef';
if (await fetch(`${BASE}/api/health`).then(() => true, () => false)) { console.error(`Something already answers on port ${PORT}: stop it first.`); process.exit(1); }
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-cloud-')); // left for the system's own clean-up
// Workers AI only runs on Cloudflare: the local cloud starts from a copy of the config without it (ignored by git)
const cfg = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*"ai":.*$/m, '');
fs.writeFileSync(path.join(root, 'wrangler.test.jsonc'), cfg);
const site = path.join(root, 'dist');
if (!fs.existsSync(site)) { fs.mkdirSync(site); fs.writeFileSync(path.join(site, 'index.html'), 'local test cloud'); } // the website isn't needed here
const log = fs.openSync(path.join(state, 'cloud.log'), 'w');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
delete env.CLOUDFLARE_API_TOKEN;
const vars = ['DB_BACKEND:', 'SYNC_KEY:local-test-sync-key-0123456789abcdef', `OWNER_KEY:${OWNER}`, `PUBLIC_URL:${BASE}`, 'TEST_CLOUD:1', 'SNAPSHOT_CHUNK:40', 'PBKDF2_ITER:150000'];
const cloud = spawn(process.execPath, [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '-c', 'wrangler.test.jsonc', '--port', PORT, '--persist-to', state, ...vars.flatMap((v) => ['--var', v])],
  { cwd: root, env, stdio: ['ignore', log, log] });
let code = 1;
try {
  let up = false;
  for (let i = 0; i < 90 && !up && cloud.exitCode === null; i++) { up = await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false); if (!up) await wait(1000); }
  if (!up) console.error(`The local cloud did not start:\n${fs.readFileSync(path.join(state, 'cloud.log'), 'utf8').slice(-3000)}`);
  else code = await new Promise((done) => spawn('flutter', ['test', '--reporter', 'expanded', process.argv[2] || 'test/cloud/real_cloud_test.dart'], { cwd: app, stdio: 'inherit', env: { ...env, RXPOS_CLOUD: BASE, RXPOS_OWNER_KEY: OWNER } }).on('exit', (c) => done(c ?? 1)));
} finally {
  cloud.kill('SIGTERM');
}
process.exit(code);
