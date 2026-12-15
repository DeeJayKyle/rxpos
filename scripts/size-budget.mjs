// 1.42 (review item 28): the first download's size limit, checked on every build (npm run build). A phone on a slow
// line opens the app with these files (the page's own script and style, and React); anything else loads when used.
// Raising a limit is a decision: say why in the commit.
import fs from 'node:fs';
import zlib from 'node:zlib';
// 1.44 (15 Dec 2026): styles 80 → 90 KB for the RxPos Pro look (styles/pro.css, about 8 KB compressed), which every
// page uses from the first screen; the total limit stays at 350 KB
const BUDGET = { js: 215_000, css: 90_000, total: 350_000 }; // bytes, compressed (1.42: 192 KB + 59 KB, 73 KB)
const html = fs.readFileSync('dist/index.html', 'utf8');
const files = [...new Set([...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];
const size = { js: 0, css: 0, total: 0 };
for (const f of files) {
  const gz = zlib.gzipSync(fs.readFileSync('dist/' + f)).length;
  const kind = f.endsWith('.css') ? 'css' : 'js';
  if (kind === 'js' && !/\/react-/.test(f)) size.js = Math.max(size.js, gz); // the app's own entry script
  if (kind === 'css') size.css += gz;
  size.total += gz;
}
const over = Object.keys(BUDGET).filter((k) => size[k] > BUDGET[k]);
const kb = (n) => (n / 1000).toFixed(0) + ' KB';
console.log(`First download: app script ${kb(size.js)} (limit ${kb(BUDGET.js)}), styles ${kb(size.css)} (${kb(BUDGET.css)}), in all ${kb(size.total)} (${kb(BUDGET.total)}), compressed`);
if (over.length) { console.error('Over the size limit: ' + over.join(', ') + '. Load the new code only when it is used (React lazy / import()), or raise the limit in scripts/size-budget.mjs and say why.'); process.exit(1); }
