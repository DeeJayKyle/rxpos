// The website's other public pages (27 Nov 2026, from the SmarterPOS review), shown inside the front page's frame
// (src/pages/Welcome.jsx) at #/learn/…: every feature grouped by job, a help guide for counter staff, pharmacy
// articles, and moving to RxPOS from books, Excel or another system. RxPOS's own words, checked against the README.
// Nothing here reads or sends pharmacy data.
// 29 Nov 2026 (the owner's picks from the poscream/ugapos review): a downloads page (#/learn/downloads) and the
// articles as a blog with guides (#/learn/articles), each with a topic and reading time.
import { ArrowRight, Check, Monitor, Smartphone, Globe, Download, Info, ScanBarcode, Printer, Camera, PlayCircle } from 'lucide-react';
import { deviceOf, downloadLinks, RELEASES_PAGE } from '../appDownloads.js';

export const LEARN_PAGES = [['features', 'All features'], ['downloads', 'Downloads'], ['guide', 'Help guide'], ['videos', 'How-to videos'], ['articles', 'Blog and guides'], ['moving', 'Moving to RxPOS']];

const FEATURE_GROUPS = [
  ['At the counter', ['Retail (F2) and wholesale (F3) tills with barcode and phone-camera scanning, and full keyboard control', 'MTN MoMo and Airtel Money requests the customer approves on their phone; cash, card, bank, insurance with co-pay, credit and split payments', 'Sales on hold (Alt+H), and a printed slip with a code that any counter of the branch can open and charge', 'Sell by the tablet, strip or box, with stock kept in single units', 'Directions labels, clinical safety checks, allergies on the customer, in-stock alternatives with the same active ingredient', '58 or 80 mm receipts with a barcode, A4 invoices, proformas (F10), refunds back into the same batches', '"Customer asked: note it" when a medicine is out of stock or not stocked']],
  ['Stock and expiry', ['Every delivery is a batch with its own expiry; sales take the earliest expiry first', 'Expired stock is blocked unless the pharmacist gives a reason', 'Stock counts: full, by shelf, by formulation, expiring, highest value, random spot checks, blind counts, several people at once', 'Losses need a reason, and above your limit a manager\'s approval; shrinkage on the dashboard', 'Batch recall lookup, a stock card per batch, write-offs and returns to the supplier', 'A batch sold below zero by two devices offline is flagged for a count']],
  ['Buying', ['Reorder suggestions from real sales and from customers turned away', 'Supplier price comparison: order from the cheapest or the last supplier', 'Requests from branch staff that a manager approves before they become orders', 'Purchase orders printed or sent by WhatsApp, received straight into Add Stock', 'Read a supplier invoice from a photo; you check and approve each line', 'A 9,700-item Ugandan medicine catalog, and Excel or CSV import']],
  ['Compliance', ['Controlled drugs register filled at the counter: patient, prescriber, prescription, running balances', 'Prescriptions with refill intervals and reminders by WhatsApp or SMS', 'Fridge and room temperature log with safe ranges', 'An audit log of who did what, and a close of day that locks the books']],
  ['Money and people', ['Shifts with cash-up (blind if you like), expected against counted cash', 'Expenses, banks, deposits and transfers, loans, debtors and creditors, a cash book', 'Payroll with PAYE and NSSF, attendance and salary advances', 'Sales and commission per staff member', 'Roles and permissions checked by the cloud, two-step sign-in, a quick PIN or fingerprint on the apps']],
  ['Owners and branches', ['Unlimited branches with transfers that are received and checked', 'A dashboard per branch and an owner\'s view of all of them', 'A summary every evening at 9 by email and SMS, and the list of what to order every morning at 7', 'A balance sheet and a cash flow statement, worked out from your own records', 'Reports for any dates, exported to PDF, Excel or CSV; your data downloadable at any time']],
  ['Devices', ['Windows and Android apps that keep the whole pharmacy on the device and work offline', 'A web version for any browser that keeps nothing on the computer', 'Changes go up within seconds; the sync status is always in sight', 'Automatic updates that go back by themselves if a new version fails to start']],
];

