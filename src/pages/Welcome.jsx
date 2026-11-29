// The public front page of rxposug.com (27 Nov 2026, the owner's pick from the SmarterPOS review; redesigned 29 Nov 2026
// after the poscream/ugapos review): what RxPOS does for a pharmacy, real screens, how a pharmacy starts, the starting
// price, common questions, and a "Book a free demo" form that emails the owner (worker/index.js contactRequest).
// The page has its own fixed colours (styles.css .front-page), so an app colour theme left in this browser never
// changes it. Shown on the web only, at the site's home address, to someone not signed in;
// "Sign in" opens the usual sign-in (#/sign-in). A pharmacy's own address (rxposug.com/<pharmacy>) and the apps go
// straight to sign-in as before. The words are RxPOS's own; nothing here holds or sends pharmacy data.
import { useEffect, useState } from 'react';
import { ArrowRight, CalendarClock, ShieldCheck, Smartphone, WifiOff, ClipboardCheck, ShoppingBag, Building2, Sparkles, Send, CheckCircle2, LogIn, MessageCircle, Phone, MapPin, Check, X, AlertTriangle } from 'lucide-react';
import { Logo } from '../logo.jsx';
import AppDownloads from '../components/AppDownloads.jsx';
import Learn, { LEARN_PAGES } from './Learn.jsx';
import { cloudUrl } from '../cloud.js';
import { isWeb, pharmacySlugFromUrl } from '../platform.js';
import tillShot from '../assets/site/react-till.webp';
import dashShot from '../assets/site/react-dashboard.webp';
import phoneShot from '../assets/site/phone-inventory.webp';

/** How to reach RxPOS (the owner's number, 29 Nov 2026), for calls and WhatsApp */
export const CONTACT = { phone: '+256 777 224809', tel: '+256777224809', whatsapp: 'https://wa.me/256777224809?text=' + encodeURIComponent('Hello RxPOS, I would like a demo for my pharmacy.') };
/** The starting price shown on the front page, per year (the owner's figure, 29 Nov 2026) */
export const PRICE_FROM = 'UGX 500,000';

/** The front page shows on the live site's home address only (tests and other hosts keep opening on sign-in, unless
 *  a test sets this tab's flag) */
export function showsWelcome(loc = typeof location === 'undefined' ? null : location, flag = () => { try { return sessionStorage.getItem('rxpos-test-welcome') === '1'; } catch { return false; } }) {
  if (!isWeb || !loc) return false;
  if (pharmacySlugFromUrl()) return false;
  const home = /^(www\.)?rxposug\.com$/.test(loc.hostname) || flag();
  return home && (loc.hash === '' || loc.hash === '#' || loc.hash === '#/' || loc.hash.startsWith('#/learn'));
}

export const FEATURES = [
  [CalendarClock, 'First to expire, first to sell', 'Every delivery is a batch with its own expiry. The till sells the oldest batch first, blocks expired stock unless the pharmacist confirms why, and the dashboard lists what to sell first.'],
  [ShieldCheck, 'Controlled drugs, recorded at the counter', 'Patient, prescriber and prescription are written in the register as part of the sale, with running balances, ready for an inspection.'],
  [Smartphone, 'MTN MoMo and Airtel Money', 'Send the payment request to the customer\'s phone from the till. Cash, card, bank, insurance, credit and split payments too.'],
  [WifiOff, 'Keeps selling when the internet drops', 'The Windows and Android apps keep the whole pharmacy on the device. Changes go up within seconds once the connection is back, and the top bar always shows where things stand.'],
  [ClipboardCheck, 'Stock that matches the shelf', 'Full or blind stock counts, by shelf or by scan, several people at once. Losses need a reason and, above your limit, a manager\'s approval.'],
  [ShoppingBag, 'Reorder from real demand', 'Suggestions from what really sold, plus what customers asked for while it was out of stock. Purchase orders go to the cheapest supplier, by print or WhatsApp.'],
  [Building2, 'Every branch in one place', 'Stock per branch, transfers that are received and checked, and an owner\'s view of all branches with a summary email every evening.'],
  [Sparkles, 'Suggestions, never surprises', 'RxPOS can suggest medicine names, invoice matches and reorder levels, but a person approves every change before it is saved.'],
];

