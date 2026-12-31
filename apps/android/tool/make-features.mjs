// Writes docs/FEATURES.md from today's code (src/, worker/, root docs/RELEASE-NOTES.md) and the owner's areas
// (tool/feature-areas.txt). States live in docs/features-state.json: { "<id>": ["PROVED", "command: result"] };
// anything not there is TODO. ["OUT", "why"] is an entry that isn't part of this app (Windows, the website, the Owner
// Console, the cloud alone): listed at the end with its reason, and never counted.   node apps/android/tool/make-features.mjs [--check]
/* global console */
import process from 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), root = path.join(app, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const states = JSON.parse(fs.readFileSync(path.join(app, 'docs', 'features-state.json'), 'utf8'));
const STATES = ['TODO', 'BUILT', 'PROVED', 'NEEDS DEVICE', 'OWNER STEP', 'CLOUD CHANGE'];
const cell = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

// today's tests, by the source files they name
const tests = fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.mjs')).map((f) => [f, read('tests/' + f)]);
const testFor = (src, page) => {
  const name = path.basename(src || '').replace(/\.tsx?$/, '');
  const hit = name && src !== '-' ? tests.filter(([, s]) => new RegExp(`[/'"]${name}\\.(ts|tsx|js)\\b`).test(s)).map(([f]) => f) : [];
  const byPage = page && page !== '/' ? tests.filter(([, s]) => s.includes(`#${page}'`) || s.includes(`'${page}'`)).map(([f]) => f) : [];
  return [...new Set([...hit, ...byPage])].slice(0, 2).join(', ') || '-';
};
// what a source file says about itself: its opening comment
const about = (src) => {
  const f = 'src/' + src;
  if (src === '-' || !fs.existsSync(path.join(root, f))) return '';
  const lines = [];
  for (const l of read(f).split('\n').slice(0, 12)) { const m = /^\s*\/\/ ?(.*)/.exec(l); if (m) lines.push(m[1]); else if (lines.length) break; }
  const text = lines.join(' ').replace(/\s+/g, ' ');
  return text.length > 200 ? text.slice(0, 197).replace(/\s\S*$/, '') + '…' : text;
};

const outside = [], out = [], count = Object.fromEntries(STATES.map((s) => [s, 0])), seen = new Set();
let problems = 0;
const row = (id, cols) => {
  if (seen.has(id)) { console.error('two items share the id ' + id); problems++; }
  seen.add(id);
  const [state, proof = ''] = states[id] || ['TODO'];
  if (state === 'OUT') {
    if (!proof) { console.error(`${id}: OUT without its reason`); problems++; }
    outside.push('| ' + [`\`${id}\``, cols.find((c) => String(c).length > 12) || cols[0], proof].map(cell).join(' | ') + ' |');
    return;
  }
  if (!STATES.includes(state) || (state === 'PROVED' && !proof)) { console.error(`${id}: bad state, or PROVED without its proof`); problems++; }
  count[state]++;
  out.push('| ' + [`\`${id}\``, ...cols, state + (proof ? `: ${proof}` : '')].map(cell).join(' | ') + ' |');
};
const table = (title, heads, note = '') => {
  const h = ['Id', ...heads, 'State'];
  out.push('', `## ${title}`, '', ...(note ? [note, ''] : []), '| ' + h.join(' | ') + ' |', '|' + '---|'.repeat(h.length));
};

// the 57 menu pages
const code = read('src/App.tsx'), nav = code.slice(code.indexOf('const NAV = ['), code.indexOf('MENU_PAGES.push'));
const pageFile = {};
const vars = Object.fromEntries([...code.matchAll(/const (\w+) = \(\) => import\('\.\/(pages\/\w+\.tsx)'\)/g)].map((m) => [m[1], m[2]]));
for (const m of code.matchAll(/(\w+): page\((?:\(\) => import\('\.\/(pages\/\w+\.tsx)'\)|(\w+))/g)) pageFile[m[1]] = m[2] || vars[m[3]];
const pages = [...nav.matchAll(/\['(\/[a-z/-]*)', '([^']+)', \w+, (?:'(\w+)'|null), (?:'\w+'|null), <P\.(\w+)[^>]*\/>(?:, ((?:\[[^\]]*\]|'[^']*'|null)))?(?:, '(\w+)')?\]/g)]
  .map((m) => ({ to: m[1], label: m[2], key: m[3] || '', file: pageFile[m[4]], perm: (m[5] || 'null').replace(/[[\]']/g, '').replace('null', 'everyone').replace(/, /g, ' or '), feature: m[6] || '' }));
if (pages.length !== 57) { console.error(`expected 57 menu pages, found ${pages.length}`); problems++; }
const who = Object.fromEntries(pages.map((p) => [p.to, p.perm]));
const copied = fs.readFileSync(path.join(app, 'lib/core/presentation/screens.dart'), 'utf8');

table('The owner\'s areas (section 8)', ['What the user sees', 'The rule', 'Who', 'Offline', 'Source', 'Today\'s test']);
let area = '';
for (const line of fs.readFileSync(path.join(app, 'tool', 'feature-areas.txt'), 'utf8').split('\n')) {
  if (line.startsWith('## ')) { area = line.slice(3); continue; }
  if (!line.trim() || line.startsWith('#')) continue;
  const [name, src, page, offline] = line.split(' | ').map((x) => x.trim());
  if (src !== '-' && !fs.existsSync(path.join(root, 'src', src))) { console.error(`${name}: src/${src} is not there`); problems++; }
  row(`${slug(area)}/${slug(name)}`, [`${area}: ${name}`, about(src), who[page] || 'everyone', offline, src === '-' ? 'new' : 'src/' + src, testFor(src, page)]);
}

table('Menu pages', ['What the user sees', 'The rule', 'Who', 'Offline', 'Source', 'Today\'s test', 'In the copied app'], 'The rule: the feature switch and shortcut. "In the copied app": a page of version 1.21 is there; it still has to be brought up to today.');
for (const p of pages) row(`page:${p.to}`, [p.label, [p.feature && `feature "${p.feature}"`, p.key && `key ${p.key}`].filter(Boolean).join(', ') || '-', p.perm, 'yes', 'src/' + p.file, testFor('-', p.to), copied.includes(`'${p.to}'`) ? 'yes' : 'no']);

const store = read('src/store.tsx');
const tables = [...store.slice(store.indexOf('export const TABLES'), store.indexOf('const PARTS')).replace(/\/\/.*/g, '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
const dartStore = fs.readFileSync(path.join(app, 'lib/core/data/record_store.dart'), 'utf8');
const dartTables = dartStore.slice(dartStore.indexOf('syncedTables'), dartStore.indexOf('];', dartStore.indexOf('syncedTables')));
table(`Record types (${tables.length})`, ['Record type', 'Source', 'In the copied app']);
for (const t of tables) row(`table:${t}`, [t, 'src/store.tsx', dartTables.includes(`'${t}'`) ? 'yes' : 'no']);

const access = read('src/access.ts'), permText = access.slice(access.indexOf('PERMISSIONS'), access.indexOf('COST_PERMS'));
const perms = [...permText.matchAll(/\['([a-z_.]+)', ("[^"]+"|'(?:[^'\\]|\\.)+')\]/g)].map((m) => [m[1], m[2].slice(1, -1).replace(/\\'/g, "'")]);
const dartPerms = fs.readFileSync(path.join(app, 'lib/core/rules/permissions.dart'), 'utf8');
table(`Permissions (${perms.length})`, ['Permission', 'What it allows', 'Source', 'In the copied app']);
for (const [k, label] of perms) row(`perm:${k}`, [k, label, 'src/access.ts', dartPerms.includes(`'${k}'`) ? 'yes' : 'no']);

const feats = [...access.slice(access.indexOf('export const FEATURES'), access.indexOf('OFF_BY_DEFAULT')).matchAll(/\['(\w+)', '([^']+)'(?:, '([^']+)')?/g)];
table(`Feature switches (${feats.length})`, ['Switch', 'What it covers', 'Note', 'Source']);
for (const m of feats) row(`feature:${m[1]}`, [m[1], m[2], m[3] || '-', 'src/access.ts']);

// every settings field the app reads or writes, with the first file that names it
const srcFiles = fs.readdirSync(path.join(root, 'src'), { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f)).sort();
const keys = new Map(), files = new Set(['css', 'js', 'ts', 'updatedAt']); // settings.css, settings.ts: files, not settings; updatedAt is the record's own
for (const f of srcFiles) for (const m of read('src/' + f).matchAll(/\bsettings\??\.([a-z]\w+)\b(?!\()/g)) if (!files.has(m[1]) && !keys.has(m[1])) keys.set(m[1], f);
table(`Pharmacy settings (${keys.size})`, ['Setting', 'First used in'], 'Who: Settings & payment methods (`settings.manage`).');
for (const [k, f] of [...keys].sort()) row(`setting:${k}`, [k, 'src/' + f]);

const map = read('src/keymap.ts'), actions = [...map.matchAll(/\[\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']*)'\s*\]/g)];
table(`Keyboard shortcuts (${actions.length})`, ['Action', 'Group', 'Default key', 'Source']);
for (const m of actions) row(`key:${m[1]}`, [m[2], m[3], m[4] || '-', 'src/keymap.ts']);

const themes = [...read('src/themes.ts').matchAll(/\b(?:T|duo|trio)\('([\w-]+)',\s*("[^"]+"|'[^']+')/g)].map((m) => [m[1], m[2].slice(1, -1)]);
table(`Themes (${themes.length})`, ['Theme', 'Source']);
for (const [id, name] of new Map(themes)) row(`theme:${id}`, [name, 'src/themes.ts']);

const routes = new Map();
for (const f of fs.readdirSync(path.join(root, 'worker')).filter((x) => x.endsWith('.ts')).sort())
  for (const m of read('worker/' + f).matchAll(/(?:path === |startsWith\()'(\/api\/[a-z/-]+)'/g)) if (!routes.has(m[1])) routes.set(m[1], f);
table(`Cloud routes (${routes.size})`, ['Route', 'Source', 'For this app'], 'The owner\'s own routes stay on the web.');
for (const [r, f] of [...routes].sort()) row(`api:${r}`, [r, 'worker/' + f, /^\/api\/(owner|trial|contact)/.test(r) ? 'web only' : 'yes']);

table('Release notes', ['Version', 'What changed'], 'Every entry of root docs/RELEASE-NOTES.md, newest first. An entry about Windows, the website, the cloud itself or the Owner Console needs nothing here; it is marked when its area is done.');
let version = '', bullet = null, n = 0;
const flush = () => { if (bullet) { const t = bullet.join(' ').replace(/\*\*/g, ''); row(`note:${version}-${++n}`, [version, t.length > 260 ? t.slice(0, 257).replace(/\s\S*$/, '') + '…' : t]); } bullet = null; };
for (const l of read('docs/RELEASE-NOTES.md').split('\n')) {
  const h = /^## (?:RxPOS )?(.+?)(?: · .*)?$/.exec(l);
  if (h) { flush(); version = slug(h[1]).replace(/(\d)-(?=\d)/g, '$1.'); n = 0; } else if (/^\s*- /.test(l)) { flush(); bullet = [l.replace(/^\s*- /, '')]; } else if (bullet && /^\s+\S/.test(l)) bullet.push(l.trim()); else flush();
}
flush();
out.push('', `## Not part of this app (${outside.length})`, '', 'Entries about Windows, the website, the Owner Console, the build or the cloud alone. They are not counted above.', '', '| Id | What | Why |', '|---|---|---|', ...outside);

for (const id of Object.keys(states)) if (!seen.has(id)) { console.error('a state for an item that is not in the list: ' + id); problems++; }
const total = Object.values(count).reduce((a, b) => a + b, 0);
const head = ['# What the new app must do', '', 'Made by `node apps/android/tool/make-features.mjs` from today\'s code; don\'t edit it. States are in `features-state.json`.', '',
  `**${total} items:** ` + STATES.map((s) => `${s} ${count[s]}`).join(' · ')];
const text = [...head, ...out, ''].join('\n'), file = path.join(app, 'docs', 'FEATURES.md');
if (problems) process.exit(1);
if (process.argv.includes('--check')) {
  if (fs.readFileSync(file, 'utf8') !== text) { console.error('docs/FEATURES.md is out of date: node apps/android/tool/make-features.mjs'); process.exit(1); }
} else fs.writeFileSync(file, text);
console.log(head[4].replace(/\*\*/g, ''));
