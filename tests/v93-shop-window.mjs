// From the SmarterPOS review (27 Nov 2026), in the app against the local cloud: the public front page of rxposug.com
// (shown here with this tab's test flag, since the test site isn't rxposug.com) with its contact form and Sign in; a
// batch sold below zero shown on the dashboard; the sync status in sight while all is well; "Customer asked: note it"
// at the till, for an out-of-stock medicine and for one not stocked, shown on Reorder. Fictional data only.
//   node v93-shop-window.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const recs = async (tid, t) => ((await owner(`/tenants/${tid}/records?t=${t}&offset=0`)).rows || []).map((r) => r.rec);
const until = async (p, fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await wait(300); } return false; };
const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const errors = [];
const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = async (w = 1280, h = 860, welcome = true) => {
  const p = await (await b.createBrowserContext()).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600 });
  if (welcome) await p.evaluateOnNewDocument(() => { try { sessionStorage.setItem('rxpos-test-welcome', '1'); } catch { /* ignore */ } });
  return p;
};

// ---- the front page ----
let p = await page();
await p.goto(base + '/', { waitUntil: 'networkidle2' }); await wait(800);
const front = await p.evaluate(() => document.querySelector('.front-page')?.innerText || '');
check('the home address shows the front page, not the sign-in form', !!front && !(await p.$('input[type=password]')), front.slice(0, 120));
check('…only a top bar (29 Nov 2026, the owner\'s pick): no side bar, and the Product and Learn menus, Pricing and search reach every page', await p.evaluate(() => { const menus = document.querySelectorAll('.wl-menu-btn'); return getComputedStyle(document.querySelector('.wl-side')).visibility === 'hidden' && menus.length === 2 && !!document.querySelector('.wl-menu-link[href="#/learn/pricing"]') && !!document.querySelector('.wl-top .wl-search input'); }));
check('…the home is a short dashboard: figures, tiles to the pages, the latest guides, questions', await p.evaluate(() => document.querySelectorAll('.wl-proof li').length === 4 && document.querySelectorAll('.wl-tile').length === 4 && document.querySelectorAll('.wl-list li').length === 3 && document.querySelectorAll('.wl-faq details').length >= 3));
check('…the starting price, the phone number and WhatsApp, and "Book a free demo"', await p.evaluate(() => { const t = document.querySelector('.front-page').innerText; return /UGX 500,000\s*\/ year/.test(t) && !/month/.test(document.querySelector('.wl-price-mini').innerText) && /\+256 777 224809/.test(t) && !!document.querySelector('.front-page a[href^="https://wa.me/256777224809"]') && /Book a free demo/.test(t) && document.querySelector('.wl-top-demo')?.getAttribute('href') === '#/learn/demo'; }));
check('…a real screen is shown (and has loaded)', await p.evaluate(() => { const img = document.querySelector('.front-page img'); return !!img && img.complete && img.naturalWidth > 0; }));
check('…search engines and link previews get a description and title (no inline script: the CSP forbids it)', await p.evaluate(() => /pharmacy/i.test(document.querySelector('meta[name=description]')?.content || '') && /RxPOS/.test(document.querySelector('meta[property="og:title"]')?.content || '') && !!document.querySelector('link[rel=canonical]')));
await p.evaluate(() => document.querySelector('.wl-menu-btn').click()); await wait(300);
check('the Product menu drops down with its pages', await p.evaluate(() => { const t = document.querySelector('.wl-drop')?.innerText || ''; return /Features/.test(t) && /How it works/.test(t) && /Devices and downloads/.test(t) && /Book a free demo/.test(t); }));
await p.evaluate(() => document.querySelectorAll('.wl-menu-btn')[1].click()); await wait(300);
check('…and the Learn menu (one open at a time) with the videos, blog, help guide, questions and moving', await p.evaluate(() => { const d = document.querySelectorAll('.wl-drop'); const t = d[0]?.innerText || ''; return d.length === 1 && ['How-to videos', 'Blog and guides', 'Help guide', 'Questions', 'Moving to RxPOS'].every((x) => t.includes(x)); }));
await p.evaluate(() => document.querySelectorAll('.wl-menu-btn')[0].click()); await wait(300);
await p.evaluate(() => [...document.querySelectorAll('.wl-drop a')].find((a) => /Features/.test(a.textContent)).click()); await wait(600);
check('…and opens the Features page: 8 features, the real screens and the full list', await p.evaluate(() => location.hash === '#/learn/features' && !document.querySelector('.wl-drop') && document.querySelectorAll('#wl-features .wl-card').length === 8 && /Everything RxPOS does/.test(document.querySelector('.wl-body').innerText) && document.querySelector('.wl-menu.on .wl-menu-btn')?.textContent === 'Product'));
await p.type('.wl-search input', 'mobile money'); await wait(300);
check('search finds the mobile money guide', await p.evaluate(() => [...document.querySelectorAll('.wl-search-hits a')].some((a) => a.getAttribute('href') === '#/learn/articles/mobile-money-at-the-counter')));
for (const [h, fn, n] of [['how-it-works', () => document.querySelectorAll('.wl-steps li').length === 3, 'How it works: the 3 steps'], ['pricing', () => /UGX 500,000\s*\/ year/.test(document.querySelector('.wl-price').innerText) && !/month/.test(document.querySelector('.wl-price').innerText), 'Pricing: from UGX 500,000 a year'], ['faq', () => document.querySelectorAll('.wl-faq details').length >= 8, 'Questions: every question']]) {
  await p.evaluate((x) => { location.hash = '#/learn/' + x; }, h); await wait(600);
  check(n, await p.evaluate(fn));
}
await p.evaluate(() => { location.hash = '#/learn/demo'; }); await wait(600);
await p.type('.wl-form input[autocomplete=name]', 'Grace Test');
await p.type('.wl-form input[autocomplete=organization]', 'Sample Hill Pharmacy');
await p.type('.wl-form input[type=tel]', '0772 000 111');
let sent = null;
p.on('request', (r) => { if (r.url().endsWith('/api/contact')) sent = r.postData(); });
await p.evaluate(() => document.querySelector('.wl-form button.primary').click());
await until(p, () => !!document.querySelector('.wl-form .error, .wl-sent'), 15000);
const reply = await p.evaluate(() => (document.querySelector('.wl-form .error') || document.querySelector('.wl-sent'))?.innerText || '');
check('Talk to us: the form goes to the cloud with what was typed', !!sent && /Sample Hill Pharmacy/.test(sent) && /0772 000 111/.test(sent), sent);
// the local cloud has no email account: it says so plainly, never pretends it was sent
check('…and the answer is shown (no email account here: "could not be sent")', /could not be sent|Thank you/.test(reply), reply);
const direct = await fetch(base + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'X', pharmacy: '', phone: '1' }) });
check('the cloud refuses an incomplete enquiry', direct.status === 400);
await p.evaluate(() => [...document.querySelectorAll('.wl-top button')].find((x) => /Sign in/.test(x.textContent))?.click()); await wait(800);
check('Sign in opens the usual sign-in', !!(await p.$('.auth-card input[type=password]')));
await p.close();
p = await page(390, 844);
await p.goto(base + '/', { waitUntil: 'networkidle2' }); await wait(800);
check('the front page fits a phone (no sideways scroll)', await p.evaluate(() => !!document.querySelector('.front-page') && document.documentElement.scrollWidth <= innerWidth + 1));
await p.evaluate(() => document.querySelector('.wl-burger').click()); await wait(400);
check('…the side bar slides in from the menu button, and a page link closes it', await p.evaluate(() => document.querySelector('.wl-side').getBoundingClientRect().left >= 0) && await p.evaluate(() => { document.querySelector('.wl-side-nav a[href="#/learn/pricing"]').click(); return true; }) && await until(p, () => location.hash === '#/learn/pricing' && document.querySelector('.wl-side').getBoundingClientRect().right <= 0, 3000));
await p.close();
// an app colour theme left in this browser (dark, here) never makes the front page's text dark on dark
p = await page(1280, 860);
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('pharmapos-theme', 'terminal'); } catch { /* ignore */ } });
await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await p.goto(base + '/', { waitUntil: 'networkidle2' }); await wait(800);
check('…a dark app theme or dark mode leaves the front page readable', await p.evaluate(() => {
  const lum = (c) => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none' && /wl-dark|wl-hero|wl-band|after|dark/.test(e.className)) return 'rgb(11, 29, 34)'; if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') return s.backgroundColor; } return 'rgb(255, 255, 255)'; };
  return [...document.querySelectorAll('.front-page :is(h1, h2, h3, .wl-proof strong)')].every((h) => contrast(getComputedStyle(h).color, bgOf(h)) >= 4.5);
}));
await p.close();
p = await page(1280, 860, false);
await p.goto(base + '/', { waitUntil: 'networkidle2' }); await wait(800);
check('any other site address (tests, previews) opens on sign-in as before', !!(await p.$('.auth-card input[type=password]')) && !(await p.$('.front-page')));
await p.close();

