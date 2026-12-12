// Unit test: the cloud starts the nightly backup on time, once a night (worker/backupstart.ts, 1.42 item 11).
import { inBackupWindow, startBackup } from '../worker/backupstart.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };

// a tiny owner_config stand-in
const cfg = new Map();
const db = { prepare: (sql) => ({ bind: (...a) => ({
  first: async () => cfg.get(a[0]) ?? null,
  run: async () => { if (/INSERT/.test(sql)) cfg.set(a[0], a[1]); },
}) }) };
let calls = [];
const github = (status) => async (url, init) => { calls.push({ url, init }); return { status }; };
const at = new Date('2026-12-12T22:40:00Z');

check('22:40 UTC is in the window', inBackupWindow(at));
check('22:59 UTC is in the window', inBackupWindow(new Date('2026-12-12T22:59:00Z')));
check('22:35 and 23:00 UTC are not', !inBackupWindow(new Date('2026-12-12T22:35:00Z')) && !inBackupWindow(new Date('2026-12-12T23:00:00Z')));

let r = await startBackup({}, db, { now: at, fetch: github(204) });
check('without a token nothing is asked', r.skipped && calls.length === 0, JSON.stringify(r));

r = await startBackup({ GITHUB_BACKUP_TOKEN: 't' }, db, { now: at, fetch: github(500) });
check('a refusal is reported and not recorded (tried again in 5 minutes)', r.error && !cfg.has('backup_started'), JSON.stringify(r));

calls = [];
r = await startBackup({ GITHUB_BACKUP_TOKEN: 't' }, db, { now: new Date('2026-12-12T22:45:00Z'), fetch: github(204) });
const c = calls[0];
check('asks GitHub to run backup.yml on main', c && /repos\/DeeJayKyle\/rxpos\/actions\/workflows\/backup\.yml\/dispatches$/.test(c.url) && JSON.parse(c.init.body).ref === 'main' && c.init.headers.Authorization === 'Bearer t', c?.url);
check('records the night it started', r.started === '2026-12-12' && cfg.get('backup_started') === '2026-12-12', JSON.stringify(r));

calls = [];
r = await startBackup({ GITHUB_BACKUP_TOKEN: 't' }, db, { now: new Date('2026-12-12T22:50:00Z'), fetch: github(204) });
check('only once a night', r.skipped === 'already started' && calls.length === 0, JSON.stringify(r));

calls = [];
r = await startBackup({ GITHUB_BACKUP_TOKEN: 't' }, db, { now: new Date('2026-12-13T22:40:00Z'), fetch: github(204) });
check('the next night starts again', r.started === '2026-12-13' && calls.length === 1, JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
