// Turns BUILT into PROVED in docs/features-state.json, only for an item that names its test and only when that test ran
// and passed in the last full run (bash tool/test.sh, logs in build/test-logs). Nothing is guessed: an item that names no
// test, or one that didn't run, failed or was skipped whole, is listed and stays as it is.
//   node apps/android/tool/prove-features.mjs [--write]
/* global console */
import process from 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), logs = path.join(app, 'build', 'test-logs');
const file = path.join(app, 'docs', 'features-state.json'), states = JSON.parse(fs.readFileSync(file, 'utf8'));

// what each test file did: { 'test/x_test.dart': { passed, failed, skipped } }
const ran = {}, all = fs.readdirSync(logs).filter((f) => f.endsWith('.json'));
for (const f of all) {
  const suites = {}, tests = {};
  for (const l of fs.readFileSync(path.join(logs, f), 'utf8').split('\n')) {
    if (!l.startsWith('{')) continue;
    const e = JSON.parse(l);
    if (e.type === 'suite') suites[e.suite.id] = path.relative(app, e.suite.path);
    else if (e.type === 'testStart') { tests[e.test.id] = suites[e.test.suiteID]; (ran[suites[e.test.suiteID]] ??= { passed: 0, failed: 0, skipped: 0, open: 0 }).open++; }
    else if (e.type === 'testDone') {
      const r = ran[tests[e.testID]];
      r.open--;
      if (e.result !== 'success') r.failed++;
      else if (e.skipped) r.skipped++;
      else if (!e.hidden) r.passed++;
    }
  }
}
const files = Object.keys(ran), day = fs.statSync(path.join(logs, all[0])).mtime;
const date = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const inTests = fs.existsSync(path.join(app, 'cases')) ? fs.readdirSync(path.join(app, 'test', 'cases')).map((f) => [f, fs.readFileSync(path.join(app, 'test', 'cases', f), 'utf8')]) : [];

// the test files a note names: a file, a folder, or the shared cases, through the test that reads them
const testsIn = (note) => {
  const out = new Set(), lost = [];
  for (const [t] of note.matchAll(/cases\/[\w-]+\.json|test\/[\w/]+(?:\.dart)?|\b\w+_test(?:\.dart)?\b/g)) {
    const hit = t.startsWith('cases/')
      ? inTests.filter(([, s]) => s.includes(path.basename(t)) || s.includes(`'${path.basename(t, '.json')}'`)).map(([f]) => 'test/cases/' + f)
      : files.filter((f) => f === t || f === t + '.dart' || f.startsWith(t.replace(/\/$/, '') + '/') || (!t.includes('/') && path.basename(f, '.dart') === t.replace(/\.dart$/, '')));
    if (!hit.length) lost.push(t);
    hit.forEach((f) => out.add(f));
  }
  return [[...out], lost];
};

let proved = 0;
const open = [];
for (const [id, [state, note = '']] of Object.entries(states)) {
  if (state !== 'BUILT') continue;
  const [t, lost] = testsIn(note);
  const why = !t.length ? (lost.length ? 'not in the last run: ' + lost.join(', ') : 'names no test')
    : lost.length ? 'not in the last run: ' + lost.join(', ')
      : t.map((f) => (!ran[f] ? `${f} did not run` : ran[f].failed || ran[f].open ? `${f} failed` : !ran[f].passed ? `${f} was skipped` : '')).filter(Boolean).join(', ');
  if (why) { open.push(`${id}: ${why}`); continue; }
  const n = t.reduce((a, f) => a + ran[f].passed, 0);
  states[id] = ['PROVED', `${note} · flutter test ${t.length > 4 ? t.slice(0, 4).join(' ') + ` and ${t.length - 4} more` : t.join(' ')}: ${n} passed (${date})`];
  proved++;
}
if (process.argv.includes('--write')) fs.writeFileSync(file, JSON.stringify(states, null, 1) + '\n');
console.log(open.join('\n'));
console.log(`${proved} proved by the last full run, ${open.length} still BUILT${process.argv.includes('--write') ? '' : ' (nothing written: --write)'}`);
