// Calls between two colleagues, on the local cloud, in every state of the live line (1 Jan 2027: a call never connected
// when only one of the two had an open line): up, down, or dead (looks open, nothing passes). Also: the call settings
// come back unreadable; a phone the other person had signed in on before (the owner's recordings of 2 Jan 2027); the microphone is refused; a call that is over never rings a phone that opens later; a person on
// two devices; what the chat says afterwards. Fictional people, a pretend microphone.
//   node v114-calls.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 600) : ''}`); };
const post = (p, body, key) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
const t = await post('/api/owner/tenants', { name: 'Call Test Pharmacy', admin: { name: 'Bea Admin', email: 'bea@call.rx', password: 'bea-pass-1234' } }, ownerKey);
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
await post('/api/owner/tenants/' + t.tenant.id + '/users', { user: { name: 'Dan Dispenser', email: 'dan@call.rx', role: 'dispenser', password: 'dan-pass-1234' } }, ownerKey);
const signIn = async (email, password) => post('/api/login', { email, password, tenant: t.tenant.slug });
const [bea, dan] = await Promise.all([signIn('bea@call.rx', 'bea-pass-1234'), signIn('dan@call.rx', 'dan-pass-1234')]);
const uidOf = (r) => r.user.id;

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const errors = [];
const device = async (email, pw) => {
  const x = await b.createBrowserContext(), p = await x.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.evaluateOnNewDocument(() => {
    if (!location.protocol.startsWith('http')) return; // a blank page has no storage
    const O = window.WebSocket, f = window.fetch; window.__line = sessionStorage.line || 'up'; window.__socks = []; window.__sent = [];
    window.WebSocket = class extends O {
      constructor(u) { window.__device = /device=([^&]*)/.exec(u)?.[1] || window.__device; if (window.__line === 'down') throw new Error('no line'); super(u); window.__socks.push(this); }
      set onmessage(h) { super.onmessage = (e) => { if (window.__line !== 'dead') h(e); }; }
      get onmessage() { return super.onmessage; }
      send(d) { if (/"rtc"/.test(d)) window.__sent.push(d); if (window.__line !== 'dead') super.send(d); }
    };
    window.__setLine = (v) => { window.__line = v; if (v === 'down') for (const w of window.__socks.splice(0)) w.close(); };
    window.fetch = (u, o) => (sessionStorage.badSettings && String(u.url || u).includes('/api/rtc/config') ? Promise.resolve(new Response('<html>busy</html>')) : f(u, o));
  });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('input[type=password]', { timeout: 20000 }); await wait(500);
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', pw);
  await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.includes('Sign in')).click());
  await p.waitForSelector('.topbar', { timeout: 30000 });
  return p;
};
const screen = (p) => p.evaluate(() => (document.querySelector('.call-screen')?.className || 'none') + ' ' + (document.querySelector('.call-screen')?.innerText || '').replace(/\n+/g, ' / '));
const until = async (p, re, ms) => { const end = Date.now() + ms; let s = ''; do { s = await screen(p); if (re.test(s)) return true; await wait(120); } while (Date.now() < end); return false; };
const ring = (p, id, name) => p.evaluate((d) => window.dispatchEvent(new CustomEvent('rxpos-call', { detail: d })), { id, name });
const accept = (p) => p.evaluate(() => document.querySelector('.call-btn.accept')?.click());
const over = async (...ps) => { for (const p of ps) { await p.evaluate(() => { window.__setLine('up'); document.querySelector('.call-btn.end')?.click(); }); } await wait(500); for (const p of ps) { await p.evaluate(() => [...document.querySelectorAll('.call-reason button')].find((e) => /Close/.test(e.textContent))?.click()); await until(p, /^none/, 4000); } };
const line = (p, v) => p.evaluate((x) => window.__setLine(x), v);

const [A, B] = await Promise.all([device('bea@call.rx', 'bea-pass-1234'), device('dan@call.rx', 'dan-pass-1234')]);
await wait(2000);
for (const [name, a, c] of [['both lines up', 'up', 'up'], ['the colleague\'s line is down', 'up', 'down'], ['the caller\'s line is down', 'down', 'up'], ['both lines down', 'down', 'down'], ['the colleague\'s line is dead', 'up', 'dead']]) {
  await Promise.all([line(A, a), line(B, c)]); await wait(a === c && a === 'up' ? 100 : 2000);
  await ring(A, uidOf(dan), 'Dan');
  const rang = await until(B, /ringing/, 9000); if (rang) await accept(B);
  const ok = rang && (await until(A, / live/, 9000)) && (await until(B, / live/, 4000));
  check(`${name}: it rings and connects`, ok, `rang ${rang} | ${await screen(A)} | ${await screen(B)}`);
  if (ok && name === 'the colleague\'s line is down') { await wait(2500); check('…and stays connected when copies of its messages arrive', / live/.test(await screen(A)) && / live/.test(await screen(B)), await screen(A)); }
  await over(A, B);
}

