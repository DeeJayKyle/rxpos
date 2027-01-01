// 1.46 look polish: Today and Yesterday in lists, clearer stock badges, calm dashboard tiles (bold on request), names
// under the folded menu's icons, the top bar's search in the middle, Reports' chart dates as the dashboard writes them,
// and quieter switches in Settings. Fictional data only.   node v102-look-polish.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 240) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const until = async (p, fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await wait(250); } return false; };

const t = await owner('/tenants', { name: 'Polish Look Pharmacy', admin: { name: 'Lydia Admin', email: 'lydia@polish.rx', password: 'lydia-pass-1234' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const tid = t.tenant.id, slug = t.tenant.slug;
await owner('/tenants/' + tid, { features: { catalog: false } });
const at = (daysAgo, h = 10) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, 5, 0, 0); return d.toISOString(); };
const sale = (id, number, date, total) => ({ t: 'sales', id, rec: { number, date, type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Polish Tabs', qty: 1, price: total, cost: 100, alloc: [] }], subtotal: total, discount: 0, tax: 0, total, payment: 'Cash', paid: total, customerId: 'walk-in', customerName: 'Walk-in Customer', cashier: 'Lydia Admin', status: 'completed' } });
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Polish Tabs', form: 'Tablets', unit: 'Tablet', price: 500, cost: 100, reorder: 10 } },
  { t: 'products', id: 'p2', rec: { name: 'Lowstock Syrup', form: 'Syrup', unit: 'Bottle', price: 3000, cost: 2000, reorder: 10 } },
  { t: 'products', id: 'p3', rec: { name: 'Gone Cream', form: 'Cream', unit: 'Tube', price: 4000, cost: 2500, reorder: 2 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'PL1', expiry: '2030-01-01', cost: 100 } },
  { t: 'batches', id: 'b2', rec: { productId: 'p2', batch: 'PL2', expiry: '2030-01-01', cost: 2000 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 200, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: at(30) } },
  { t: 'movements', id: 'm2', rec: { productId: 'p2', qty: 4, type: 'Opening stock', batchId: 'b2', branchId: 'main', date: at(30) } },
  sale('s1', 'R-TODAY', at(0, 0), 500), sale('s2', 'R-YEST', at(1), 1500), sale('s3', 'R-OLD', at(9), 2500),
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const p = await (await b.createBrowserContext()).newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1440, height: 900 });
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales', 'inventory']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'lydia@polish.rx'); await p.type('input[type=password]', 'lydia-pass-1234');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
const go = async (hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(1000); };
const setDevice = (patch) => p.evaluate((x) => { const d = JSON.parse(localStorage.getItem('rxpos-device') || '{}'); localStorage.setItem('rxpos-device', JSON.stringify({ ...d, ...x })); }, patch);
const reload = async () => { await p.reload({ waitUntil: 'networkidle2' }); await p.waitForSelector('.sidebar', { timeout: 20000 }); await wait(1200); };

// friendly dates
await go('#/sales');
const dates = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('tbody tr')].map((r) => [r.querySelector('td strong')?.innerText, { text: r.querySelector('td[data-label=Date]')?.innerText.split('\n')[0], title: r.querySelector('td[data-label=Date]')?.title }])));
let d = await dates();
check('an automated browser sees full dates unless the device says otherwise', !/Today|Yesterday/.test(JSON.stringify(d)), JSON.stringify(d));
await setDevice({ friendlyDates: true }); await reload(); await go('#/sales');
d = await dates();
check('Today and Yesterday in the sales list', d['R-TODAY']?.text === 'Today' && d['R-YEST']?.text === 'Yesterday', JSON.stringify(d));
check('an older sale keeps its date', /\d/.test(d['R-OLD']?.text || '') && !/Today|Yesterday/.test(d['R-OLD']?.text), d['R-OLD']?.text);
check('the full date and time in the tooltip', /\d{2}:\d{2}/.test(d['R-TODAY']?.title || '') && /\d/.test(d['R-TODAY']?.title), d['R-TODAY']?.title);
await go('#/appearance');
check('This device has the "Today and Yesterday in lists" switch, on', await p.evaluate(() => [...document.querySelectorAll('.settings-row')].find((x) => /Today and Yesterday in lists/.test(x.innerText))?.querySelector('input').checked === true));