const GUIDE = [
  ['Signing in', ['Open the RxPOS app, or your pharmacy\'s own address on the web (rxposug.com/your-pharmacy).', 'Type your email or username and password. On the apps, tap your name and use your quick PIN next time.', 'The first sign-in on a device needs the internet: it downloads the pharmacy. After that the apps work offline.']],
  ['Making a sale', ['Press F2 for the retail till (F3 for wholesale). Scan a barcode or type part of a name and press Enter.', 'Pick the client with Alt+C if the sale is for someone you know; their allergies and insurance come with them.', 'Choose how they pay (Alt+1 to 9), type what was handed over for cash, and press F9 to charge. The receipt prints if Settings says so.', 'For MTN MoMo or Airtel Money, confirm the phone number: the customer approves on their phone and the till waits.']],
  ['Holding a sale, and sales slips', ['Serving someone else? Alt+H puts the sale on hold; tap its tab above the sale to carry on.', 'Choose "Print a slip" to give the customer a slip with a code like S-7K3Q9P. At any counter of the branch, type or scan that code in the search box: the sale opens there to charge.']],
  ['Out of stock?', ['If a medicine has run out, the till offers alternatives with the same active ingredient.', 'If the customer leaves without it, tap "Customer asked: note it". For something you don\'t stock at all, search for it and tap "Customer asked for it? Note it". Reorder counts these.']],
  ['Receiving a delivery', ['Press F4 (Add Stock). Pick the supplier, then scan or search each medicine.', 'Type the batch number, expiry date and quantity; the cost or the line total (the other is worked out).', 'A medicine you don\'t have yet can be added on the spot. Check the review, then save.']],
  ['Counting stock', ['Open Stock Count, choose what to count (a shelf, expiring stock, a random check…) and count, scanning if you like.', 'With blind counts on, you don\'t see what the system expects until you finish.', 'A manager reviews the shortages and extras, with their value, and posts the count.']],
  ['Ending your shift', ['Open Shift, count the cash in the drawer, and close. RxPOS shows expected against counted cash, by payment method.']],
  ['When the internet drops', ['The apps keep working. The top bar says Offline and how many changes are waiting; they go up by themselves when the connection is back.', 'The web version needs the internet: use the app at the counter.']],
  ['Getting help', ['Press ? on any page for its shortcuts. Your administrator can reset your password; you can also use "Forgot password?" on the sign-in page.', 'Errors on any device reach the RxPOS team privately, without personal data. Or use the Talk to us form on the front page.']],
];

