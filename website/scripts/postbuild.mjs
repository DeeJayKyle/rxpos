// After `astro build`: the site's strict Content-Security-Policy (public/_headers: script-src 'self') runs no inline
// script, so each inline <script> Astro wrote becomes a small file named by its content (cached for good, like
// /assets/). Order and timing stay the same: they are ordinary blocking scripts in the same places.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const out = path.resolve(import.meta.dirname, '../../dist/site');
const page = path.join(out, 'index.html');
let html = fs.readFileSync(page, 'utf8');
let n = 0;
html = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, code) => {
  const name = 'inline-' + crypto.createHash('sha256').update(code).digest('hex').slice(0, 12) + '.js';
  fs.writeFileSync(path.join(out, '_astro', name), code);
  n++;
  return `<script src="/site/_astro/${name}"></script>`;
});
if (/<script>/.test(html)) throw new Error('an inline script is left in the page');
fs.writeFileSync(page, html);
for (const f of fs.readdirSync(out)) if (/^content-.*\.mjs$/.test(f)) fs.rmSync(path.join(out, f));
console.log(`site: ${n} inline scripts moved to files; ${(html.length / 1024).toFixed(0)} KB page`);