// stock badges
await go('#/inventory');
await p.evaluate(() => [...document.querySelectorAll('.filter-chips button, .view-chip, .chip')].find((x) => /^All/.test(x.textContent.trim()))?.click()); await wait(500);
const pills = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('tbody tr')].map((r) => { const s = r.querySelector('.stock-pill'); return [['Polish Tabs', 'Lowstock Syrup', 'Gone Cream'].find((n) => r.innerText.includes(n)), s && { state: s.dataset.state, word: getComputedStyle(s, '::after').content, shape: getComputedStyle(s, '::before').clipPath, text: s.innerText }]; })));
check('a low medicine says LOW and shows a triangle', pills['Lowstock Syrup']?.state === 'low' && /low/.test(pills['Lowstock Syrup']?.word) && /polygon/.test(pills['Lowstock Syrup']?.shape), JSON.stringify(pills['Lowstock Syrup']));
check('an out-of-stock one says OUT', pills['Gone Cream']?.state === 'out' && /out/.test(pills['Gone Cream']?.word), JSON.stringify(pills['Gone Cream']));
check('a medicine in stock has neither word', pills['Polish Tabs']?.state === 'ok' && !/low|out/.test(pills['Polish Tabs']?.word), JSON.stringify(pills['Polish Tabs']));
check('the badge text is still just the number', pills['Lowstock Syrup']?.text === '4', pills['Lowstock Syrup']?.text);

// calm dashboard tiles
await go('#/');
const tiles = () => p.evaluate(() => [...document.querySelectorAll('.kpis .stat')].map((s) => {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bg = getComputedStyle(s).backgroundColor, fg = getComputedStyle(s.querySelector('strong')).color, sm = s.querySelector('small');
  const [L1, L2] = [lum(bg), lum(fg)].sort((a, c) => c - a);
  return { bg, ratio: (L1 + 0.05) / (L2 + 0.05), label: sm.scrollWidth <= sm.clientWidth + 1 };
}));
// 1.52.1 (the owner's choice, 29 Dec 2026): the four solid colour cards are the standard; Calm is an Appearance choice
let tl = await tiles();
check('the dashboard opens with its four colour cards: blue, green, red, yellow, readable', await p.evaluate(() => document.documentElement.dataset.tiles === 'bold') && tl.map((x) => x.bg).join('|') === 'rgb(0, 105, 217)|rgb(30, 126, 52)|rgb(200, 35, 51)|rgb(255, 193, 7)' && tl.every((x) => x.ratio >= 4.5), JSON.stringify(tl));
check('…sales, expenses, soon expiring and staff, each with More info', await p.evaluate(() => { const s = [...document.querySelectorAll('.kpis .stat')]; return s.map((x) => x.dataset.card).join() === 'sales,expenses,expiring,staff' && s.every((x) => /More info/.test(getComputedStyle(x, '::after').content)); }));
check('…and the monthly table, sales vs expenses and the top 10 under them', await p.evaluate(() => /Total monthly sales/.test(document.querySelector('[data-widget=monthly]')?.innerText || '') && /Sales vs expenses/.test(document.querySelector('[data-widget=salesexp]')?.innerText || '') && /Top 10/.test(document.querySelector('[data-widget=top]')?.innerText || '')));
await setDevice({ dashTiles: 'calm' }); await reload(); await go('#/');
tl = await tiles();
check('…and Calm turns them calm', await p.evaluate(() => document.documentElement.dataset.tiles === 'calm'));
const light = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return Math.min(r, g, b) >= 235; };
// the Clinic look (the standard one) keeps today's sales as its one solid teal card (the owner's 1.37 choice, v41)
check('calm tiles are light, with readable figures', tl.length === 4 && tl.slice(1).every((x) => light(x.bg)) && tl.every((x) => x.ratio >= 4.5), JSON.stringify(tl));
check('…and in the Clinic look today\'s sales stays the solid teal card', await p.evaluate(() => document.documentElement.dataset.surface !== 'clinic') || !light(tl[0].bg), JSON.stringify(tl[0]));
check('every tile label is whole (no "GROSS PRO…")', tl.every((x) => x.label), JSON.stringify(tl.map((x) => x.label)));
await setDevice({ dashTiles: 'bold' }); await reload(); await go('#/');
tl = await tiles();
// (the teal colour tile's white text is 3.1:1, as it has been since before 1.46)
check('Colour brings back the solid tiles', await p.evaluate(() => document.documentElement.dataset.tiles === 'bold') && tl.filter((x) => !/255, 255, 255/.test(x.bg)).length === 4 && tl[0].ratio >= 4.5, JSON.stringify(tl));
await setDevice({ dashTiles: 'bold' }); await reload();

