// The public website of rxposug.com (27 Nov 2026, the owner's pick from the SmarterPOS review; redesigned 29 Nov 2026
// after the poscream/ugapos review, then given a dashboard home the same day, the owner's pick "B", with "only a top
// bar"): the top bar has the logo, Product and Learn drop-down menus, Pricing, search, Sign in and "Book a free demo"
// (on a phone, a ☰ menu slides in with every page), and the home address is a short dashboard (a welcome card, figures, tiles, the latest guides, the price, questions).
// Every longer section has its own page at #/learn/<page>: features, how it works, pricing, questions and the
// "Book a free demo" form that emails the owner (worker/index.ts contactRequest), plus the pages in Learn.jsx.
// The site has its own fixed colours (styles.css .front-page), so an app colour theme left in this browser never
// changes it. Shown on the web only, at the site's home address, to someone not signed in;
// "Sign in" opens the usual sign-in (#/sign-in). A pharmacy's own address (rxposug.com/<pharmacy>) and the apps go
// straight to sign-in as before. The words are RxPOS's own; nothing here holds or sends pharmacy data.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CalendarClock, ShieldCheck, Smartphone, WifiOff, ClipboardCheck, ShoppingBag, Building2, Sparkles, Send, CheckCircle2, LogIn, MessageCircle, Phone, MapPin, Check, X,
  LayoutDashboard, ListChecks, MonitorSmartphone, Tag, CalendarCheck, PlayCircle, Newspaper, BookOpen, HelpCircle, ArrowLeftRight, Search, Menu, ChevronDown, Headphones } from 'lucide-react';
import { Logo } from '../logo.tsx';
import Learn, { ARTICLES, VIDEOS } from './Learn.tsx';
import { cloudUrl } from '../cloud.ts';
import { isWeb, pharmacySlugFromUrl } from '../platform.ts';
import tillShot from '../assets/site/react-till.webp';
import dashShot from '../assets/site/react-dashboard.webp';
import phoneShot from '../assets/site/phone-inventory.webp';

/** How to reach RxPOS (the owner's number, 29 Nov 2026), for calls and WhatsApp */
export const CONTACT = { phone: '+256 777 224809', tel: '+256777224809', whatsapp: 'https://wa.me/256777224809?text=' + encodeURIComponent('Hello RxPOS, I would like a demo for my pharmacy.') };
/** The starting price shown on the website, per year (the owner's figure, 29 Nov 2026) */
export const PRICE_FROM = 'UGX 500,000';
/** Where every "Book a free demo" goes */
export const DEMO = '#/learn/demo';

/** The website shows on the live site's home address only (tests and other hosts keep opening on sign-in, unless
 *  a test sets this tab's flag) */
export function showsWelcome(loc = typeof location === 'undefined' ? null : location, flag = () => { try { return sessionStorage.getItem('rxpos-test-welcome') === '1'; } catch { return false; } }) {
  if (!isWeb || !loc) return false;
  if (pharmacySlugFromUrl()) return false;
  const home = /^(www\.)?rxposug\.com$/.test(loc.hostname) || flag();
  return home && (loc.hash === '' || loc.hash === '#' || loc.hash === '#/' || loc.hash.startsWith('#/learn'));
}

/** Is the home page the website (website/, at rxposug.com/)? On the live site only, so tests and other hosts keep this
 *  page's own home. */
export function siteHomeIsWebsite(loc = typeof location === 'undefined' ? null : location) {
  return !!loc && isWeb && /^(www\.)?rxposug\.com$/.test(loc.hostname) && !pharmacySlugFromUrl();
}

/** The site's pages, as the phone menu and the footer group them: [page, label, icon, one line for menus and tiles] */
export const NAV: any[] = [
  ['Overview', [['', 'Home', LayoutDashboard, 'RxPOS at a glance']]],
  ['Product', [
    ['features', 'Features', Sparkles, 'Till, stock and expiry, controlled drugs, reports'],
    ['how-it-works', 'How it works', ListChecks, 'Selling on RxPOS the same day'],
    ['downloads', 'Devices and downloads', MonitorSmartphone, 'Windows, Android, or the browser'],
  ]],
  ['Buy', [
    ['pricing', 'Pricing', Tag, `From ${PRICE_FROM} a year, all included`],
    ['demo', 'Book a free demo', CalendarCheck, 'We call or WhatsApp you and show you RxPOS'],
  ]],
  ['Learn', [
    ['videos', 'How-to videos', PlayCircle, 'Short clips from the real app'],
    ['articles', 'Blog and guides', Newspaper, 'Stock, money and inspections'],
    ['guide', 'Help guide', BookOpen, 'The everyday jobs at the counter'],
    ['faq', 'Questions', HelpCircle, 'What pharmacies ask us'],
    ['moving', 'Moving to RxPOS', ArrowLeftRight, 'From books, Excel or another system'],
  ]],
];
const PAGES = NAV.flatMap(([, items]) => items);
/** The top bar's drop-down menus; Pricing sits beside them as a plain link */
const MENUS: any[] = [['Product', ['features', 'how-it-works', 'downloads', 'demo']], ['Learn', ['videos', 'articles', 'guide', 'faq', 'moving']]];
const href = (k: any) => (k ? '#/learn/' + k : '#/');
const pageOf = (k: any) => PAGES.find((x) => x[0] === k);

