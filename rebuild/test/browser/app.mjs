// Browser checks of the app (Chromium via Playwright, pre-installed): the demo pharmacy boots in the data worker,
// sign-in, menu by role, a sale end to end, a return, a delivery, every built page, data kept after a reload,
// accessibility (axe, WCAG 2.x A/AA) on every page in a light and a dark theme, phone layout, no console errors.
//   npx vite build && node test/browser/app.mjs <screenshot dir>
import { createRequire } from 'node:module';
// Playwright is pre-installed in CI images and this environment; it is not a dependency of the app
const { chromium } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const dist = new URL('../../dist/', import.meta.url).pathname;
const out = process.argv[2] || "/tmp/rxnext-shots";
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  const p = join(dist, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
const axe = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok' : 'NOT OK'} - ${what}`); if (!ok) failed++; };
const browser = await chromium.launch();
const errors = [];
async function open(viewport, theme) {
  // bypassCSP only so the test can inject axe; the app itself runs under its CSP in every other check
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, bypassCSP: true });
  if (theme) await ctx.addInitScript(([t, m]) => { localStorage.setItem('rxnext-theme', t); localStorage.setItem('rxnext-mode', m); }, theme);
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(url);
  return p;
}
const signIn = async (p, name) => { await p.getByRole('button', { name: new RegExp(name) }).click({ timeout: 60000 }); await p.waitForSelector('.side nav a', { state: 'attached' }); await p.waitForSelector('main h1'); };
const signOut = async (p) => { await p.getByRole('button', { name: 'Sign out' }).click(); await p.waitForSelector('.signin'); };
const menu = (p) => p.$$eval('.side nav a', (as) => as.map((a) => a.textContent.trim()));
const axeRun = async (p) => { await p.addScriptTag({ content: axe }); return p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0]?.target})`)); };
const go = async (p, path, h1) => { await p.goto(url + '#' + path); await p.waitForFunction((t) => document.querySelector('main h1')?.textContent === t, h1); await p.waitForTimeout(300); };
const toast = async (p, re) => { const t = p.locator('.toast').filter({ hasText: re }); await t.first().waitFor({ timeout: 10000 }); return t.first().textContent(); };

// ------------------------------------------------------------ cashier: sign-in, menu, a sale
const d = await open({ width: 1366, height: 860 });
const t0 = Date.now();
await d.getByRole('button', { name: /Ann Namuli/ }).waitFor({ timeout: 60000 });
check(true, `the demo pharmacy was made and opened in ${Date.now() - t0} ms`);
check((await d.textContent('.signin')).includes('never connected to a live pharmacy'), 'sign-in says real pharmacies are not connected');
let v = await axeRun(d);
check(v.length === 0, `axe, sign-in: ${v.join(', ') || 'no violations'}`);
await d.screenshot({ path: `${out}/01-sign-in.png` });
await signIn(d, 'Ann Namuli');
let m = await menu(d);
check(m.some((x) => x.startsWith('POS – Retail')) && !m.some((x) => x.startsWith('Expenses')) && !m.some((x) => x.startsWith('Settings')), 'cashier menu: POS yes, Expenses and Settings no');
await d.goto(url + '#/expenses');
await d.waitForSelector('main h1');
check((await d.textContent('main')).includes('does not include this page'), 'a page outside the role is refused');
await d.goto(url + '#/');
await d.waitForSelector('main h1');
await d.keyboard.press('F2');
await d.waitForFunction(() => document.querySelector('main h1')?.textContent === 'POS – Retail');
check(true, 'F2 opens the retail POS');
await d.fill('.search input', 'amox');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.fill('.search input', 'paracet');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.fill('input[aria-label="Quantity of Paracetamol 500mg"]', '10');
check((await d.$$('.cart tbody tr')).length === 2, 'two medicines in the basket');
const total = await d.textContent('.sums dd.total');
check(/UGX\s1,500/.test(total), `total is worked out (${total})`);
await d.fill('.pay .field:has-text("Cash given") input', '5000');
check((await d.textContent('.change')).includes('3,500'), 'change is shown');
await d.screenshot({ path: `${out}/02-pos-basket.png` });
await d.keyboard.press('F9');
// amoxicillin is prescription-only: the till asks, with Cancel focused so a scanner's Enter never confirms it
await d.waitForSelector('dialog[open] >> text=Prescription-only medicine');
check(await d.evaluate(() => document.activeElement?.textContent === 'Cancel'), 'an Rx sale asks for the prescription, Cancel focused');
await d.screenshot({ path: `${out}/02b-pos-rx-check.png` });
await d.keyboard.press('Enter');
await d.waitForSelector('dialog[open]', { state: 'detached' });
check((await d.$$('.cart tbody tr')).length === 2, 'Enter on the prescription question records nothing');
await d.keyboard.press('F9');
await d.getByRole('button', { name: 'Prescription verified' }).click();
const sold = await toast(d, /recorded/);
check(/^R-SUN-01-\d{6} recorded/.test(sold), `F9 records the sale with a till receipt number (${sold})`);
await d.waitForSelector('#receipt');
check((await d.textContent('#receipt')).includes('Amoxicillin 500mg'), 'the receipt lists the medicines');
await d.screenshot({ path: `${out}/03-pos-receipt.png` });
await d.locator('dialog[open]').getByRole('button', { name: 'New sale' }).click();
check((await d.$$('.cart tbody tr td.muted')).length === 1, 'the basket is empty again');
await d.fill('.search input', 'loperamide');
await d.waitForSelector('.results button');
// as today's till: an out-of-stock medicine with no same-medicine substitute says so and offers the missed-sale note
await d.press('.search input', 'Enter');
const oos = await toast(d, /is out of stock/);
check(/Loperamide.* is out of stock at /.test(oos), `an out-of-stock medicine is not added, and says so (${oos.split('Customer')[0]})`);
await d.locator('.toast').filter({ hasText: /is out of stock/ }).getByRole('button', { name: 'Customer asked: note it' }).click();
check(/Noted: a customer asked for Loperamide/.test(await toast(d, /Noted/)), 'the missed sale is noted for Reorder');
check((await d.$$('.cart tbody tr td.muted')).length === 1, 'the basket is still empty');
// a scan that matches nothing never guesses
await d.fill('.search input', '6001234999999');
await d.press('.search input', 'Enter');
check((await toast(d, /No medicine has the barcode/)).includes('6001234999999'), 'an unknown barcode is refused, never guessed');
// a client with a penicillin allergy: the warning shows on the basket, and charging asks "Sell anyway?" then a reason
await d.fill('[aria-label="Find a client by name or phone"]', 'esther');
await d.getByRole('button', { name: /Esther Auma/ }).click();
await d.fill('.search input', 'amoxicillin');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.waitForSelector('.notice.danger >> text=penicillin allergy recorded for Esther Auma');
check(true, 'the allergy warning shows on the basket');
await d.screenshot({ path: `${out}/02c-pos-allergy.png` });
await d.keyboard.press('F9');
await d.getByRole('button', { name: 'Prescription verified' }).click();
await d.waitForSelector('dialog[open] >> text=Major allergy or interaction');
await d.getByRole('button', { name: 'Sell anyway' }).click();
await d.waitForSelector('dialog[open] >> text=Why sell despite the warning?');
check(await d.getByRole('button', { name: 'Confirm' }).isDisabled(), 'overriding a major warning needs a reason');
await d.getByRole('button', { name: 'Cancel' }).click();
check((await d.$$('.cart tbody tr')).length === 1, 'cancelled at the reason: nothing recorded, the basket stays');
await d.getByRole('button', { name: `Remove Amoxicillin 500mg` }).click();
await d.getByRole('button', { name: 'Back to walk-in customer' }).click();
// payment methods are the pharmacy's; Split pays one sale several ways (src/tenders.js), change only from cash
check((await d.$$eval('.methods label', (ls) => ls.map((l) => l.textContent.trim()))).join('|') === 'Cash|Mobile Money|Card|Bank Transfer|Insurance|Credit|Split', 'the payment methods are today\'s defaults, plus Split');
await d.fill('.search input', 'paracet');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.fill('input[aria-label="Quantity of Paracetamol 500mg"]', '20');
await d.locator('.methods label', { hasText: 'Split' }).click();
await d.fill('[aria-label="Part 1: amount"]', '1000');
await d.fill('[aria-label="Part 2: amount"]', '500');
check((await d.textContent('[aria-label="Split payment"]')).includes('500 still to pay'), 'a split short of the total says what is still to pay');
await d.fill('[aria-label="Part 1: amount"]', '2000');
check((await d.textContent('[aria-label="Split payment"]')).includes('Change: UGX 500'), 'cash over the rest gives change');
await d.screenshot({ path: `${out}/02d-pos-split.png` });
// hold the sale (a synced draft, as today), print its slip, and open it again by typing the slip code
await d.getByRole('button', { name: 'Hold & new' }).click();
await d.locator('.toast').filter({ hasText: 'Sale on hold' }).getByRole('button', { name: 'Print a slip' }).click();
const code = (await d.textContent('.slip-code')).trim();
check(/^S-[2-9A-HJ-NP-Z]{6}$/.test(code), `a held sale prints a slip with its code (${code})`);
await d.screenshot({ path: `${out}/02e-pos-slip.png` });
await d.getByRole('button', { name: 'Close', exact: true }).last().click();
await d.waitForSelector('.sale-tab-wrap');
check((await d.$$('.cart tbody tr td.muted')).length === 1 && (await d.textContent('.sale-tab-wrap')).includes('Paracetamol 500mg'), 'the held sale waits in its tab and the basket is free');
await d.fill('.search input', code.toLowerCase());
await d.press('.search input', 'Enter');
await d.waitForSelector('input[aria-label="Quantity of Paracetamol 500mg"]');
await d.waitForSelector('.sale-tab-wrap', { state: 'detached', timeout: 5000 }).catch(() => {});
check((await d.inputValue('input[aria-label="Quantity of Paracetamol 500mg"]')) === '20' && !(await d.$('.sale-tab-wrap')), 'typing the slip code opens the held sale, as it was');
// selling units (Medicine list → Selling units, src/packs.js): a line switches between a tablet, a strip and a box
const paraRow = d.locator('.cart tbody tr', { hasText: 'Paracetamol 500mg' });
await d.locator('[aria-label="Sell Paracetamol 500mg by"]').getByRole('radio', { name: 'Strip' }).click();
check((await d.inputValue('input[aria-label="Quantity of Paracetamol 500mg"]')) === '1' && /1,000/.test(await paraRow.locator('td').nth(4).textContent()), 'a line switched to a strip sells 1 strip of 10 at the unit price × 10');
await d.getByRole('button', { name: 'One more Paracetamol 500mg' }).click();
check((await d.inputValue('input[aria-label="Quantity of Paracetamol 500mg"]')) === '2' && /2,000/.test(await paraRow.locator('td').nth(4).textContent()), '+ adds a whole strip');
await d.locator('[aria-label="Sell Paracetamol 500mg by"]').getByRole('radio', { name: 'Box' }).click();
check((await d.inputValue('input[aria-label="Pack price"]')) === '9000' && /9,000/.test(await paraRow.locator('td').nth(4).textContent()), "a box sells at the box's own price");
await d.fill('.search input', 'cotrim');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
const cotrim = d.locator('[aria-label="Sell Cotrimoxazole 960mg by"]');
await cotrim.waitFor();
check((await cotrim.getByRole('radio').count()) === 1 && (await cotrim.getByRole('radio', { name: 'Strip' }).getAttribute('aria-checked')) === 'true', 'a medicine not sold loose starts on its strip and offers no single tablet');
await d.screenshot({ path: `${out}/02f-pos-packs.png` });
await d.getByRole('button', { name: 'Remove Cotrimoxazole 960mg' }).click();
await d.getByRole('button', { name: 'Remove Paracetamol 500mg' }).click();
await d.locator('.methods label', { hasText: 'Cash' }).click();
// dispensing directions (POS.jsx Directions / label): printed on the label and on the receipt
await d.fill('.search input', 'paracet');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.getByRole('button', { name: 'Directions / label' }).click();
await d.locator('dialog[open] input[list="dose-list"]').fill('1 tablet');
await d.locator('dialog[open] input[list="freq-list"]').fill('3 times a day');
await d.locator('dialog[open] label:has-text("For how many days") input').fill('5');
await d.locator('dialog[open]').getByRole('button', { name: 'Take after meals' }).click();
check((await d.textContent('.dispense-label')).includes('1 tablet 3 times a day for 5 days'), 'the label shows the directions as they are typed');
await d.screenshot({ path: `${out}/02h-pos-label.png` });
await d.locator('dialog[open]').getByRole('button', { name: 'Done' }).click();
check(await d.getByRole('button', { name: 'Directions ✓' }).isVisible(), 'the line shows that it has directions');
// a kit (src/kits.js): its warning first, sold as one line from its medicines, the warning ticked before charging
await d.fill('.search input', 'injection set');
await d.waitForSelector('.results button .kit-badge');
await d.press('.search input', 'Enter');
await d.waitForSelector('dialog[open] >> text=Injection Set: before you sell it');
await d.getByRole('button', { name: 'Add the kit' }).click();
await d.waitForSelector('.cart tr.kit-line');
check((await d.textContent('.cart tr.kit-line')).includes('1 × Syringe 5ml') && (await d.textContent('.cart tr.kit-line')).includes('I told the client'), 'a kit is one line showing what it holds and the warning to give');
await d.keyboard.press('F9');
check(/tick that the client was given the warning/.test(await toast(d, /tick that the client/)), 'a kit is not charged until the warning is ticked as given');
await d.locator('.kit-ack input').check();
await d.screenshot({ path: `${out}/02g-pos-kit.png` });
await d.keyboard.press('F9');
const kitSold = await toast(d, /recorded/);
await d.waitForSelector('#receipt');
check(/^R-SUN-01-\d{6} recorded/.test(kitSold) && (await d.textContent('#receipt')).includes('KIT · Contains 1 × Syringe 5ml, 1 × Cannula G22') && (await d.textContent('#receipt')).includes('1 tablet 3 times a day for 5 days · Take after meals'), `the kit sale is recorded and its receipt lists what it held and the directions (${kitSold.split(' ')[0]})`);
await d.locator('dialog[open]').getByRole('button', { name: 'New sale' }).click();
// the sale is still there after closing and opening the app (OPFS)
await d.reload();
await signIn(d, 'Ann Namuli');
await go(d, '/sales', 'Sales History');
const receipt = sold.split(' ')[0];
check((await d.textContent('main')).includes(receipt), 'the sale is still there after a reload (kept on this device)');
v = await axeRun(d);
check(v.length === 0, `axe, sales history: ${v.join(', ') || 'no violations'}`);
await signOut(d);

// ------------------------------------------------------------ manager: every built page
await signIn(d, 'Peter Okello');
m = await menu(d);
check(m.length >= 50, `manager sees ${m.length} pages`);
const pages = [
  ['/', 'Dashboard', '04-dashboard'], ['/inventory', 'Inventory', '05-inventory'], ['/expiry', 'Expiring / Expired', '07-expiry'],
  ['/purchases', 'Purchase History', '09-purchases'], ['/stock-count', 'Stock Count', '10-stock-count'], ['/customers', 'Customers', '12-customers'],
  ['/suppliers', 'Suppliers', '13-suppliers'], ['/expenses', 'Expenses', '14-expenses'], ['/shifts', 'Shifts & Cash-up', '15-shifts'],
  ['/reports', 'Reports', '16-reports'], ['/audit', 'Audit Log', '17-audit'], ['/device', 'This Device & Updates', '18-device'],
  ['/medicines', 'Medicine List', '23-medicines'], ['/quick-edit', 'Quick Edit', '24-quick-edit'], ['/reorder', 'Reorder & Dead Stock', '25-reorder'],
  ['/debtors', 'Debtors', '26-debtors'], ['/creditors', 'Creditors', '27-creditors'],
];
for (const [path, h1, shot] of pages) {
  await go(d, path, h1);
  v = await axeRun(d);
  check(v.length === 0, `axe, ${h1}: ${v.join(', ') || 'no violations'}`);
  await d.screenshot({ path: `${out}/${shot}.png` });
}
// stock card from the inventory
await go(d, '/inventory', 'Inventory');
await d.getByRole('link', { name: 'Paracetamol 500mg' }).click();
await d.waitForSelector('main .h2');
check((await d.textContent('main')).includes(receipt), 'the stock card lists the sale just made');
v = await axeRun(d);
check(v.length === 0, `axe, Stock Card: ${v.join(', ') || 'no violations'}`);
await d.screenshot({ path: `${out}/06-stock-card.png` });
// a proforma (F10), then sold from Proformas → Sell with its lines and discount
await go(d, '/pos', 'POS – Retail');
await d.fill('.search input', 'ibupro');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.fill('input[aria-label="Quantity of Ibuprofen 400mg"]', '6');
await d.fill('#disc', '200');
await d.keyboard.press('F10');
await d.getByRole('button', { name: 'Save proforma' }).click();
await d.waitForSelector('dialog[open] >> text=PROFORMA INVOICE');
const pfNo = (await d.textContent('#receipt .row.between span')).trim();
check(/^PF-SUN-01-\d{6}$/.test(pfNo) && (await d.textContent('#receipt')).includes('Prices valid for 7 days.'), `F10 saves a proforma with its own number (${pfNo}) and clears the till`);
await d.locator('dialog[open]').getByRole('button', { name: 'New sale' }).click();
await go(d, '/proformas', 'Proformas');
v = await axeRun(d);
check(v.length === 0, `axe, Proformas: ${v.join(', ') || 'no violations'}`);
await d.screenshot({ path: `${out}/07-proformas.png` });
await d.locator('tr', { hasText: pfNo }).getByRole('button', { name: 'Sell' }).click();
await d.waitForSelector('input[aria-label="Quantity of Ibuprofen 400mg"]');
check((await d.inputValue('input[aria-label="Quantity of Ibuprofen 400mg"]')) === '6' && (await d.inputValue('#disc')) === '200', 'Sell opens the proforma at the till with its lines and discount');
await d.keyboard.press('F9');
const pfSold = (await toast(d, /recorded/)).split(' ')[0];
await d.locator('dialog[open]').getByRole('button', { name: 'New sale' }).click();
await go(d, '/proformas', 'Proformas');
check((await d.textContent(`tr:has-text("${pfNo}")`)).includes(`Converted → ${pfSold}`), `the proforma is marked sold as ${pfSold}`);
// a debt payment, and a client cannot be made to pay more than they owe
await go(d, '/debtors', 'Debtors');
await d.getByRole('button', { name: 'Receive payment' }).first().click();
const owedText = await d.textContent('.dlg .muted b');
await d.fill('.dlg .field:has-text("Amount") input', '99999999');
await d.getByRole('button', { name: 'Record payment' }).click();
check(/is owed: check the amount/.test(await toast(d, /Not saved/)), `paying more than is owed (${owedText}) is refused`);
await d.fill('.dlg .field:has-text("Amount") input', '1000');
await d.getByRole('button', { name: 'Record payment' }).click();
await toast(d, /Payment recorded/);
check(true, 'a debt payment is recorded');
// a sealed backup, and restore refused on a device that holds a pharmacy
await go(d, '/device', 'This Device & Updates');
await d.fill('.field:has-text("Passphrase (at least") input', 'demo passphrase 123');
const [dl] = await Promise.all([d.waitForEvent('download'), d.getByRole('button', { name: 'Download a sealed backup' }).click()]);
const { readFileSync: rf } = await import('node:fs');
const bpath = await dl.path();
const btext = rf(bpath, 'utf8');
check(btext.includes('rxpos-backup-sealed') && !btext.includes('Paracetamol'), `the backup file (${dl.suggestedFilename()}, ${Math.round(btext.length / 1024)} kB) is sealed`);
check((await d.textContent('.status')).includes('Backup made'), 'the header says a backup was made');
await d.setInputFiles('.field:has-text("Backup file") input', bpath);
await d.fill('.field:has-text("Its passphrase") input', 'demo passphrase 123');
await d.getByRole('button', { name: 'Restore', exact: true }).click();
check(/already holds a pharmacy/.test(await toast(d, /already holds a pharmacy/)), 'restore onto a device with a pharmacy is refused');
await d.screenshot({ path: `${out}/18b-backup.png` });
// a delivery
await go(d, '/add-stock', 'Add Stock');
await d.selectOption('main .field:has-text("Supplier") select', { index: 1 });
await d.fill('main .field:has-text("invoice") input', 'INV-TEST-1');
await d.selectOption('main .field:has-text("Add a medicine") select', { label: 'Ibuprofen 400mg' });
await d.fill('input[aria-label="Quantity of Ibuprofen 400mg"]', '100');
await d.fill('input[aria-label="Batch of Ibuprofen 400mg"]', 'IB-T1');
await d.fill('input[aria-label="Expiry of Ibuprofen 400mg"]', '2028-03-31');
v = await axeRun(d);
check(v.length === 0, `axe, Add Stock: ${v.join(', ') || 'no violations'}`);
await d.screenshot({ path: `${out}/08-add-stock.png` });
await d.getByRole('button', { name: 'Save delivery' }).click();
const grn = await toast(d, /GRN-/);
check(/^GRN-SUN-01-\d{6}: 1 lines received/.test(grn), `a delivery is saved with its goods received number (${grn})`);
// a return of the cashier's sale
await go(d, '/sales', 'Sales History');
await d.getByRole('button', { name: receipt }).first().click();
await d.getByRole('button', { name: 'Return items' }).click();
await d.fill('input[aria-label="Return how many Paracetamol 500mg"]', '4');
await d.fill('.dlg .field:has-text("Reason") input', 'Client had some at home');
await d.screenshot({ path: `${out}/11-return.png` });
await d.getByRole('button', { name: 'Record the return' }).click();
const cn = await toast(d, /CN-/);
check(/^CN-SUN-01-\d{6}: returned/.test(cn), `a return makes a credit note (${cn})`);
await d.keyboard.press('Escape');
await go(d, '/audit', 'Audit Log');
check((await d.textContent('main')).includes('Client had some at home'), 'the return is in the audit log with its reason');

// ------------------------------------------------------------ training mode: a separate practice pharmacy
await go(d, '/sales', 'Sales History');
const before = await d.$$eval('main tbody tr', (r) => r.length);
await d.getByRole('button', { name: 'Start training mode' }).click();
await d.waitForSelector('.training');
check((await d.textContent('.training')).includes('nothing done here reaches real sales'), 'training mode says so on every page');
await go(d, '/pos', 'POS – Retail');
await d.fill('.search input', 'zinc');
await d.waitForSelector('.results button');
await d.press('.search input', 'Enter');
await d.keyboard.press('F9');
const practice = (await toast(d, /recorded/)).split(' ')[0];
await d.locator('dialog[open]').getByRole('button', { name: 'New sale' }).click();
await d.screenshot({ path: `${out}/22-training.png` });
await d.getByRole('button', { name: 'Stop training' }).click();
await d.waitForSelector('.training', { state: 'detached' });
await go(d, '/sales', 'Sales History');
const real = await d.textContent('main');
const after = await d.$$eval('main tbody tr', (r) => r.length);
check(real.includes(receipt) && after === before, `a training sale (${practice}) is not in the pharmacy's sales (${before} before, ${after} after), the real one (${receipt}) still is`);