// the microphone is refused after the ring went out: the colleague is told at once, never left on "Connecting…"
await A.evaluate(() => { const m = navigator.mediaDevices; m.__g = m.getUserMedia.bind(m); m.getUserMedia = async () => { await new Promise((r) => setTimeout(r, 1500)); throw new DOMException('no', 'NotAllowedError'); }; });
await ring(A, uidOf(dan), 'Dan');
if (await until(B, /ringing/, 5000)) await accept(B);
check('the microphone is refused: the colleague\'s call ends within 4 s', (await until(A, /failed/, 4000)) && (await until(B, /^none|ended|missed/, 4000)), await screen(B));
check('…the caller reads why, and can copy a report', /Allow the microphone.*Copy report/.test(await screen(A)), await screen(A));
await A.evaluate(() => { navigator.mediaDevices.getUserMedia = navigator.mediaDevices.__g; });
await over(A, B);

// a person on two devices: answered on one, the other stops
const B2 = await device('dan@call.rx', 'dan-pass-1234'); await wait(2000);
await ring(A, uidOf(dan), 'Dan');
const two = (await until(B, /ringing/, 6000)) && (await until(B2, /ringing/, 6000)); await accept(B);
check('a person on two devices: both ring, the answered one connects, the other stops', two && (await until(A, / live/, 9000)) && (await until(B2, /^none|missed/, 4000)) && / live/.test(await screen(B)), `${await screen(A)} | ${await screen(B)} | ${await screen(B2)}`);
await over(A, B); await B2.close();

// Dan's phone, where Bea had signed in before, still has a line of hers: Dan calls Bea, she answers on her PC, and the
// "stop ringing" for her other devices must not end Dan's call
const device2 = await B.evaluate(() => window.__device), heard = [];
const lines = () => B.evaluate(() => window.__socks.map((w) => w.readyState).join());
for (let i = 0; i < 40 && !/1/.test(await lines()); i++) await wait(500); // Dan's own line is back after the checks above
const { ticket } = await post('/api/live-ticket', {}, bea.token);
const old = new WebSocket(`${base.replace('http', 'ws')}/api/live?ticket=${encodeURIComponent(ticket)}&device=${device2}`);
old.onmessage = (e) => heard.push(JSON.parse(e.data).kind);
await new Promise((r, no) => { old.onopen = r; old.onerror = no; });
await ring(B, uidOf(bea), 'Bea'); const rangPc = await until(A, /ringing/, 9000); await accept(A);
const talk = rangPc && (await until(B, / live/, 9000)) && (await until(A, / live/, 4000));
check('a phone the other person used before: she answers, and the call connects', talk && !!device2, `${rangPc} ${device2} | ${await screen(A)} | ${await screen(B)}`);
check('…the cloud does not tell that phone to stop', heard.includes('ring') && !heard.includes('hangup'), `${heard.join()} | Dan's lines ${await lines()}`);
// and a phone that is told so by an older cloud takes no notice
await B.evaluate((from) => { const id = JSON.parse(window.__sent.at(-1)).callId; window.__socks.at(-1).onmessage({ data: JSON.stringify({ type: 'rtc', kind: 'hangup', call_id: id, from_uid: from, from_name: '', data: null, at: Date.now() }) }); }, uidOf(dan));
await wait(1000);
check('…nor does the phone end its call when told', / live/.test(await screen(B)) && / live/.test(await screen(A)), `${await screen(A)} | ${await screen(B)}`);
old.close(); await over(A, B);

// a call that is over: the phone opens afterwards and stays quiet, and the next call rings
const away = 'about:blank', home = B.url();
await B.goto(away); await wait(800);
await ring(A, uidOf(dan), 'Dan'); await wait(2500); await over(A);
await B.goto(home, { waitUntil: 'domcontentloaded' }); await B.waitForSelector('.topbar', { timeout: 20000 });
check('opened after the call was hung up: it does not ring', !(await until(B, /ringing/, 5000)), await screen(B));
await ring(A, uidOf(dan), 'Dan'); if (await until(B, /ringing/, 6000)) await accept(B);
check('…and the next call connects, not "busy"', await until(A, / live/, 9000), await screen(A));
await over(A, B);

// the cloud's call settings come back unreadable (the owner's photo of 1 Jan 2027)
await A.evaluate(() => { sessionStorage.badSettings = '1'; sessionStorage.removeItem('rxpos-call-servers'); });
await A.reload({ waitUntil: 'domcontentloaded' }); await A.waitForSelector('.topbar', { timeout: 20000 }); await wait(3500);
await ring(A, uidOf(dan), 'Dan'); if (await until(B, /ringing/, 6000)) await accept(B);
check('unreadable call settings: the call still connects', await until(A, / live/, 12000), await screen(A));
await over(A, B);

const calls = async () => (await post('/api/sync', { deviceId: 'checker', since: 0, v: 2, changes: [] }, bea.token)).changes.filter((c) => c.t === 'messages' && c.rec?.call).map((c) => c.rec.call.status);
let st = []; for (let i = 0; i < 20 && !(st.includes('done') && st.includes('failed')); i++) { st = await calls(); await wait(400); }
check('the chat tells calls that connected from ones that could not', st.includes('done') && st.includes('failed'), st.join());
check('no errors on the pages', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
