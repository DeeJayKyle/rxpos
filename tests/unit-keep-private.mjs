// Pharmacies' figures stay out of a public log (tools/keep-private.mjs), and every workflow that reads them uses it.
import fs from 'node:fs';
import { mayPrint } from '../tools/keep-private.mjs';
let ok = 0, bad = 0;
const check = (n, v) => { v ? ok++ : bad++; console.log(`${v ? 'ok   ' : 'FAIL '} ${n}`); };
const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'a/b' }, answers = (status) => async () => ({ status });
check('a public repository: not printed', !(await mayPrint(env, answers(200))));
check('a private one: printed', await mayPrint(env, answers(404)));
check('GitHub busy or unreachable: not printed', !(await mayPrint(env, answers(429))) && !(await mayPrint(env, async () => { throw new Error('offline'); })));
check("a person's own computer: printed", await mayPrint({}, answers(200)));
const dir = new URL('../.github/workflows/', import.meta.url);
const bare = fs.readdirSync(dir).flatMap((f) => fs.readFileSync(new URL(f, dir), 'utf8').split('\n')
  .filter((l) => /node tools\/(stock-audit|purchase-trace|cost-check|cost-restore|delivery-repack|owner-fixes|roles-reset|window-check|stock-repair)\.mjs/.test(l) && !/keep-private/.test(l) && !/^\s*#/.test(l)).map((l) => f + ': ' + l.trim()));
check('every workflow that prints pharmacy figures goes through it ' + bare.join(' | '), !bare.length);
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
