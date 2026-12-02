// The live cloud code (../../worker/index.js, imported read-only) on throw-away local libSQL files, for the rebuild's
// sync tests. Like worker/test-harness.mjs, plus a TOKEN_SECRET (that harness's 31-character SYNC_KEY is now too short
// for the Worker to sign sign-in passes, so /api/login fails there). Test-only keys; never a real pharmacy.
//   node test/cloud-harness.mjs <port> <dataDir>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import { createRequire } from 'node:module';
import worker from '../../worker/index.js';
import { d1FromLibsql } from '../../worker/libsql-d1.js';

const { createClient } = createRequire(new URL('../../package.json', import.meta.url))('@libsql/client');
crypto.subtle.timingSafeEqual ??= (a, b) => nodeCrypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const [port = '8792', dir = '.cloud'] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
const file = (n) => 'file:' + path.resolve(dir, n);
const env = {
  DB: d1FromLibsql(createClient({ url: file('d1.db') })),
  DB_BACKEND: '',
  SYNC_KEY: 'rebuild-test-sync-key-0123456789abcdef',
  TOKEN_SECRET: 'rebuild-test-token-secret-'.padEnd(48, 'x'),
  OWNER_KEY: 'local-owner-key-0123456789abcdef',
  ASSETS: { fetch: () => new Response('app', { headers: { 'Content-Type': 'text/html' } }) },
};
const ctx = { waitUntil: (p) => { Promise.resolve(p).catch(() => {}); }, passThroughOnException() {} };
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await worker.fetch(new Request('http://localhost:' + port + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env, ctx);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(Number(port), '127.0.0.1', () => console.log(`harness on ${port}`));
