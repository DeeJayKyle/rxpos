// Fails if anything outside this app differs from main (compared with the merge base), committed or not.
//   node apps/android/tool/check-paths.mjs [main ref, default origin/main]
/* global console */
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
export const allowed = (f) => f.startsWith('apps/android/') || f === '.github/workflows/android-v2.yml';

const ref = process.argv[2] || 'origin/main';
const base = git('merge-base', 'HEAD', ref).trim();
// --no-renames: a file moved out of another folder shows there as deleted
const changed = git('diff', '--name-only', '--no-renames', '-z', base).split('\0');
const added = git('ls-files', '--others', '--exclude-standard', '-z').split('\0');
const files = [...changed, ...added].filter(Boolean);
const wrong = files.filter((f) => !allowed(f));
if (wrong.length) {
  console.error(`Only apps/android/** and .github/workflows/android-v2.yml may differ from main. These do too:\n  ${wrong.join('\n  ')}`);
  process.exit(1);
}
const secret = files.filter((f) => /\.(jks|keystore|p12)$|(^|\/)(google-services\.json|key\.properties)$/.test(f));
if (secret.length) {
  console.error(`Never commit keys:\n  ${secret.join('\n  ')}`);
  process.exit(1);
}
console.log(`Paths: only this app differs from main (${files.length} files, since ${base.slice(0, 9)}).`);