const STEPS = [
  ['Tell us about your pharmacy', 'How many branches and counters you have, and what you use today: books, Excel or another system.', 'A short call'],
  ['Your medicines, loaded for you', 'Start from the 9,700-item Ugandan catalog or import your own Excel list, with prices, batches and expiry dates.', 'Done with you'],
  ['Start selling the same day', 'Install the app on the counter PCs or Android phones, add your staff with their roles, and sell. Your team is shown how.', 'Training included'],
];

const BEFORE = ['Expiry found on the shelf, when it is too late', 'Controlled drugs copied into a separate book', 'Mobile money checked one SMS at a time', 'Stock counts that never match the till', 'Each branch phones in its numbers at night'];
const AFTER = ['The oldest batch sells first and expired stock is blocked', 'The register fills itself as part of the sale', 'MTN MoMo and Airtel Money land on the receipt', 'Counts by shelf or scan, and every loss has a reason', 'Every branch in one view, with a summary every evening'];
const MORE = ['Proformas and wholesale', 'Refunds into the same batch', 'Allergies and insurance', 'Refill reminders by WhatsApp or SMS', 'Expenses and banks', 'Payroll', 'Fridge temperature log', 'Team chat', 'Reports in Excel'];
const PRICE_INCLUDES = ['Windows, Android and web apps', 'Your medicines loaded for you', 'Your team shown how to use it', 'Updates as they come out', 'Help by phone and WhatsApp'];
/** Quotes from real RxPOS pharmacies, added only with their permission: [quote, who, where]. None yet, so the section stays hidden. */
const QUOTES = [];

export const FAQ = [
  ['Does it work without the internet?', 'Yes, in the Windows and Android apps. They keep the pharmacy on the device and keep selling, receiving stock and counting offline; changes go up automatically when the connection returns. The web version is online only and keeps nothing on the computer, which suits a shared or office computer.'],
  ['Is RxPOS only for pharmacies?', 'Yes. Batches and expiry, the controlled drugs register, prescriptions, refill reminders, insurance and drug information are built in rather than added on.'],
  ['Does RxPOS make us NDA compliant?', 'It keeps the records an inspection looks at (purchases with batch and expiry, sales and dispensing, the controlled drugs register, write-offs and transfers) as part of normal work. Meeting the rules is still the licence holder\'s job.'],
  ['What happens if two counters sell the last pack while offline?', 'Both sales are kept. When the devices sync, the batch shows below zero and the dashboard asks a manager to count it, so the shortfall is never hidden.'],
  ['Can we move from Excel or another system?', 'Yes. Import your medicine list from Excel or CSV with column matching, or start from the built-in catalog, and bring your customers and suppliers across.'],
  ['What do we need?', 'A Windows PC or an Android phone or tablet. A barcode scanner and a receipt printer help but are not required; scanning with the phone camera works too.'],
  ['Who can see our data?', 'Your staff, with what their role allows. You can export your sales, stock and reports to Excel or CSV at any time.'],
  ['What does it cost?', `From ${PRICE_FROM} a year, depending on how many branches and counters you have. Setting up, loading your medicines and showing your team how are included. Book a free demo and we will give you an exact price.`],
  ['How do we get help?', `Call or WhatsApp us on ${CONTACT.phone}, or use the form on this page. Each device can also send a private error report to us, without personal data.`],
];