export const FEATURES: any[] = [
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
const QUOTES: any[] = [];

export const FAQ: any[] = [
  ['Does it work without the internet?', 'Yes, in the Windows and Android apps. They keep the pharmacy on the device and keep selling, receiving stock and counting offline; changes go up automatically when the connection returns. The web version is online only and keeps nothing on the computer, which suits a shared or office computer.'],
  ['Is RxPOS only for pharmacies?', 'Yes. Batches and expiry, the controlled drugs register, prescriptions, refill reminders, insurance and drug information are built in rather than added on.'],
  ['Does RxPOS make us NDA compliant?', 'It keeps the records an inspection looks at (purchases with batch and expiry, sales and dispensing, the controlled drugs register, write-offs and transfers) as part of normal work. Meeting the rules is still the licence holder\'s job.'],
  ['What happens if two counters sell the last pack while offline?', 'Both sales are kept. When the devices sync, the batch shows below zero and the dashboard asks a manager to count it, so the shortfall is never hidden.'],
  ['Can we move from Excel or another system?', 'Yes. Import your medicine list from Excel or CSV with column matching, or start from the built-in catalog, and bring your customers and suppliers across.'],
  ['What do we need?', 'A Windows PC or an Android phone or tablet. A barcode scanner and a receipt printer help but are not required; scanning with the phone camera works too.'],
  ['Who can see our data?', 'Your staff, with what their role allows. You can export your sales, stock and reports to Excel or CSV at any time.'],
  ['What does it cost?', `From ${PRICE_FROM} a year, depending on how many branches and counters you have. Setting up, loading your medicines and showing your team how are included. Book a free demo and we will give you an exact price.`],
  ['How do we get help?', `Call or WhatsApp us on ${CONTACT.phone}, or use the demo form on this site. Each device can also send a private error report to us, without personal data.`],
];

/** What the top bar's search finds: the pages, the blog, the videos and the questions */
const SEARCH = [
  ...PAGES.map(([k, label, , line]) => [label, line, href(k)]),
  ...ARTICLES.map((a) => [a[1], 'Blog · ' + a[4], '#/learn/articles/' + a[0]]),
  ...VIDEOS.map((v) => [v[1], 'Video · ' + v[3], '#/learn/videos']),
  ...FAQ.map(([q]) => [q, 'Questions', '#/learn/faq']),
  ...FEATURES.map(([, t]) => [t, 'Features', '#/learn/features']),
];

const demoBtn = (label = 'Book a free demo', cls = 'btn primary') => <a className={cls} href={DEMO}>{label} <ArrowRight size={16} aria-hidden="true" /></a>;
const Head = ({ id, kicker, title, lead, h1 }: any) => (
  <div className="wl-head">
    <p className="wl-kicker">{kicker}</p>
    {h1 ? <h1 id={id}>{title}</h1> : <h2 id={id}>{title}</h2>}
    {lead && <p className="wl-sub">{lead}</p>}
  </div>
);

function SiteSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => { const w = q.trim().toLowerCase(); return w.length < 2 ? [] : SEARCH.filter(([t, l]) => (t + ' ' + l).toLowerCase().includes(w)).slice(0, 7); }, [q]);
  const pick = (h: any) => { location.hash = h; setQ(''); setOpen(false); };
  return (
    <div className="wl-search" role="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Search size={16} aria-hidden="true" />
      <input type="search" value={q} placeholder="Search features, guides, questions…" aria-label="Search the RxPOS website" onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) pick(hits[0][2]); if (e.key === 'Escape') setOpen(false); }} />
      {open && q.trim().length >= 2 && (
        <div className="wl-search-hits">
          {hits.length ? hits.map(([t, l, h]) => <a key={t + h} href={h} onClick={(e) => { e.preventDefault(); pick(h); }}><b>{t}</b><small>{l}</small></a>)
            : <p className="muted">Nothing found. <a href={DEMO}>Ask us instead</a></p>}
        </div>
      )}
    </div>
  );
}

