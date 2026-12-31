// Known security problems in the packages the app is built from (pub.dev's advisories, for the exact versions in pubspec.lock).
//   node apps/android/tool/check-advisories.mjs
/* global console, process, URL */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

const ask = promisify(execFile);

const lock = fs.readFileSync(new URL('../pubspec.lock', import.meta.url), 'utf8');
const used = [...lock.matchAll(/^ {2}(\w+):\n(?: {4}.*\n)*? {4}source: hosted\n {4}version: "([^"]+)"/gm)].map((m) => [m[1], m[2]]);
if (used.length < 50) throw new Error(`Only ${used.length} packages read from pubspec.lock`);
let bad = 0, failed = 0;
const waiting = [...used];
async function look() {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [name, version] = next;
    try {
      const { stdout } = await ask('curl', ['-sSf', '--retry', '3', '--max-time', '30', `https://pub.dev/api/packages/${name}/advisories`], { maxBuffer: 1 << 26 });
      for (const a of JSON.parse(stdout).advisories ?? []) {
        if (a.withdrawn || !(a.affected ?? []).some((x) => (x.versions ?? []).includes(version))) continue;
        bad++;
        console.log(`PROBLEM  ${name} ${version}: ${a.summary ?? a.id} (${(a.aliases ?? [a.id]).join(', ')})`);
      }
    } catch {
      failed++;
    }
  }
}
await Promise.all(Array.from({ length: 10 }, look));
console.log(`${used.length} packages looked up, ${bad} with a known problem${failed ? `, ${failed} could not be asked about` : ''}`);
process.exit(bad || failed ? 1 : 0);
