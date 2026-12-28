// Surface style (1.42, review items 7 and 8): Clinic only. The retired styles (glassmorphism, claymorphism and the
// rest) open in Clinic on a device that kept one.
//   node v32-surface.mjs <base> <ownerKey> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { CHROME } from './chrome.mjs';
const [base, ownerKey, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 140) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const setVal = (p, sel, val) => p.evaluate((sel, val) => { const i = document.querySelector(sel); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, val);
const clickSignIn = (p) => p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
const surfaceAttr = (p) => p.evaluate(() => document.documentElement.getAttribute('data-surface'));
// 1.22.0: the styles are in This device → Look (the theme menu has only the four themes)
const openMenu = async (p) => { await p.evaluate(() => { location.hash = '#/appearance'; }); await wait(700); };

// 1.17.0: the Linux and Apple styles too (the last one picked is the one checked after the reload)
const STYLES = [['Glassmorphism', 'glass'], ['Claymorphism', 'clay'], ['Skeuomorphism', 'skeuomorphism'], ['GNOME', 'gnome'], ['KDE Plasma', 'kde'], ['elementary OS', 'elementary'], ['Ubuntu', 'ubuntu'], ['iOS', 'ios'], ['Liquid Glass', 'liquid'], ['Neumorphism', 'neumorphism']];

const t = await owner('/tenants', { name: 'Style Pharmacy', admin: { name: 'Stella', email: 'stella@test.rx', password: 'stella-pass-12' } });
const slug = t.tenant.slug, tid = t.tenant.id;
const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const p = await (await b.createBrowserContext()).newPage();
await p.setViewport({ width: 1280, height: 860 });
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(700);
await setVal(p, 'input[autocomplete=username]', 'stella@test.rx');
await setVal(p, 'input[type=password]', 'stella-pass-12');
await clickSignIn(p);
await p.waitForSelector('.sidebar', { timeout: 20000 }); await wait(1200);

// 1.37.0: Clinic (the rebuild's look) is the default on a device that has not picked a style
const sideBg = (p) => p.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).backgroundImage);
check('default surface style is Clinic', (await surfaceAttr(p)) === 'clinic', String(await surfaceAttr(p)));
check('Clinic: the top bar is plain (no blur)', await p.evaluate(() => { const t = getComputedStyle(document.querySelector('.topbar')); return t.backdropFilter === 'none' || t.backdropFilter === ''; }));
const clinicSide = await sideBg(p);
// 1.42 (items 7, 8): Clinic is the only style; a device that kept another one opens in Clinic
await openMenu(p); await wait(250);
check('This device → Look offers no style choice', await p.evaluate(() => !document.querySelector('.look-card .style-item')));
for (const [name, id] of [['Flat', 'flat'], ...STYLES]) {
  await p.evaluate((id) => localStorage.setItem('rxpos-surface-style', id), id);
  await p.goto(base + '/' + slug + '#/', { waitUntil: 'networkidle2' }); await wait(900);
  check(`a device that kept ${name} opens in Clinic`, (await surfaceAttr(p)) === 'clinic', String(await surfaceAttr(p)));
}
check('Clinic: the menu looks as it did', (await sideBg(p)) === clinicSide);
await p.screenshot({ path: `${out}/clinic.png` });

await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