// ------------------------------------------------------------ dark theme and phone
const dk = await open({ width: 1366, height: 860 }, ['navy-teal', 'dark']);
await signIn(dk, 'Peter Okello');
for (const [path, h1] of [['/', 'Dashboard'], ['/pos', 'POS – Retail'], ['/inventory', 'Inventory'], ['/reports', 'Reports']]) {
  await go(dk, path, h1);
  v = await axeRun(dk);
  check(v.length === 0, `axe, dark theme, ${h1}: ${v.join(', ') || 'no violations'}`);
}
await go(dk, '/', 'Dashboard');
await dk.screenshot({ path: `${out}/19-dashboard-dark.png` });
const ph = await open({ width: 390, height: 844 });
await signIn(ph, 'Ruth Nakato');
await ph.screenshot({ path: `${out}/20-phone-dashboard.png` });
check(!(await ph.isVisible('.side')), 'phone: the menu is hidden until opened');
await go(ph, '/pos', 'POS – Retail');
await ph.fill('.search input', 'cetiri');
await ph.waitForSelector('.results button');
await ph.press('.search input', 'Enter');
await ph.screenshot({ path: `${out}/21-phone-pos.png` });
const overflow = await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
check(!overflow, 'phone: no sideways scrolling');

// the Windows key path: the shell protects the device key (here a stand-in for Electron's DPAPI bridge)
{
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  let calls = 0;
  await ctx.exposeFunction('__guardCall', () => { calls++; });
  await ctx.addInitScript(() => { window.rxposShell = { platform: 'windows', protect: async (v) => { window.__guardCall(); return 'W:' + v; }, unprotect: async (w) => { window.__guardCall(); if (!w.startsWith('W:')) throw new Error('not ours'); return w.slice(2); } }; });
  const w = await ctx.newPage();
  w.on('pageerror', (e) => errors.push(String(e)));
  await w.goto(url);
  await signIn(w, 'Peter Okello');
  await w.reload();
  await signIn(w, 'Peter Okello');
  check(calls >= 2, `on Windows the device key is protected and unprotected by the shell (${calls} calls)`);
  await ctx.close();
}