export default function Welcome({ onSignIn, page = '' }) {
  const [form, setForm] = useState({ name: '', pharmacy: '', phone: '', email: '', town: '', branches: '', message: '', website: '' });
  const [state, setState] = useState({ busy: false, sent: false, error: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault();
    setState({ busy: true, sent: false, error: '' });
    try {
      const r = await fetch(String(cloudUrl()).replace(/\/+$/, '') + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Your message could not be sent just now. Please try again.');
      setState({ busy: false, sent: true, error: '' });
    } catch (err) {
      setState({ busy: false, sent: false, error: err.message === 'Failed to fetch' ? 'No internet connection. Please try again when you are online.' : err.message });
    }
  };
  // on a #/learn page, the front page's links go back to the front page first
  const go = (id) => (e) => { e.preventDefault(); if (page) { location.hash = ''; setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60); } else document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  useEffect(() => { if (page && !/^guide\/\d/.test(page)) window.scrollTo(0, 0); }, [page]);
  const demo = (label = 'Book a free demo', cls = 'btn primary') => <a className={cls} href="#wl-contact" onClick={go('wl-contact')}>{label} <ArrowRight size={16} aria-hidden="true" /></a>;
  const head = (id, kicker, title, lead, center) => (
    <div className={'wl-head' + (center ? ' center' : '')}>
      <p className="wl-kicker">{kicker}</p>
      <h2 id={id}>{title}</h2>
      {lead && <p className="wl-sub">{lead}</p>}
    </div>
  );
  return (
    <div className="front-page">
      <header className="wl-top">
        <a className="brand" href="#/" onClick={go('wl-hero')}><Logo size={30} /> <span className="wordmark">Rx<span className="brand-accent">POS</span></span></a>
        <nav aria-label="Front page">
          <a href="#wl-features" onClick={go('wl-features')}>Features</a>
          <a href="#wl-start" onClick={go('wl-start')}>How it works</a>
          <a href="#wl-price" onClick={go('wl-price')}>Pricing</a>
          <a href="#wl-faq" onClick={go('wl-faq')}>Questions</a>
          <a href="#/learn/downloads">Downloads</a>
          <a href="#/learn/articles">Blog</a>
        </nav>
        <div className="wl-top-actions">
          <button type="button" className="btn ghost sm" onClick={onSignIn}><LogIn size={16} />Sign in</button>
          {demo('Book a free demo', 'btn primary sm wl-top-demo')}
        </div>
      </header>

      {page ? <main><Learn page={page} key={page} /></main> : <main className="wl-main">
        <section className="wl-hero wl-dark" id="wl-hero">
          <div className="wl-wrap wl-hero-grid">
            <div>
              <p className="wl-kicker">Pharmacy point of sale · Made in Uganda</p>
              <h1>Safe dispensing, honest stock, clear money. <em>In every branch.</em></h1>
              <p className="wl-lead">RxPOS runs the counter, the shelves and the books of your pharmacy: batches and expiry, the controlled drugs register, MTN MoMo and Airtel Money, and every branch in one view. It keeps selling when the internet drops.</p>
              <div className="wl-cta">
                {demo()}
                <button type="button" className="btn ghost" onClick={onSignIn}>Sign in to your pharmacy</button>
              </div>
              <ul className="wl-ticks"><li><Check size={15} aria-hidden="true" />Works offline</li><li><Check size={15} aria-hidden="true" />9,700 Ugandan medicines ready</li><li><Check size={15} aria-hidden="true" />Selling the same day</li></ul>
            </div>
            <div className="wl-shot" aria-hidden="true">
              <div className="wl-frame"><i /><img src={tillShot} alt="" width="1440" height="900" /></div>
              <div className="wl-phone"><img src={phoneShot} alt="" width="360" height="779" /></div>
              <div className="wl-float wl-f1"><span className="wl-f-ic amber"><AlertTriangle size={16} /></span><span><b>Amoxicillin batch B23</b><small>Expires in 30 days · sell first</small></span></div>
              <div className="wl-float wl-f2"><span className="wl-f-ic gold"><Smartphone size={16} /></span><span><b>MoMo received · UGX 45,000</b><small>Paid on the customer&apos;s phone</small></span></div>
            </div>
          </div>
        </section>

        <ul className="wl-proof" aria-label="At a glance">
          <li><strong>9,700</strong> Ugandan medicines ready to load</li>
          <li><strong>Seconds</strong> to update every branch after a sale</li>
          <li><strong>Offline</strong> the counter keeps selling without internet</li>
          <li><strong>3 ways</strong> Windows, Android and the web</li>
        </ul>

        <section className="wl-section" aria-labelledby="wl-b-title">
          <div className="wl-wrap">
            {head('wl-b-title', 'From books to RxPOS', 'From the paper register to a pharmacy you can see.', 'Most pharmacies still run on exercise books, Excel and a calculator. RxPOS replaces the counting, copying and guessing with one record everyone trusts.')}
            <div className="wl-ba">
              <div className="wl-panel"><p className="wl-tag">Before</p><h3>Every evening, the same work by hand</h3><ul>{BEFORE.map((t) => <li key={t}><X size={16} aria-hidden="true" />{t}</li>)}</ul></div>
              <div className="wl-panel after"><p className="wl-tag">With RxPOS</p><h3>The pharmacy, live, from any phone</h3><ul>{AFTER.map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}</ul></div>
            </div>
          </div>
        </section>

        <section className="wl-section" id="wl-features" aria-labelledby="wl-f-title">
          <div className="wl-wrap">
            {head('wl-f-title', 'Features', 'Built for the way a pharmacy works.', 'Not a shop till with a medicine list added on. Every screen starts from batches, prescriptions and the rules a pharmacist follows.')}
            <div className="wl-grid">
              {FEATURES.map(([Icon, title, text], i) => (
                <article key={title} className={'wl-card' + (i === 0 ? ' big' : i === 1 ? ' dark' : '')}>
                  <span className="wl-ic"><Icon size={20} aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p>
                  {i === 0 && <img src={dashShot} alt="The RxPOS dashboard with batches expiring soon" width="1440" height="900" loading="lazy" />}
                </article>
              ))}
            </div>
            <div className="wl-chips">{MORE.map((t) => <span key={t}>{t}</span>)}<a href="#/learn/features">See everything RxPOS does <ArrowRight size={14} aria-hidden="true" /></a></div>
          </div>
        </section>

        <section className="wl-section wl-dark" aria-labelledby="wl-t-title">
          <div className="wl-wrap">
            {head('wl-t-title', 'The real screens', 'This is what your counter sees.', 'Search, scan or type a shortcut. Expiry shows on every item, and every way to pay is one tap away.', true)}
            <div className="wl-frame wl-tour"><i /><img src={tillShot} alt="The RxPOS till: medicines with price, stock and expiry, and the current sale" width="1440" height="900" loading="lazy" /></div>
            <div className="wl-captions">
              <div><b>Sell in seconds</b>Barcode, phone camera or keyboard: F2 opens the till and F9 charges.</div>
              <div><b>Pay any way</b>Cash, MoMo, Airtel Money, card, insurance or credit on one receipt.</div>
              <div><b>Safe by default</b>Expired batches are blocked unless the pharmacist says why.</div>
            </div>
            <p className="wl-tour-more"><a className="btn ghost" href="#/learn/videos">Watch the how-to videos <ArrowRight size={16} aria-hidden="true" /></a></p>
          </div>
        </section>

        {QUOTES.length > 0 && <section className="wl-section" aria-labelledby="wl-r-title">
          <div className="wl-wrap">
            {head('wl-r-title', 'Pharmacies on RxPOS', 'Trusted at the counter.')}
            <div className="wl-quotes">{QUOTES.map(([q, who, where]) => <figure key={who} className="wl-quote"><blockquote>{q}</blockquote><figcaption><b>{who}</b><small>{where}</small></figcaption></figure>)}</div>
          </div>
        </section>}

        <section className="wl-section" id="wl-start" aria-labelledby="wl-s-title">
          <div className="wl-wrap">
            {head('wl-s-title', 'How it works', 'Selling on RxPOS the same day.', <>Moving from books, Excel or another system? <a href="#/learn/moving">Here is how it works</a>.</>)}
            <ol className="wl-steps">
              {STEPS.map(([title, text, tag]) => <li key={title}><h3>{title}</h3><p>{text}</p><span className="wl-step-tag">{tag}</span></li>)}
            </ol>
          </div>
        </section>

        <section className="wl-section" id="wl-devices" aria-labelledby="wl-d-title">
          <div className="wl-wrap wl-split">
            <div>
              {head('wl-d-title', 'Devices', 'Runs on what you already have.', 'One account and the same data everywhere. Barcode scanners and receipt printers plug straight in, and the phone camera scans too.')}
              <div className="wl-apps"><AppDownloads /></div>
              <p className="wl-more-link"><a href="#/learn/downloads">What each device needs, and how to install <ArrowRight size={14} aria-hidden="true" /></a></p>
            </div>
            <div className="wl-shot small" aria-hidden="true">
              <div className="wl-frame light"><i /><img src={dashShot} alt="" width="1440" height="900" loading="lazy" /></div>
              <div className="wl-phone"><img src={phoneShot} alt="" width="360" height="779" loading="lazy" /></div>
            </div>
          </div>
        </section>

        <section className="wl-section" id="wl-price" aria-labelledby="wl-p-title">
          <div className="wl-wrap">
            <div className="wl-price">
              <div>
                <p className="wl-kicker">Pricing</p>
                <h2 id="wl-p-title">One clear price for the whole pharmacy.</h2>
                <p className="wl-sub">The price depends on how many branches and counters you have. Book a free demo and we will give you an exact figure, with nothing hidden.</p>
              </div>
              <div className="wl-price-card">
                <p className="wl-tag">Starting from</p>
                <p className="wl-amount">{PRICE_FROM}<small> / year</small></p>
                <ul>{PRICE_INCLUDES.map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}</ul>
                {demo('Get my exact price', 'btn primary block')}
              </div>
            </div>
          </div>
        </section>

        <section className="wl-section" id="wl-faq" aria-labelledby="wl-q-title">
          <div className="wl-wrap wl-faq-grid">
            <div>
              {head('wl-q-title', 'Questions', 'Questions pharmacies ask.', 'Something else? Call or WhatsApp us and a person answers.')}
              <a className="btn ghost" href={CONTACT.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp us</a>
            </div>
            <div className="wl-faq">
              {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </div>
          </div>
        </section>

        <section className="wl-section" id="wl-contact" aria-labelledby="wl-c-title">
          <div className="wl-wrap">
            <div className="wl-band">
              <div>
                <p className="wl-kicker">Book a free demo</p>
                <h2 id="wl-c-title">See RxPOS running with your own medicines.</h2>
                <p className="wl-sub">Tell us about your pharmacy and we will call or WhatsApp you, show you RxPOS and answer your questions.</p>
                <ul className="wl-contact">
                  <li><a href={'tel:' + CONTACT.tel}><Phone size={17} aria-hidden="true" />{CONTACT.phone}</a></li>
                  <li><a href={CONTACT.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={17} aria-hidden="true" />WhatsApp us</a></li>
                  <li><span><MapPin size={17} aria-hidden="true" />Uganda</span></li>
                </ul>
              </div>
              {state.sent ? (
                <div className="notice wl-sent" role="status"><CheckCircle2 size={18} /> Thank you. Your message is with us and we will be in touch soon.</div>
              ) : (
                <form className="wl-form" onSubmit={send}>
                  <label className="field"><span>Your name</span><input value={form.name} onChange={set('name')} required minLength={2} maxLength={80} autoComplete="name" /></label>
                  <label className="field"><span>Pharmacy</span><input value={form.pharmacy} onChange={set('pharmacy')} required minLength={2} maxLength={120} autoComplete="organization" /></label>
                  <label className="field"><span>Phone or WhatsApp</span><input type="tel" value={form.phone} onChange={set('phone')} required pattern="\+?[\d\s\-]{9,16}" placeholder="07XX XXX XXX" autoComplete="tel" /></label>
                  <label className="field"><span>Email (optional)</span><input type="email" value={form.email} onChange={set('email')} maxLength={120} autoComplete="email" /></label>
                  <label className="field"><span>Town</span><input value={form.town} onChange={set('town')} maxLength={60} autoComplete="address-level2" /></label>
                  <label className="field"><span>Branches</span><select value={form.branches} onChange={set('branches')}><option value="">Choose</option><option>1</option><option>2–3</option><option>4–10</option><option>More than 10</option></select></label>
                  <label className="field wl-wide"><span>Anything we should know? (optional)</span><textarea rows={3} value={form.message} onChange={set('message')} maxLength={1500} /></label>
                  <label className="wl-trap" aria-hidden="true">Leave this empty<input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label>
                  {state.error && <div className="error wl-wide" role="alert">{state.error}</div>}
                  <div className="wl-wide"><button className="btn primary block" disabled={state.busy}><Send size={16} />{state.busy ? 'Sending…' : 'Book my free demo'}</button>
                    <small className="muted">We use these details only to contact you about RxPOS.</small></div>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>}

      <footer className="wl-foot">
        <div className="wl-foot-grid">
          <div><span className="brand"><Logo size={26} /> <span className="wordmark">Rx<span className="brand-accent">POS</span></span></span><p>Pharmacy point of sale, stock and books, made in Uganda.</p></div>
          <nav aria-label="More about RxPOS" className="wl-foot-links"><h4>Learn</h4>{LEARN_PAGES.map(([k, label]) => <a key={k} href={`#/learn/${k}`}>{label}</a>)}</nav>
          <div className="wl-foot-links"><h4>Contact</h4><a href={'tel:' + CONTACT.tel}>{CONTACT.phone}</a><a href={CONTACT.whatsapp} target="_blank" rel="noreferrer">WhatsApp</a><a href="#wl-contact" onClick={go('wl-contact')}>Book a free demo</a><button type="button" className="link-btn" onClick={onSignIn}>Sign in</button></div>
        </div>
        <p className="wl-copy">© {new Date().getFullYear()} RxPOS · Pharmacy point of sale, made in Uganda</p>
      </footer>
      <a className="wl-wa" href={CONTACT.whatsapp} target="_blank" rel="noreferrer" aria-label="WhatsApp RxPOS"><MessageCircle size={26} /></a>
    </div>
  );
}