// ---- a pharmacy: one batch oversold offline, one medicine out of stock ----
const t = await owner('/tenants', { name: 'Shop Window Pharmacy', admin: { name: 'Ola Admin', email: 'ola@sw.rx', password: 'ola-pass-1234' } });
const slug = t.tenant.slug, tid = t.tenant.id;
await owner('/tenants/' + tid, { features: { catalog: false } });
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Sample Caps 250mg', form: 'Capsules', unit: 'Capsule', price: 1500, cost: 1000, reorder: 0 } },
  { t: 'products', id: 'p2', rec: { name: 'Zeta Syrup 100ml', form: 'Syrup', unit: 'Bottle', price: 8000, cost: 5000, reorder: 0 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'SC7', expiry: day(300), cost: 1000 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 5, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: ago(72) } },
  // two counters each sold the "last" packs while one was offline
  { t: 'movements', id: 'm2', rec: { productId: 'p1', qty: -4, type: 'Sale', ref: 'A-101', user: 'Ann Counter', batchId: 'b1', branchId: 'main', date: ago(5) } },
  { t: 'movements', id: 'm3', rec: { productId: 'p1', qty: -3, type: 'Sale', ref: 'B-202', user: 'Ben Counter', batchId: 'b1', branchId: 'main', date: ago(4) } },
] });
p = await page(1366, 900, false);
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'reorder']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'ola@sw.rx'); await p.type('input[type=password]', 'ola-pass-1234');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
const synced = () => until(p, () => /^Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
check('the sync status is in sight while all is well ("Synced" and the time, no seconds)', await synced() && await p.evaluate(() => { const c = document.querySelector('.pill.clock'); return !c.hidden && c.classList.contains('quiet') && /^Synced \d{1,2}[:.]\d{2}/.test(c.innerText.trim()) && !/\d{1,2}:\d{2}:\d{2}/.test(c.innerText); }), await p.evaluate(() => document.querySelector('.pill.clock')?.innerText));
const go = async (hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(1200); };
await go('#/');
const over = await p.evaluate(() => document.querySelector('.oversold')?.innerText || '');
check('the dashboard flags the batch sold below zero, with both sales, and asks for a count', /Sold more than was in stock/.test(over) && /Sample Caps 250mg/.test(over) && /SC7/.test(over) && /-2|−2/.test(over) && /Ann Counter \(A-101\) and Ben Counter \(B-202\)/.test(over) && /Count stock/.test(over), over.replace(/\s+/g, ' '));

// ---- the till: out of stock → "Customer asked: note it"; not stocked → typed name ----
await go('#/pos');
const setInput = (sel, v) => p.evaluate((s, val) => { const i = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
await setInput('.search-row input', 'Zeta Syrup'); await wait(400);
await p.evaluate(() => [...document.querySelectorAll('.product')].find((x) => /Zeta Syrup/.test(x.innerText))?.click()); await wait(400);
check('an out-of-stock medicine offers "Customer asked: note it"', await p.evaluate(() => [...document.querySelectorAll('.toast button')].some((x) => /Customer asked: note it/.test(x.textContent))));
await p.evaluate(() => [...document.querySelectorAll('.toast button')].find((x) => /Customer asked: note it/.test(x.textContent))?.click()); await wait(400);
await setInput('.search-row input', 'Unicorn Drops'); await wait(400);
check('no medicine matches: "Customer asked for it? Note it"', await p.evaluate(() => [...document.querySelectorAll('.cart-empty button')].some((x) => /Note it/.test(x.textContent))));
await p.evaluate(() => [...document.querySelectorAll('.cart-empty button')].find((x) => /Note it/.test(x.textContent))?.click()); await wait(400);
await synced(); await wait(1500);
const notes = await recs(tid, 'missedSales');
check('both notes reach the cloud, with who and where', notes.length === 2 && notes.some((n) => n.productId === 'p2') && notes.some((n) => n.name === 'Unicorn Drops' && !n.productId) && notes.every((n) => n.user === 'Ola Admin' && n.branchId === 'main'), JSON.stringify(notes));
await go('#/reorder');
const ro = await p.evaluate(() => document.querySelector('.page')?.innerText || '');
check('Reorder: the out-of-stock medicine is suggested from the asks', /Zeta Syrup 100ml/.test(ro), ro.replace(/\s+/g, ' ').slice(200, 700));
check('…with the asks in their own column', /Asked, none in stock/i.test(ro), await p.evaluate(() => [...document.querySelectorAll('th')].map((x) => x.innerText).join(' | ')));
check('Reorder: what customers asked for that isn\'t stocked', /Customers asked for these, which you don't stock/.test(ro) && /Unicorn Drops/.test(ro));
check('no page errors', errors.length === 0, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