// a pharmacy on a TEST cloud: the live cloud code run locally on throw-away files (test/cloud-harness.mjs), a
// fictional pharmacy. Connect, sign in, a change reaches the cloud, sign out, sign in again; the live address refused.
{
  const { spawn } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const cdir = mkdtempSync(join(tmpdir(), 'rxnext-bcloud-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const cloud = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [new URL('../cloud-harness.mjs', import.meta.url).pathname, String(port), cdir], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { proc.stdout.on('data', (d) => { if (String(d).includes('harness on')) res(); }); proc.on('exit', () => rej(new Error('harness exited'))); });
  const owner = async (pth, body) => (await fetch(cloud + '/api/owner' + pth, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-owner-key-0123456789abcdef' }, body: body ? JSON.stringify(body) : null })).json();
  const t = await owner('/tenants', { name: 'Browser Test Pharmacy', admin: { name: 'Bea Admin', email: 'bea@browser.rx', password: 'bea-pass-12345' } });
  try {
    const c = await open({ width: 1280, height: 820 });
    await c.getByRole('button', { name: 'Connect to a test cloud instead' }).click({ timeout: 60000 });
    await c.getByRole('heading', { name: 'Connect this device' }).waitFor();
    v = await axeRun(c);
    check(v.length === 0, `axe, connect: ${v.join(', ') || 'no violations'}`);
    await c.screenshot({ path: `${out}/30-connect.png` });
    // a live address is refused before anything is sent
    await c.getByLabel('Test cloud address').fill('https://api.rxposug.com');
    await c.getByLabel('Email', { exact: true }).fill('bea@browser.rx');
    await c.getByLabel('Password', { exact: true }).fill('bea-pass-12345');
    await c.getByRole('button', { name: 'Connect and sign in' }).click();
    check(/only to a test cloud on this computer/.test(await c.locator('.notice').last().textContent({ timeout: 10000 })), 'a live cloud address is refused');
    await c.getByLabel('Test cloud address').fill(cloud);
    await c.getByRole('button', { name: 'Connect and sign in' }).click();
    await c.waitForSelector('.side nav a', { state: 'attached', timeout: 30000 });
    check((await c.textContent('.top')).includes('Bea Admin'), 'connected and signed in as the pharmacy’s administrator');
    check((await c.textContent('.top .where strong')) === 'Browser Test Pharmacy', 'the header names the connected pharmacy');
    await go(c, '/customers', 'Customers');
    await c.getByRole('button', { name: 'Add a client' }).click();
    await c.getByLabel('Name').fill('Browser Sync Client');
    await c.getByRole('button', { name: 'Save' }).click();
    // sync runs by itself shortly after a change: no button pressed
    let rows = [];
    for (let i = 0; i < 40 && !rows.length; i++) { await c.waitForTimeout(500); rows = (await owner(`/tenants/${t.tenant.id}/records?t=customers&q=Browser%20Sync`)).rows ?? []; }
    check(rows.length === 1, 'the new client reached the test cloud by itself');
    await c.locator('.status .chip.ok', { hasText: 'Synced' }).waitFor({ timeout: 10000 });
    check(!(await c.textContent('.status')).includes('waiting'), 'the status bar shows synced, nothing waiting');
    await c.screenshot({ path: `${out}/31-connected.png` });
    await signOut(c);
    await c.reload();
    await c.getByRole('heading', { name: 'Browser Test Pharmacy' }).waitFor({ timeout: 60000 });
    check(true, 'after a reload the device opens its pharmacy and asks for email and password');
    await c.getByLabel('Email', { exact: true }).fill('bea@browser.rx');
    await c.getByLabel('Password', { exact: true }).fill('wrong-password-1');
    await c.getByRole('button', { name: 'Sign in' }).click();
    check(/Wrong email or password/.test(await c.locator('.notice').last().textContent({ timeout: 10000 })), 'a wrong password is refused by the cloud');
    await c.getByLabel('Password', { exact: true }).fill('bea-pass-12345');
    await c.getByRole('button', { name: 'Sign in' }).click();
    await c.waitForSelector('.side nav a', { state: 'attached', timeout: 30000 });
    await go(c, '/customers', 'Customers');
    check((await c.textContent('main')).includes('Browser Sync Client'), 'the pharmacy’s data is kept on the device');
    await signOut(c);
    await c.getByRole('button', { name: 'Use the demo pharmacy instead' }).click();
    await c.getByRole('button', { name: /Ann Namuli/ }).waitFor({ timeout: 60000 });
    check(true, 'back to the demo pharmacy');
    await c.context().close();
    // the refused password is a 401 from the cloud, which Chromium logs; it is the expected answer, not a fault
    for (let i = errors.length - 1; i >= 0; i--) if (/status of 401/.test(errors[i])) errors.splice(i, 1);
  } finally { proc.kill(); rmSync(cdir, { recursive: true, force: true }); }
}

check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
server.close();
console.log(failed ? `\n${failed} FAILED` : '\nall browser checks passed');
process.exit(failed ? 1 : 0);