/** [slug, title, lead, sections, topic] */
export const ARTICLES = [
  ['nda-inspection-checklist', 'Getting ready for an NDA inspection: a pharmacy checklist', 'What an inspector usually asks to see, and a routine that keeps it ready every day rather than the night before.', [
    ['Know what your licence allows', 'A pharmacy run by a registered pharmacist and a drug shop are licensed for different ranges of medicines. Stock only what your licence covers: no record will fix a product that should not be on the shelf.'],
    ['Purchases with batch and expiry', 'For every delivery: the supplier, the invoice, each medicine with its batch number, expiry date and quantity. Record it when the delivery arrives, before the stock reaches the shelf. In RxPOS this is Add Stock, and every batch keeps its expiry from then on.'],
    ['Sales and dispensing', 'What left the pharmacy, when, and for prescription medicines against which prescription. Keep prescriptions linked to the patient so refills can be checked.'],
    ['The controlled drugs register', 'This is where gaps appear, because it is often filled "later". The fix is to write it at the moment of the sale: patient, prescriber, prescription number and the running balance. RxPOS asks for these at the counter when a controlled medicine is sold.'],
    ['Expired and returned stock', 'An expired pack on the shelf is a problem by itself. Once a month, write off what has expired or return it to the supplier, and keep the record. Selling the earliest expiry first keeps the pile small.'],
    ['A routine that holds', 'Every delivery: record batch and expiry. Every day: close the shift and check the till matches the cash. Every week: look at what expires in the next 90 days. Every month: count controlled medicines and your fastest sellers against the books.'],
    ['Where software stops', 'A system keeps the records together and makes the gaps visible. Meeting the rules remains the licence holder\'s job.'],
  ], 'Compliance'],
  ['first-expiry-first-out', 'First expiry, first out: stop losing money on expired stock', 'Why expiry losses stay hidden, and four habits that bring them down.', [
    ['The loss nobody counts', 'Expired stock rarely shows up as a number. Packs quietly leave the count, and nobody can say what last quarter\'s expiry cost. Writing it off as a valued adjustment, with a reason, turns it into a figure you can bring down.'],
    ['New stock in front of old', 'Deliveries get unpacked where there is space, usually the front of the shelf. Older batches slide to the back and expire there. Selling by expiry date, not by what is nearest, is the cure, and it works best when the till picks the batch rather than the person.'],
    ['Know how old, not only how many', 'A count tells you there are 40 packs. Batches tell you that 12 of them expire in three weeks. Recording the batch at delivery is what makes that answer possible.'],
    ['Order from what sold', 'Reordering by how the shelf looks, or by what a supplier suggests, overstocks slow medicines. Order from the last 30 to 90 days of sales, and count the customers you had to turn away too.'],
    ['In RxPOS', 'Batches and expiry are recorded at Add Stock; the till sells the earliest expiry first and blocks expired stock; the dashboard lists what to sell first; the monthly expiry check reminds you to write off or return.'],
  ], 'Stock'],
  ['when-the-internet-drops', 'When the internet drops: what offline really has to mean at a pharmacy counter', 'Questions to ask any pharmacy system before you trust it with a busy Saturday.', [
    ['A normal day, not an edge case', 'Power cuts take the router with them, data runs out mid-shift, and a slow connection stops a counter as surely as no connection. A system that needs the cloud for every sale makes a bet against all three.'],
    ['What to ask', 'Can it sell and print a receipt with no internet at all? Does it know the prices and stock without asking a server? When the connection returns, are the sales sent without anyone pressing a button, and never twice? What happens when two counters sell the last pack while one is offline?'],
    ['Why the last question matters', 'If both sales go through and nobody is told, stock is wrong until the next count. RxPOS keeps both sales and shows the batch below zero on the dashboard so a manager counts it.'],
    ['Offline is not the same as local only', 'A system kept on one computer survives an outage but not a stolen or broken PC. The right answer is both: every device works on its own, and everything is also kept in the cloud.'],
  ], 'Choosing a system'],
  ['mobile-money-at-the-counter', 'Mobile money at the counter: payments that match the till', 'Why MoMo and Airtel Money payments go missing from the books, and a simple way to keep every one of them matched to a sale.', [
    ['The SMS problem', 'A customer pays by mobile money, shows a message on their phone, and the cashier nods. At the end of the day nobody can say which sale each payment belonged to, and a fake or mistyped message is hard to spot in a queue.'],
    ['Ask, don\'t check', 'The safer way round is for the till to ask for the money: the cashier types the customer\'s number, the customer approves on their own phone, and the sale is charged only once the payment is confirmed. Nobody has to read a message.'],
    ['One receipt, any mix', 'Customers often pay part cash, part mobile money, or part by insurance. Record each part against the same receipt so the drawer, the mobile money account and the insurer each show exactly what they owe you.'],
    ['Close the day on figures, not memory', 'At the end of the shift, compare the till\'s mobile money total with the statement, the same way you count the cash drawer. A difference found the same evening is a few calls; found at the month end it is lost.'],
    ['In RxPOS', 'The till sends the MTN MoMo or Airtel Money request to the customer\'s phone and waits for their approval. Cash, card, bank, insurance with co-pay, credit and split payments sit on the same receipt, and the shift cash-up shows the expected totals for each.'],
  ], 'Money'],
  ['reorder-from-real-sales', 'Reorder from real sales, not from the look of the shelf', 'How to set reorder levels that keep fast medicines in stock without tying up cash in slow ones.', [
    ['Two ways to get it wrong', 'Order too little of what sells and customers walk to the next pharmacy. Order too much of what doesn\'t and the cash sits on the shelf until it expires. Ordering by how full the shelf looks does both.'],
    ['Start from the last 30 to 90 days', 'For each medicine, look at how much really sold in the last one to three months and how long your supplier takes to deliver. Enough stock to cover the delivery time, plus a little extra for busy weeks, is your reorder level.'],
    ['Count the customers you turned away', 'Sales only show what you had. When a customer asks for something you are out of, or don\'t stock, write it down. Those requests are often the best guide to what to add.'],
    ['Compare suppliers on every order', 'Prices for the same medicine differ between suppliers and from month to month. Check the last price from each before you send the order.'],
    ['In RxPOS', 'Reorder suggestions come from real sales and from the "Customer asked: note it" button at the till. Purchase orders can go to the cheapest or the last supplier, printed or by WhatsApp, and are received straight into Add Stock with batches and expiry.'],
  ], 'Stock'],
  ['closing-the-shift', 'Closing the shift without arguments: a daily cash-up routine', 'A ten-minute routine at the end of each shift that keeps the drawer, the mobile money and the books in agreement.', [
    ['Why shifts, not days', 'When several people share one drawer through the day, a shortage belongs to nobody. Giving each cashier their own shift, with a float counted in and cash counted out, makes every difference traceable.'],
    ['Count before you look', 'Ask the cashier to count the drawer before seeing what the system expects. A blind count is fairer to honest staff and makes a quick "adjustment" impossible.'],
    ['Write the reason down', 'Differences happen: wrong change, a refund paid from the drawer, an expense. Record the reason with the count, while everyone still remembers, and let a manager approve anything above your limit.'],
    ['Lock the day', 'Once the shifts are closed and checked, close the day so the books can\'t be changed afterwards without it showing. Tomorrow starts from a figure everyone agreed on.'],
    ['In RxPOS', 'Shifts have a cash-up with expected against counted cash (blind if you like), payments split by method, expenses paid from the drawer, and a close of day that locks the books. The owner gets a summary email every evening at 9.'],
  ], 'Money'],
];
/** The how-to clips (#/learn/videos): [file, title, what it shows, length]. Silent clips recorded from the real app
 *  with a made-up pharmacy (scripts/record-site-videos.mjs, saved in public/videos). When the owner's voiced version is
 *  on YouTube, its id goes in the fifth place and the page links to it instead (the site's CSP allows no YouTube frame). */