export default function Welcome({ onSignIn, page = '' }: any) {
  const kind = String(page).split('/')[0];
  const [menu, setMenu] = useState<any>(null);
  const [drawer, setDrawer] = useState(false);
  const topRef = useRef<any>(null);
  useEffect(() => { if (!/^guide\/\d/.test(page)) window.scrollTo(0, 0); setMenu(null); setDrawer(false); }, [page]);
  useEffect(() => {
    if (!menu && !drawer) return undefined;
    const away = (e: any) => { if (menu && !topRef.current?.contains(e.target)) setMenu(null); };
    const esc = (e: any) => { if (e.key === 'Escape') { setMenu(null); setDrawer(false); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [menu, drawer]);
  const brand = <a className="brand" href="#/"><Logo size={30} /> <span className="wordmark">Rx<span className="brand-accent">POS</span></span></a>;
  const content = {
    '': <Home />, features: <FeaturesPage />, 'how-it-works': <HowPage />, pricing: <PricingPage />, faq: <FaqPage />, demo: <DemoPage />,
  }[kind] ?? <Learn page={page} key={page} />;

  return (
    <div className={'front-page wl-shell' + (drawer ? ' drawer-open' : '')}>
      <aside className="wl-side" id="wl-side" aria-label="Website menu">
        <div className="wl-side-head">{brand}<button type="button" className="wl-icon-btn wl-side-close" onClick={() => setDrawer(false)} aria-label="Close the menu"><X size={20} /></button></div>
        <nav className="wl-side-nav" aria-label="Website pages">
          {NAV.map(([group, items]) => (
            <div key={group} className="wl-side-group">
              <p>{group}</p>
              {items.map(([k, label, Icon]: any) => <a key={k} href={href(k)} className={k === kind ? 'on' : undefined} aria-current={k === kind ? 'page' : undefined}><Icon size={18} aria-hidden="true" />{label}</a>)}
            </div>
          ))}
        </nav>
        <div className="wl-side-help">
          <b><Headphones size={16} aria-hidden="true" />Talk to a person</b>
          <a href={'tel:' + CONTACT.tel}>{CONTACT.phone}</a>
          <a href={CONTACT.whatsapp} target="_blank" rel="noreferrer">WhatsApp us</a>
        </div>
      </aside>
      <button type="button" className="wl-scrim" aria-label="Close the menu" tabIndex={-1} onClick={() => setDrawer(false)} />

      <div className="wl-col">
        <header className="wl-top" ref={topRef}>
          <div className="wl-top-in">
          <button type="button" className="wl-icon-btn wl-burger" onClick={() => setDrawer(true)} aria-label="Open the menu" aria-controls="wl-side" aria-expanded={drawer}><Menu size={20} /></button>
          <span className="wl-top-brand">{brand}</span>
          <nav className="wl-menus" aria-label="Menus">
            {MENUS.map(([name, keys]) => (
              <div key={name} className={'wl-menu' + (menu === name ? ' open' : '') + (keys.includes(kind) ? ' on' : '')}>
                <button type="button" className="wl-menu-btn" aria-expanded={menu === name} aria-haspopup="true" onClick={() => setMenu(menu === name ? null : name)}>{name}<ChevronDown size={15} aria-hidden="true" /></button>
                {menu === name && (
                  <div className="wl-drop" role="menu">
                    {keys.map((k: any) => { const [, label, Icon, line] = pageOf(k); return <a key={k} role="menuitem" href={href(k)}><span className="wl-ic"><Icon size={18} aria-hidden="true" /></span><span><b>{label}</b><small>{line}</small></span></a>; })}
                  </div>
                )}
              </div>
            ))}
            <a className={'wl-menu-link' + (kind === 'pricing' ? ' on' : '')} href={href('pricing')} aria-current={kind === 'pricing' ? 'page' : undefined}>Pricing</a>
          </nav>
          <SiteSearch />
          <div className="wl-top-actions">
            <button type="button" className="btn ghost sm" onClick={onSignIn}><LogIn size={16} />Sign in</button>
            {demoBtn('Book a free demo', 'btn primary sm wl-top-demo')}
          </div>
          </div>
        </header>

        <main className={'wl-body' + (kind ? '' : ' wl-main')}>{content}</main>

        <footer className="wl-foot">
          <div className="wl-foot-grid">
            <div>{brand}<p>Pharmacy point of sale, stock and books, made in Uganda.</p></div>
            {NAV.slice(1).map(([group, items]) => <nav key={group} aria-label={group} className="wl-foot-links"><h4>{group}</h4>{items.map(([k, label]: any) => <a key={k} href={href(k)}>{label}</a>)}</nav>)}
            <div className="wl-foot-links"><h4>Contact</h4><a href={'tel:' + CONTACT.tel}>{CONTACT.phone}</a><a href={CONTACT.whatsapp} target="_blank" rel="noreferrer">WhatsApp</a><button type="button" className="link-btn" onClick={onSignIn}>Sign in</button></div>
          </div>
          <p className="wl-copy">© {new Date().getFullYear()} RxPOS · Pharmacy point of sale, made in Uganda</p>
        </footer>
      </div>
      <a className="wl-wa" href={CONTACT.whatsapp} target="_blank" rel="noreferrer" aria-label="WhatsApp RxPOS"><MessageCircle size={26} /></a>
    </div>
  );
}

/** The home address: a short dashboard that leads to every page */
function Home() {
  const tiles = ['features', 'how-it-works', 'videos', 'downloads'];
  return (
    <>
      <section className="wl-hello wl-dark" id="wl-hero" aria-labelledby="wl-h-title">
        <div className="wl-hello-text">
          <p className="wl-kicker">Pharmacy point of sale · Made in Uganda</p>
          <h1 id="wl-h-title">Your whole pharmacy, <em>live on one screen.</em></h1>
          <p className="wl-lead">Batches and expiry, the controlled drugs register, MTN MoMo and Airtel Money, and every branch in one view. It keeps selling when the internet drops.</p>
          <div className="wl-cta">{demoBtn()}<a className="btn ghost" href="#/learn/videos"><PlayCircle size={17} aria-hidden="true" />Watch the videos</a></div>
          <ul className="wl-ticks"><li><Check size={15} aria-hidden="true" />Works offline</li><li><Check size={15} aria-hidden="true" />9,700 Ugandan medicines ready</li><li><Check size={15} aria-hidden="true" />Selling the same day</li></ul>
        </div>
        <div className="wl-hello-shot" aria-hidden="true"><img src={dashShot} alt="" width="1440" height="900" /></div>
      </section>

      <ul className="wl-proof" aria-label="At a glance">
        <li><strong>9,700</strong> Ugandan medicines ready to load</li>
        <li><strong>Seconds</strong> to update every branch after a sale</li>
        <li><strong>Offline</strong> the counter keeps selling without internet</li>
        <li><strong>3 ways</strong> Windows, Android and the web</li>
      </ul>

      <section aria-labelledby="wl-t-title" className="wl-home-block">
        <div className="wl-row-head"><h2 id="wl-t-title">Start here</h2><a href="#/learn/features">Everything RxPOS does <ArrowRight size={14} aria-hidden="true" /></a></div>
        <div className="wl-tiles">
          {tiles.map((k) => { const [, label, Icon, line] = pageOf(k); return <a key={k} className="wl-tile" href={href(k)}><span className="wl-ic"><Icon size={20} aria-hidden="true" /></span><h3>{label}</h3><p>{line}</p><span className="wl-go">Open <ArrowRight size={14} aria-hidden="true" /></span></a>; })}
        </div>
      </section>

      <div className="wl-home-row">
        <section className="wl-box" aria-labelledby="wl-g-title">
          <div className="wl-row-head"><h2 id="wl-g-title">Latest guides</h2><a href="#/learn/articles">The blog <ArrowRight size={14} aria-hidden="true" /></a></div>
          <ul className="wl-list">{ARTICLES.slice(-3).reverse().map((a) => <li key={a[0]}><a href={'#/learn/articles/' + a[0]}><b>{a[1]}</b><small>{a[4]}</small></a></li>)}</ul>
        </section>
        <section className="wl-box wl-price-mini" aria-labelledby="wl-p-title">
          <p className="wl-kicker">Pricing</p>
          <h2 id="wl-p-title" className="wl-amount">{PRICE_FROM}<small> / year</small></h2>
          <p className="muted">Setting up, loading your medicines, training, updates and help are all included.</p>
          <div className="wl-cta">{demoBtn('Get my exact price')}<a className="btn ghost" href="#/learn/pricing">What is included</a></div>
        </section>
      </div>

      <div className="wl-home-row">
        <section className="wl-box" aria-labelledby="wl-q-title">
          <div className="wl-row-head"><h2 id="wl-q-title">Questions pharmacies ask</h2><a href="#/learn/faq">All questions <ArrowRight size={14} aria-hidden="true" /></a></div>
          <div className="wl-faq">{FAQ.slice(0, 3).map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </section>
        <section className="wl-box wl-dark wl-talk" aria-labelledby="wl-c-title">
          <p className="wl-kicker">Book a free demo</p>
          <h2 id="wl-c-title">See RxPOS running with your own medicines.</h2>
          <ul className="wl-contact">
            <li><a href={'tel:' + CONTACT.tel}><Phone size={17} aria-hidden="true" />{CONTACT.phone}</a></li>
            <li><a href={CONTACT.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={17} aria-hidden="true" />WhatsApp us</a></li>
          </ul>
          {demoBtn('Book a free demo', 'btn primary block')}
        </section>
      </div>

      {QUOTES.length > 0 && <section className="wl-home-block" aria-labelledby="wl-r-title">
        <div className="wl-row-head"><h2 id="wl-r-title">Pharmacies on RxPOS</h2></div>
        <div className="wl-quotes">{QUOTES.map(([q, who, where]) => <figure key={who} className="wl-quote"><blockquote>{q}</blockquote><figcaption><b>{who}</b><small>{where}</small></figcaption></figure>)}</div>
      </section>}
    </>
  );
}

function FeaturesPage() {
  return (
    <>
      <section className="wl-section" id="wl-features" aria-labelledby="wl-f-title">
        <Head h1 id="wl-f-title" kicker="Features" title="Built for the way a pharmacy works." lead="Not a shop till with a medicine list added on. Every screen starts from batches, prescriptions and the rules a pharmacist follows." />
        <div className="wl-grid">
          {FEATURES.map(([Icon, title, text], i) => (
            <article key={title} className={'wl-card' + (i === 0 ? ' big' : i === 1 ? ' dark' : '')}>
              <span className="wl-ic"><Icon size={20} aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p>
              {i === 0 && <img src={dashShot} alt="The RxPOS dashboard with batches expiring soon" width="1440" height="900" />}
            </article>
          ))}
        </div>
        <div className="wl-chips">{MORE.map((t) => <span key={t}>{t}</span>)}</div>
      </section>

      <section className="wl-section" aria-labelledby="wl-b-title">
        <Head id="wl-b-title" kicker="From books to RxPOS" title="From the paper register to a pharmacy you can see." lead="Most pharmacies still run on exercise books, Excel and a calculator. RxPOS replaces the counting, copying and guessing with one record everyone trusts." />
        <div className="wl-ba">
          <div className="wl-panel"><p className="wl-tag">Before</p><h3>Every evening, the same work by hand</h3><ul>{BEFORE.map((t) => <li key={t}><X size={16} aria-hidden="true" />{t}</li>)}</ul></div>
          <div className="wl-panel after"><p className="wl-tag">With RxPOS</p><h3>The pharmacy, live, from any phone</h3><ul>{AFTER.map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}</ul></div>
        </div>
      </section>

      <section className="wl-section wl-dark wl-tour-panel" aria-labelledby="wl-s-title">
        <Head id="wl-s-title" kicker="The real screens" title="This is what your counter sees." lead="Search, scan or type a shortcut. Expiry shows on every item, and every way to pay is one tap away." />
        <div className="wl-shot">
          <div className="wl-frame"><i /><img src={tillShot} alt="The RxPOS till: medicines with price, stock and expiry, and the current sale" width="1440" height="900" loading="lazy" /></div>
          <div className="wl-phone" aria-hidden="true"><img src={phoneShot} alt="" width="360" height="779" loading="lazy" /></div>
        </div>
        <div className="wl-captions">
          <div><b>Sell in seconds</b>Barcode, phone camera or keyboard: F2 opens the till and F9 charges.</div>
          <div><b>Pay any way</b>Cash, MoMo, Airtel Money, card, insurance or credit on one receipt.</div>
          <div><b>Safe by default</b>Expired batches are blocked unless the pharmacist says why.</div>
        </div>
        <p className="wl-tour-more"><a className="btn ghost" href="#/learn/videos">Watch the how-to videos <ArrowRight size={16} aria-hidden="true" /></a></p>
      </section>

      <Learn page="features" />
      <Cta />
    </>
  );
}

function HowPage() {
  return (
    <>
      <section className="wl-section" id="wl-start" aria-labelledby="wl-s-title">
        <Head h1 id="wl-s-title" kicker="How it works" title="Selling on RxPOS the same day." lead={<>Moving from books, Excel or another system? <a href="#/learn/moving">Here is how it works</a>.</>} />
        <ol className="wl-steps">{STEPS.map(([title, text, tag]) => <li key={title}><h3>{title}</h3><p>{text}</p><span className="wl-step-tag">{tag}</span></li>)}</ol>
      </section>
      <section className="wl-section wl-split" aria-labelledby="wl-d-title">
        <div>
          <Head id="wl-d-title" kicker="Devices" title="Runs on what you already have." lead="One account and the same data everywhere. Barcode scanners and receipt printers plug straight in, and the phone camera scans too." />
          <div className="wl-cta"><a className="btn primary" href="#/learn/downloads">Devices and downloads <ArrowRight size={16} aria-hidden="true" /></a><a className="btn ghost" href="#/learn/videos"><PlayCircle size={17} aria-hidden="true" />Watch the videos</a></div>
        </div>
        <div className="wl-shot small" aria-hidden="true">
          <div className="wl-frame light"><i /><img src={dashShot} alt="" width="1440" height="900" loading="lazy" /></div>
          <div className="wl-phone"><img src={phoneShot} alt="" width="360" height="779" loading="lazy" /></div>
        </div>
      </section>
      <Cta />
    </>
  );
}

function PricingPage() {
  return (
    <>
      <section className="wl-section" id="wl-price" aria-labelledby="wl-p-title">
        <div className="wl-price">
          <div>
            <p className="wl-kicker">Pricing</p>
            <h1 id="wl-p-title">One clear price for the whole pharmacy.</h1>
            <p className="wl-sub">The price depends on how many branches and counters you have. Book a free demo and we will give you an exact figure, with nothing hidden.</p>
          </div>
          <div className="wl-price-card">
            <p className="wl-tag">Starting from</p>
            <p className="wl-amount">{PRICE_FROM}<small> / year</small></p>
            <ul>{PRICE_INCLUDES.map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}</ul>
            {demoBtn('Get my exact price', 'btn primary block')}
          </div>
        </div>
      </section>
      <section className="wl-section wl-faq-grid" aria-labelledby="wl-q-title">
        <Head id="wl-q-title" kicker="Questions" title="Before you buy." />
        <div className="wl-faq">{FAQ.filter(([q]) => /cost|need|move|data/i.test(q)).map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
      </section>
    </>
  );
}

function FaqPage() {
  return (
    <section className="wl-section wl-faq-grid" id="wl-faq" aria-labelledby="wl-q-title">
      <div>
        <Head h1 id="wl-q-title" kicker="Questions" title="Questions pharmacies ask." lead="Something else? Call or WhatsApp us and a person answers." />
        <div className="wl-cta"><a className="btn ghost" href={CONTACT.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp us</a>{demoBtn()}</div>
      </div>
      <div className="wl-faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
    </section>
  );
}

/** "Book a free demo": a closing band on the other pages */
function Cta() {
  return (
    <div className="blog-cta wl-section"><div><h2>See RxPOS running with your own medicines</h2><p>We will call or WhatsApp you and show you RxPOS.</p></div>{demoBtn()}</div>
  );
}

function DemoPage() {
  const [form, setForm] = useState({ name: '', pharmacy: '', phone: '', email: '', town: '', branches: '', message: '', website: '' });
  const [state, setState] = useState({ busy: false, sent: false, error: '' });
  const set = (k: any) => (e: any) => setForm({ ...form, [k]: e.target.value });
  const send = async (e: any) => {
    e.preventDefault();
    setState({ busy: true, sent: false, error: '' });
    try {
      const r = await fetch(String(cloudUrl()).replace(/\/+$/, '') + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Your message could not be sent just now. Please try again.');
      setState({ busy: false, sent: true, error: '' });
    } catch (err: any) {
      setState({ busy: false, sent: false, error: err.message === 'Failed to fetch' ? 'No internet connection. Please try again when you are online.' : err.message });
    }
  };
  return (
    <section className="wl-section" id="wl-contact" aria-labelledby="wl-c-title">
      <div className="wl-band">
        <div>
          <p className="wl-kicker">Book a free demo</p>
          <h1 id="wl-c-title">See RxPOS running with your own medicines.</h1>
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
    </section>
  );
}
