// The Windows shell (electron/*.cts, TypeScript) as the JavaScript Electron loads (electron/*.cjs): each file's types
// are blanked out by Node's own type stripper (Node 22.13+), so every other character stays where it was (no
// bundling: requires and paths stay as written, and the rebuild's stage-shell patches still find their lines). Run by every `vite build`
// (vite.config.js), `npm run electron` and the rebuild's stage-shell, so the .cjs files are never stale.
// The .cjs files are generated: they are not in git (.gitignore).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'electron');

export function buildElectron() {
  const built = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.cts'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = stripTypeScriptTypes(src, { mode: 'strip' });
    const out = f.replace(/\.cts$/, '.cjs');
    fs.writeFileSync(path.join(dir, out), code);
    built.push(out);
  }
  return built;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log('built', buildElectron().join(', '));