export const VIDEOS = [
  ['make-a-sale', 'Make a sale in seconds', 'Find a medicine by name or barcode, see its batch and expiry, take payment and print the receipt.', '0:19'],
  ['your-day-on-the-dashboard', 'Your day on the dashboard', 'Today\'s sales and profit, what is running low, what expires soon, and the expiry list.', '0:16'],
  ['stock-and-expiry', 'Stock, batches and expiry', 'Every medicine with its next batch, expiry, stock and value, and what is running low.', '0:11'],
];

const readMins = (a) => Math.max(2, Math.round([a[1], a[2], ...a[3].flat()].join(' ').split(/\s+/).length / 200));

const MOVING = [
  ['From books', 'Start from the 9,700-item Ugandan medicine catalog: choose what you stock, set prices (worked out from the cost and your markup if you like), and enter your opening stock with batches and expiry dates as you count the shelves.'],
  ['From Excel', 'Import your medicine list from an Excel or CSV file. RxPOS matches the columns (name, prices, cost, stock, batch, expiry, barcode) and shows what it will add before anything is saved. Customers and suppliers can come across the same way.'],
  ['From another system', 'Export what you can (medicines, stock, customers, suppliers) to Excel or CSV and import it. Sales history usually stays in the old system for reference; RxPOS starts the books from your opening stock.'],
  ['Your team', 'Add each person with their role (administrator, manager, pharmacist, dispenser, cashier, or your own). The till has a training mode so nobody practises on real sales.'],
  ['Your data stays yours', 'Every list can be downloaded as a spreadsheet at any time (Settings → Backup), and a full backup in one file.'],
];

const demoLink = (label) => <a className="btn primary" href="#wl-contact" onClick={(e) => { e.preventDefault(); location.hash = ''; setTimeout(() => document.getElementById('wl-contact')?.scrollIntoView(), 50); }}>{label} <ArrowRight size={16} aria-hidden="true" /></a>;
function PostCard({ a }) {
  return <a className="wl-card learn-card blog-card" href={`#/learn/articles/${a[0]}`}><span className="wl-tag">{a[4]} · {readMins(a)} min read</span><h3>{a[1]}</h3><p>{a[2]}</p><span className="blog-read">Read <ArrowRight size={14} aria-hidden="true" /></span></a>;
}

