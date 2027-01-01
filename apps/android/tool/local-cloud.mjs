// Today's cloud code on this machine: `wrangler dev` with an empty, throw-away database, started the way
// tests/run-all.mjs does. Fictional pharmacies only; it never talks to the live cloud.
/* global fetch */
import process from 'node:process';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

export const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), root = path.resolve(process.env.CLOUD_CODE || path.resolve(app, '..', '..')); // CLOUD_CODE: another checkout, to try a cloud change before it is merged
const OWNER = 'local-owner-key-0123456789abcdef';

/** Starts it on [port] (its debugging port is 1000 higher, so two can start side by side); [env] is what the Flutter tests need to find it. Throws when it doesn't start. */
export async function startCloud(port) {
  const base = `http://127.0.0.1:${port}`;
  if (await fetch(`${base}/api/health`).then(() => true, () => false)) throw new Error(`Something already answers on port ${port}: stop it first.`);
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-cloud-')); // left for the system's own clean-up
  // Workers AI only runs on Cloudflare: the local cloud starts from a copy of the config without it (ignored by git)
  const cfg = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*"ai":.*$/m, '');
  fs.writeFileSync(path.join(root, 'wrangler.test.jsonc'), cfg);
  const site = path.join(root, 'dist');
  if (!fs.existsSync(site)) { fs.mkdirSync(site); fs.writeFileSync(path.join(site, 'index.html'), 'local test cloud'); } // for the sync tests, which don't need the website
  const log = fs.openSync(path.join(state, 'cloud.log'), 'w');
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  delete env.CLOUDFLARE_API_TOKEN;
  const vars = ['DB_BACKEND:', 'SYNC_KEY:local-test-sync-key-0123456789abcdef', `OWNER_KEY:${OWNER}`, `PUBLIC_URL:${base}`, 'TEST_CLOUD:1', 'SNAPSHOT_CHUNK:40', 'PBKDF2_ITER:150000'];
  const cloud = spawn(process.execPath, [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '-c', 'wrangler.test.jsonc', '--port', port, '--inspector-port', String(Number(port) + 1000), '--persist-to', state, ...vars.flatMap((v) => ['--var', v])],
    { cwd: root, env, stdio: ['ignore', log, log] });
  let up = false;
  for (let i = 0; i < 90 && !up && cloud.exitCode === null; i++) { up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false); if (!up) await wait(1000); }
  if (!up) { cloud.kill('SIGTERM'); throw new Error(`The local cloud did not start:\n${fs.readFileSync(path.join(state, 'cloud.log'), 'utf8').slice(-3000)}`); }
  return { base, env: { ...env, RXPOS_CLOUD: base, RXPOS_OWNER_KEY: OWNER }, stop: () => cloud.kill('SIGTERM') };
}
