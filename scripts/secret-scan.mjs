// No server secret may reach a device (23 Dec 2026): fails when the name of one, or a Google API key itself, is in the
// app's code or in anything built from it. .github/workflows/security-check.yml runs it on every push and pull request.
//   node scripts/secret-scan.mjs [folder …]      (default: src electron android plugins website/src dist)
import fs from 'node:fs';
import path from 'node:path';

export const NAMES = ['GEMINI_API_KEY', 'OWNER_KEY', 'SYNC_KEY', 'MTN_API_KEY', 'AIRTEL_CLIENT_SECRET'];
const FIND = new RegExp(`${NAMES.join('|')}|AIza[0-9A-Za-z_-]{35}`, 'g');
const SKIP = new Set(['node_modules', '.gradle', '.git']);
/** What is wrong in one file's bytes: [{ what, line }]. A key itself is never printed whole. */
export const findIn = (text) => [...text.matchAll(FIND)].map((m) => ({ what: m[0].startsWith('AIza') ? 'a Google API key (AIza…)' : m[0], line: text.slice(0, m.index).split('\n').length }));

export function scan(roots) {
  const hits = []; let files = 0;
  const walk = (p) => {
    const st = fs.lstatSync(p);
    if (st.isDirectory()) { for (const f of fs.readdirSync(p)) if (!SKIP.has(f)) walk(path.join(p, f)); return; }
    if (!st.isFile()) return;
    files++;
    for (const h of findIn(fs.readFileSync(p, 'latin1'))) hits.push({ file: p, ...h }); // latin1: every byte, binary files too
  };
  for (const r of roots) if (fs.existsSync(r)) walk(r);
  return { hits, files };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const given = process.argv.slice(2);
  for (const r of given) if (!fs.existsSync(r)) { console.error(`Nothing to check at ${r}: build first?`); process.exit(1); }
  const { hits, files } = scan(given.length ? given : ['src', 'electron', 'android', 'plugins', 'website/src', 'dist']);
  for (const h of hits) console.error(`${h.file}:${h.line}: ${h.what}`);
  if (hits.length) { console.error(`\n${hits.length} found. These belong only in the cloud (worker/, Cloudflare secrets) or the hub's own settings.`); process.exit(1); }
  console.log(`No server secret in ${files} files.`);
}