export default function Learn({ page }) {
  const [kind, slug] = String(page || 'features').split('/');
  if (kind === 'guide') return (
    <section className="wl-section learn" aria-labelledby="ln-title">
      <h1 id="ln-title">Help guide for the counter</h1>
      <p className="wl-lead">The everyday jobs, from signing in to the end of a shift.</p>
      <nav className="learn-toc" aria-label="In this guide">{GUIDE.map(([t], i) => <a key={t} href={`#/learn/guide/${i}`} onClick={(e) => { e.preventDefault(); document.getElementById('g' + i)?.scrollIntoView({ behavior: 'smooth' }); }}>{t}</a>)}</nav>
      {GUIDE.map(([t, steps], i) => <article key={t} id={'g' + i} className="learn-block"><h2>{t}</h2><ul>{steps.map((x) => <li key={x}>{x}</li>)}</ul></article>)}
    </section>
  );
  if (kind === 'articles') {
    const a = ARTICLES.find((x) => x[0] === slug);
    if (a) {
      const more = ARTICLES.filter((x) => x[0] !== a[0]).slice(0, 3);
      return (
        <article className="wl-section learn blog-post" aria-labelledby="ln-title">
          <p className="blog-back"><a href="#/learn/articles">← Blog and guides</a></p>
          <p className="wl-kicker">{a[4]} · {readMins(a)} min read</p>
          <h1 id="ln-title">{a[1]}</h1>
          <p className="wl-lead">{a[2]}</p>
          {a[3].map(([h, p]) => <section key={h} className={'learn-block' + (h === 'In RxPOS' ? ' blog-in-rxpos' : '')}><h2>{h}</h2><p>{p}</p></section>)}
          <div className="blog-cta"><div><h2>See it with your own medicines</h2><p>We will call or WhatsApp you and show you RxPOS.</p></div>{demoLink('Book a free demo')}</div>
          <h2 className="blog-more-title">More from the blog</h2>
          <div className="blog-grid">{more.map((x) => <PostCard key={x[0]} a={x} />)}</div>
        </article>
      );
    }
    const [first, ...rest] = ARTICLES;
    return (
      <section className="wl-section learn blog" aria-labelledby="ln-title">
        <p className="wl-kicker">Blog and guides</p>
        <h1 id="ln-title">The RxPOS blog for pharmacy owners</h1>
        <p className="wl-lead">Practical guides on stock, money and inspections, written for pharmacies in Uganda.</p>
        <a className="blog-feature" href={`#/learn/articles/${first[0]}`}>
          <span className="wl-tag">{first[4]} · {readMins(first)} min read</span>
          <h2>{first[1]}</h2><p>{first[2]}</p><span className="blog-read">Read the guide <ArrowRight size={15} aria-hidden="true" /></span>
        </a>
        <div className="blog-grid">{rest.map((x) => <PostCard key={x[0]} a={x} />)}</div>
      </section>
    );
  }
  if (kind === 'videos') return (
    <section className="wl-section learn videos" aria-labelledby="ln-title">
      <p className="wl-kicker">How-to videos</p>
      <h1 id="ln-title">See RxPOS at work</h1>
      <p className="wl-lead">Short clips from the real app, each under a minute. The pharmacy in them is made up.</p>
      <div className="vid-grid">
        {VIDEOS.map(([file, title, about, len, youtube]) => (
          <article key={file} className="vid-card">
            {youtube
              ? <a className="vid-yt" href={`https://www.youtube.com/watch?v=${youtube}`} target="_blank" rel="noreferrer"><img src={`https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`} alt="" loading="lazy" /><PlayCircle size={56} aria-hidden="true" /></a>
              : <video controls preload="none" playsInline poster={`/videos/${file}.jpg`} src={`/videos/${file}.mp4`} aria-label={title} />}
            <div className="vid-body"><span className="wl-tag">{len}</span><h2>{title}</h2><p>{about}</p></div>
          </article>
        ))}
      </div>
      <div className="blog-cta"><div><h2>Want to see it with your own medicines?</h2><p>We will call or WhatsApp you and show you RxPOS.</p></div>{demoLink('Book a free demo')}</div>
    </section>
  );
  if (kind === 'downloads') {
    const links = downloadLinks();
    const device = deviceOf(typeof navigator === 'undefined' ? '' : navigator.userAgent);
    const card = (k, Icon, title, needs, steps) => (
      <article className={'dl-card' + (device === k ? ' mine' : '')}>
        {device === k && <span className="dl-mine">This device</span>}
        <span className="wl-ic"><Icon size={22} aria-hidden="true" /></span>
        <h2>{title}</h2><p className="dl-needs">{needs}</p>
        <a className="btn primary block" href={links[k].url} rel="noreferrer" data-platform={k}><Download size={17} />Download for {links[k].name}</a>
        <h3>How to install</h3>
        <ol>{steps.map((x) => <li key={x}>{x}</li>)}</ol>
      </article>
    );
    return (
      <section className="wl-section learn downloads" aria-labelledby="ln-title">
        <p className="wl-kicker">Downloads</p>
        <h1 id="ln-title">Download RxPOS</h1>
        <p className="wl-lead">The apps for the counter keep the whole pharmacy on the device and keep selling when the internet drops. Same account and data on every device.</p>
        {device === 'apple' && <p className="notice dl-apple"><Info size={16} aria-hidden="true" /> There is no RxPOS app for iPhone, iPad or Mac yet. Use RxPOS in the browser there, or the Windows or Android app on another device.</p>}
        <div className="dl-grid">
          {card('windows', Monitor, 'Windows', 'For counter PCs and laptops: Windows 10 or 11, 64-bit.', ['Open RxPOS-Setup.exe when the download finishes.', 'Follow the steps and choose where to install it. A desktop shortcut is added.', 'Sign in with your email and password. The first sign-in needs the internet to download your pharmacy.'])}
          {card('android', Smartphone, 'Android', 'For phones and tablets: Android 6.0 or newer.', ['Open RxPOS-Android.apk when the download finishes.', 'If Android asks, allow installing apps from your browser (the app is not from the Play Store).', 'Sign in, then use your quick PIN or fingerprint next time.'])}
        </div>
        <div className="dl-compare">
          <div><h3><Globe size={17} aria-hidden="true" /> In the browser</h3><ul><li><Check size={15} aria-hidden="true" />Nothing to install</li><li><Check size={15} aria-hidden="true" />Good for reports and a shared or office computer</li><li><Info size={15} aria-hidden="true" />Needs the internet the whole time and keeps nothing on the computer</li></ul></div>
          <div><h3><Download size={17} aria-hidden="true" /> In the app</h3><ul><li><Check size={15} aria-hidden="true" />Keeps selling when the internet drops, and syncs later</li><li><Check size={15} aria-hidden="true" />Works with barcode scanners and receipt printers</li><li><Check size={15} aria-hidden="true" />Quick PIN or fingerprint sign-in, and updates itself</li></ul></div>
        </div>
        <h2 className="dl-hw-title">Works with</h2>
        <div className="dl-hw">
          <div><ScanBarcode size={20} aria-hidden="true" /><b>Barcode scanners</b><span>USB scanners that type the code</span></div>
          <div><Printer size={20} aria-hidden="true" /><b>Receipt printers</b><span>58 or 80 mm receipts, and A4 invoices</span></div>
          <div><Camera size={20} aria-hidden="true" /><b>Phone camera</b><span>Scans barcodes with no scanner at all</span></div>
        </div>
        <p className="dl-foot">Every download is the newest release. <a href={RELEASES_PAGE} target="_blank" rel="noreferrer">All downloads and release notes</a></p>
      </section>
    );
  }
  if (kind === 'moving') return (
    <section className="wl-section learn" aria-labelledby="ln-title">
      <h1 id="ln-title">Moving to RxPOS</h1>
      <p className="wl-lead">From exercise books, Excel or another system: most pharmacies are selling on RxPOS the same day.</p>
      {MOVING.map(([h, p]) => <section key={h} className="learn-block"><h2>{h}</h2><p>{p}</p></section>)}
      <p>{demoLink('Talk to us about moving')}</p>
    </section>
  );
  return (
    <section className="wl-section learn" aria-labelledby="ln-title">
      <h1 id="ln-title">Everything RxPOS does</h1>
      <p className="wl-lead">Grouped by the job it helps with. All of it is in the apps today.</p>
      <div className="wl-grid">{FEATURE_GROUPS.map(([g, items]) => <article key={g} className="wl-card"><h3>{g}</h3><ul>{items.map((x) => <li key={x}>{x}</li>)}</ul></article>)}</div>
    </section>
  );
}