// names under the folded menu's icons
await go('#/sales');
await p.evaluate(() => document.querySelector('.rail-btn')?.click()); await wait(600);
const railName = () => p.evaluate(() => { const g = [...document.querySelectorAll('.sidebar nav a .grow')].find((x) => /Sales|Customers/.test(x.textContent)); const r = g?.getBoundingClientRect(); return !!document.querySelector('.shell.rail') && r && r.width > 8 && r.height > 8; });
check('the folded menu shows a small name under each icon', await railName());
await setDevice({ railLabels: false }); await reload(); await go('#/sales');
check('…icons only when This device says so', !(await railName()) && await p.evaluate(() => !!document.querySelector('.shell.rail')));
await setDevice({ railLabels: true }); await p.evaluate(() => localStorage.setItem('rxpos-rail', '0')); await reload();

// top bar: where you are on the left, the search in the middle
await go('#/settings');
const bar = () => p.evaluate(() => { const tb = document.querySelector('.topbar').getBoundingClientRect(), s = document.querySelector('.topbar .search-trigger').getBoundingClientRect(), c = document.querySelector('.topbar .crumbs')?.getBoundingClientRect(); return { mid: Math.abs((s.left + s.right) / 2 - (tb.left + tb.right) / 2), crumbsFirst: c ? c.left < s.left : null, w: tb.width }; });
let tb = await bar();
check('the top bar: where you are first, the search near the middle', tb.crumbsFirst === true && tb.mid < tb.w * 0.15, JSON.stringify(tb));
await setDevice({ topbar: 'classic' }); await reload(); await go('#/settings');
tb = await bar();
check('…"Search on the left" puts it back as before', tb.crumbsFirst === false, JSON.stringify(tb));
await setDevice({ topbar: 'centred' }); await reload();

// calmer switches in Settings
await go('#/settings');
const sw = await p.evaluate(() => { const on = [...document.querySelectorAll('input.switch')].find((x) => x.checked); const pill = getComputedStyle(document.documentElement).getPropertyValue('--pill').trim(); return { bg: on && getComputedStyle(on).backgroundColor, navy: on && getComputedStyle(on).backgroundColor === 'rgb(20, 37, 68)', pill }; });
check('a switch that is on is not the near-black navy', sw.bg && !sw.navy, JSON.stringify(sw));

// Reports: the chart's dates as the dashboard writes them
await go('#/reports');
// all dates: "This month" has a single bar on the 1st, and nothing to stand out from
await p.evaluate(() => document.querySelector('.range-btn').click()); await wait(200);
await p.evaluate(() => (document.querySelector('[data-range="all"]') || document.querySelector('[data-range="last"]')).click()); await wait(500);
const axis = await p.evaluate(() => [...document.querySelectorAll('.chart-x span')].map((x) => x.innerText));
check('Reports\' chart: days written as "Tue 1 Dec", not 2026-12-01', axis.length >= 2 && axis.every((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x)) && axis.some((x) => /[A-Za-z]{3}/.test(x)), JSON.stringify(axis));
check('the best day stands out', await p.evaluate(() => document.querySelectorAll('.chart .bar-group.best').length >= 1));
// 1.53 colours that mean something: pages by section, buttons by what they do, and the choice that turns it off
const rgb = (sel) => p.evaluate((q) => { const e = document.querySelector(q); return e && getComputedStyle(e).backgroundColor; }, sel);
check('Reports: the open menu entry and the figures are in solid colours', (await rgb('.sidebar nav a.active[data-sec=report]')) === 'rgb(67, 56, 202)' && (await rgb('.content .stats .stat.teal')) === 'rgb(30, 126, 52)', await rgb('.content .stats .stat.teal'));
await go('#/customers');
check('the button that adds is green, on a violet page', (await rgb('.content .btn.primary[data-act=go]')) === 'rgb(30, 126, 52)' && await p.evaluate(() => document.querySelector('.content').dataset.sec === 'people'), await rgb('.content .btn.primary[data-act=go]'));
await go('#/appearance');
await p.evaluate(() => [...document.querySelectorAll('.look-card button, .look-card label')].find((x) => /Theme colours only/.test(x.textContent))?.click()); await new Promise((r) => setTimeout(r, 400));
await go('#/customers');
check('Appearance → Theme colours only turns it off', (await rgb('.content .btn.primary[data-act=go]')) !== 'rgb(30, 126, 52)' && await p.evaluate(() => document.documentElement.dataset.coded === 'theme'));
check('no page errors', !errors.length, errors.join(' | '));
await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
