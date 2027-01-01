import { useMiniCount } from '../components/MiniCount.tsx';
import { useLevelsDue } from '../reorder.ts';
import { pharmacyLogo } from '../logo.tsx';
import { useOlderHistory, olderNote } from '../history.ts';
import { AlertCentre, StaffBoard, WhoIsIn, MomoMatch } from '../components/ProDashCards.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useContextMenu } from '../listcontrols.tsx';
import { usePageMenu } from '../pagemenu.ts';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardList, Clock, Banknote, Wallet, CalendarClock, PackageX, Pill, Coins, Users, ShoppingCart, ReceiptText, Share2, Megaphone, TrendingUp, ShieldAlert, PauseCircle, SearchCheck, SlidersHorizontal, ArrowUp, ArrowDown, ArrowRight, X, GripVertical, EyeOff, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { draftsFor, seesAllDrafts, isOld, ageText } from '../drafts.ts';
import { localDate, useStore, today, dayOf, isLowStock, expiryCounts, stockValue, MAIN_BRANCH, put, audit, now } from '../store.tsx';
import { Stat, Empty, Modal } from '../ui.tsx';
import { DailyTrend, MonthLines } from '../charts.tsx';
import { ProductArt } from '../idleart.tsx';
import { useInsights, shareText } from '../engage.tsx';
import { StockControlsCard, SellFirstCard } from '../components/StockControls.tsx';
import { whatsappLink } from '../cloud.ts';
import { WeatherCard } from './Storage.tsx';
import BentoDashboard, { saleStatus } from '../components/BentoDashboard.tsx';
import { BusyHours, SetupChecklist, WhatsNewCard } from '../components/DashExtras.tsx';
import { deviceSettings, setDevice, onDevice } from '../device.ts';
import { periodRange, PERIODS, PERIOD_WORDS, VS_WORDS, periodFigures, topMedicines, stockHealth } from '../dashboard.ts';
import { shortText } from '../kits.ts';
import { outOfStock, tempsMissing, yesterdayOpen } from '../morning.ts';
import { dateLocale, showDateTime } from '../showdate.ts';
import { HomeScreen, ClockWidget, FigureWidget } from '../components/HomeScreen.tsx';
import { useBehaviour } from '../components/ControlCentre.tsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TOP_BY = [['amount', 'Amount'], ['qty', 'Quantity'], ['profit', 'Profit']];

// The dashboard's cards. The owner's choice (2026-11-15): a clean dashboard shows the figures, one sales chart, stock
// health, the top medicines and the latest sales; the rest are widgets that can be switched back on (Choose cards).
// span: of 12 columns on wide screens
/** The daily chart's days for the dashboard's period (1.16.0: one period picker for the whole dashboard) */
const chartDays = (period: any) => {
  if (period === '1m') return 30;
  if (period === '6m') return 182;
  if (period === '12m') return 365;
  if (period === 'ytd') { const n: any = new Date(), j: any = new Date(n.getFullYear(), 0, 1); return Math.max(7, Math.round((n - j) / 864e5) + 1); }
  return 30;
};
const WIDGETS = [
  // 29 Dec 2026 (the owner: "Maintain these dashboard cards"): four solid cards (sales, expenses, soon expiring, staff),
  // the medicines and stock value, monthly sales, sales against expenses, the daily trend and the ten best sellers
  { id: 'figures', name: 'Sales, expenses, soon expiring, staff accounts', span: 12, on: true },
  { id: 'totals', name: 'Medicines, stock value, gross profit, receipts', span: 12, on: true },
  { id: 'monthly', name: 'Total monthly sales', span: 6, on: true },
  { id: 'salesexp', name: 'Sales vs expenses (this year)', span: 6, on: true },
  { id: 'chart', name: 'Sales chart', span: 6, on: true },
  { id: 'top', name: 'Top 10 medicines', span: 6, on: true },
  // the bento row stays (the owner's request, 2026-11-15: "Maintain the bento UI")
  { id: 'bento', name: 'Last 7 days and the next step (dark card)', span: 12, on: false },
  { id: 'health', name: 'Stock health', span: 4, on: false },
  { id: 'recent', name: 'Latest sales', span: 8, on: false },
  // UI batch 3, B5: sales by weekday and hour
  { id: 'busy', name: 'Busy hours (sales by day and hour)', span: 12, on: false },
  { id: 'checks', name: 'Sales and stock to check (when there are some)', span: 12, on: true },
  // stock review (27 Nov 2026): shrinkage, deliveries against sales, reminders; and the batches to sell first
  { id: 'stockctl', name: 'Stock controls (shrinkage, deliveries, reminders)', span: 8, on: false },
  { id: 'sellfirst', name: 'Sell these first (expiring soonest)', span: 4, on: false },
  // 15 Dec 2026, from RxPos Pro: what needs a look, the staff sales board, who is in, Mobile Money to match (after the owner's clean layout)
  { id: 'alertcentre', name: 'Needs a look (alert centre)', span: 4, on: false },
  { id: 'staffboard', name: 'Sales by staff today (with the day\'s target)', span: 4, on: false },
  { id: 'whosin', name: 'Who is in today', span: 4, on: false },
  { id: 'momo', name: 'Mobile Money today (to match the statement)', span: 6, on: false },
  { id: 'alerts', name: 'Stock alert tiles', span: 12, on: false },
  { id: 'promote', name: 'Promote today', span: 6, on: false },
  { id: 'weather', name: 'Weather and storage', span: 6, on: false },
];
// 1.18.0 Home screen: every widget with its starting size there, and the small ones made for it (clock, figures)
const HOME_SIZES: Record<string, any> = { stockctl: 'l', sellfirst: 'm', figures: 'l', bento: 'l', chart: 'l', health: 'm', top: 'm', recent: 'm', busy: 'l', checks: 'l', alerts: 'l', promote: 'm', weather: 'm', totals: 'l', monthly: 'm', salesexp: 'm' };
const HOME_ON = ['clock', 'w-sales', 'w-low', 'w-expiry', 'chart', 'health', 'top', 'recent'];
// 30 Nov 2026 (the owner): the cards about sales and money show only with "Sales and money on the Dashboard"
const SALES_CARDS = new Set<any>(['staffboard', 'momo', 'figures', 'bento', 'chart', 'top', 'recent', 'busy', 'monthly', 'salesexp', 'w-sales']);
const HOME_WIDGETS = [
  { id: 'clock', name: 'Clock', size: 's' },
  { id: 'w-sales', name: "Today's sales", size: 's' },
  { id: 'w-low', name: 'Low stock', size: 's' },
  { id: 'w-expiry', name: 'Expiring', size: 's' },
  ...WIDGETS.map((w) => ({ id: w.id, name: w.name, size: HOME_SIZES[w.id] || 'm' })),
].map((w) => ({ ...w, home: HOME_ON.includes(w.id) }));
/** This device's dashboard: the period chip, the cards' order and which are hidden */
/** Who sees no sales figures starts with the stock cards instead, or the page would be almost empty */
const STOCK_START = ['health', 'alertcentre', 'sellfirst'];
export function dashLayout(d = deviceSettings(), money = true) {
  const saved = d.dash || {};
  const ids = WIDGETS.map((w) => w.id);
  const order = [...(saved.order || []).filter((id: any) => ids.includes(id)), ...ids.filter((id) => !(saved.order || []).includes(id))];
  const shown = new Set<any>(saved.shown || WIDGETS.filter((w) => w.on || (!money && STOCK_START.includes(w.id))).map((w) => w.id));
  // a card added in a later version (not in the saved order yet) shows when it is on by default (stock review, 27 Nov 2026)
  if (saved.shown && saved.order) for (const w of WIDGETS) if (w.on && !saved.order.includes(w.id)) shown.add(w.id);
  // sizes: each card's width in the 12-column grid, changed by dragging its edge or from its menu (2026-11-20)
  return { period: PERIODS.some(([k]) => k === saved.period) ? saved.period : 'today', order, shown, sizes: saved.sizes || {} };
}
/** Sales vs expenses runs from January to now; in the first months of a year it goes back six months */
const yearMonths = () => Math.max(6, Number(today().slice(5, 7)));
const saveDash = (patch: any) => setDevice({ dash: { ...(deviceSettings().dash || {}), ...patch } });

/**
 * Roles review (30 Nov 2026): the Dashboard needs "See the Dashboard". Without it, Home is a greeting and shortcuts to the
 * pages the person may open. Its sales and money (sales, receipts, profit, expenses, stock value) need "Sales and money
 * on the Dashboard" as well: a dispenser who can read the day's takings can match the drawer to them and keep what was
 * sold off the till, so dispensers see stock, expiry and reminders only.
 */
export default function Dashboard() {
  const { can } = useStore();
  return can('dashboard') ? <FullDashboard /> : <PlainHome />;
}

function PlainHome() {
  const { user, can } = useStore();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const links: any[] = [['/pos', 'Sell', ShoppingCart, ['pos.sell']], ['/sales', 'My receipts today', ReceiptText, ['pos.sell', 'sales.view']], ['/inventory', 'Stock', Pill, ['inventory.view']],
    ['/customers', 'Customers', Users, ['customers']], ['/prescriptions', 'Prescriptions', ClipboardList, ['prescriptions']], ['/shifts', 'My shift', Clock, ['shifts']]]
    .filter(([, , , perms]: any) => perms.some((x: any) => can(x)));
  return (
    <div className="page dash-page plain-home">
      <section className="page-head welcome" aria-label="Welcome">
        <div className="welcome-text">
          <h1>{greet}, {user.name.split(' ')[0]}</h1>
          <div className="sub">{new Date().toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</div>
        </div>
        {can('pos.sell') && <div className="dash-tools"><Link data-act="go" className="btn primary" to="/pos"><ShoppingCart size={18} />New sale</Link></div>}
      </section>
      <div className="card">
        <div className="card-head"><h3>Shortcuts</h3></div>
        <div className="row gap wrap">
          {links.map(([to, label, Icon]) => <Link data-act="plain" key={to} className="btn ghost" to={to}><Icon size={16} />{label}</Link>)}
        </div>
      </div>
    </div>
  );
}

/** The first day of the month `n` months ago */
const monthsBack = (n: number) => { const d = new Date(); return localDate(new Date(d.getFullYear(), d.getMonth() - n, 1)); };

function FullDashboard() {
  const { db, products, kits, fmt, fmtShort, user, branchId, branch, features, batchesOf, day, can, syncCfg } = useStore();
  // recommendation 6 (1.10.0): kits that can be made 3 times or fewer, with the medicine that holds them back
  const lowKits = kits.filter((k: any) => k.active !== false && k.canMake != null && k.canMake <= 3);
  const mini = useMiniCount(), levelsDue = useLevelsDue();
  const [topBy, setTopBy] = useState('amount');
  const [layout, setLayout] = useState(() => dashLayout(deviceSettings(), can('dashboard.sales')));
  useEffect(() => onDevice((d: any) => setLayout(dashLayout(d, can('dashboard.sales')))), [can]);
  const [editing, setEditing] = useState(false);
  const navigate = useNavigate();
  const behaviour = useBehaviour();
  const ins = useInsights();
  const promote = [ins.shortExpiry[0], ins.highMargin[0], ins.slow[0], ins.highMargin[1], ins.shortExpiry[1]].filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.p.id === x.p.id) === i).slice(0, 4);
  const warn = db.settings.expiryWarnDays || 90;
  const money = can('dashboard.sales');
  const period = money ? layout.period : 'today';
  // one period for the whole page (29 Dec 2026, approved): days up to a month, months for anything longer
  const chart = ['6m', '12m', 'ytd'].includes(period) ? 'monthly' : 'daily';

  // 2026-12 audit, fault 4: a period (or the monthly chart or table) that starts before this device's history used to
  // count only what the device holds. The older part now comes from the cloud, and the page says so while it is missing.
  const need = useMemo(() => {
    if (!money) return '';
    const from = [period === 'today' ? '' : periodRange(period).prevFrom, layout.shown.has('monthly') ? `${today().slice(0, 4)}-01-01` : '', layout.shown.has('salesexp') ? monthsBack(yearMonths() - 1) : '',
      layout.shown.has('chart') && chart === 'monthly' ? monthsBack(period === '12m' || period === 'ytd' ? 11 : 5) : ''].filter(Boolean).sort()[0];
    return from || '';
  }, [money, period, chart, layout, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const older = useOlderHistory(db, syncCfg, need || db?._window?.W || '', ['sales', 'expenses', 'purchases']);
  const long = older.db;
  const m = useMemo(() => {
    const valid = long.sales.filter((s: any) => s.status !== 'refunded' && (s.branchId || MAIN_BRANCH) === branchId);
    // One pass to bucket sales and expenses by day and month
    const byDay: Record<string, any> = {}, byMonth: Record<string, any> = {};
    for (const s of valid) {
      const d = dayOf(s.date), mo = d.slice(0, 7);
      (byDay[d] ??= { n: 0, total: 0, exp: 0, gp: 0 }); if (!s.returnOf) byDay[d].n++; byDay[d].total += s.total;
      // gross profit as in Reports → Profit: sales less tax, less each line's cost
      const gp = s.total - (s.tax || 0) - s.items.reduce((a: any, i: any) => a + (i.cost || 0) * i.qty, 0);
      byDay[d].gp += gp;
      (byMonth[mo] ??= { n: 0, total: 0, exp: 0, gp: 0, purch: 0 }); if (!s.returnOf) byMonth[mo].n++; byMonth[mo].total += s.total; byMonth[mo].gp += gp;
    }
    for (const e of long.expenses) {
      const d = dayOf(e.date), mo = d.slice(0, 7);
      (byDay[d] ??= { n: 0, total: 0, exp: 0, gp: 0 }); byDay[d].exp += e.amount;
      (byMonth[mo] ??= { n: 0, total: 0, exp: 0, gp: 0, purch: 0 }); byMonth[mo].exp += e.amount;
    }
    for (const p of long.purchases) {
      if ((p.branchId || MAIN_BRANCH) !== branchId) continue;
      const mo = dayOf(p.date).slice(0, 7);
      (byMonth[mo] ??= { n: 0, total: 0, exp: 0, gp: 0, purch: 0 }); byMonth[mo].purch += p.total || 0;
    }
    return { byDay, byMonth, valid };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- day: today's figures start again at midnight
  }, [long.sales, long.expenses, long.purchases, branchId, day]);
  const fig = useMemo(() => periodFigures(m.byDay, period), [m.byDay, period, day]); // eslint-disable-line react-hooks/exhaustive-deps
  // the top medicines of the period (today's are few: this month's then)
  const topRange = { from: fig.range.from, to: fig.range.to, words: PERIOD_WORDS[period] };
  const top = useMemo(() => topMedicines(m.valid, topRange.from, topRange.to, topBy, 10), [m.valid, topRange.from, topRange.to, topBy]);
  const topMax = Math.max(1, ...top.map((x) => x[topBy]));
  const perMonth = (f: any) => Object.fromEntries(Object.entries(m.byMonth).map(([k, v]) => [k, v[f]]));

  // only medicines in stock: every batch with stock left is checked, not just the next one to sell
  const exp = useMemo(() => expiryCounts(products, batchesOf, warn), [products, batchesOf, warn, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const health = useMemo(() => stockHealth(products, batchesOf, warn), [products, batchesOf, warn, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const lowStock = products.filter(isLowStock);
  const drafts = draftsFor(db, { user, branchId, all: seesAllDrafts(user) });
  const oldDrafts = drafts.filter((d: any) => isOld(d));
  const oldest = drafts.reduce((o: any, d: any) => (!o || Date.parse(d.startedAt) < Date.parse(o.startedAt) ? d : o), null);
  // at each batch's own cost, expired stock not included (shown apart)
  const sv = useMemo(() => stockValue(products, batchesOf), [products, batchesOf, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const year = new Date().getFullYear();
  const monthRows = MONTHS.map((name, i) => ({ name, k: `${year}-${String(i + 1).padStart(2, '0')}` })).filter((r) => r.k <= today().slice(0, 7)).reverse();
  const monthMax = Math.max(1, ...monthRows.map(({ k }) => m.byMonth[k]?.total || 0));
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const isToday = period === 'today';
  const c = fig.cur, pv = fig.prev;
  // the period before, in a figure's tooltip (1.52 took the percentage rings off: "500%" said little)
  const before = (n: any, f: any) => (n > 0 ? `${f(n)} ${vsWords}` : undefined);
  const vsWords = VS_WORDS[period].replace(/^vs /, '');
  const rangeState = { from: fig.range.from, to: fig.range.to };
  const salesTo = can('reports') || can('reports.lines') ? { to: '/reports', state: { tab: 'lines', ...rangeState } } : { to: '/sales', state: rangeState };

  const moneySeries = () => [
    { name: 'Sales', cls: 'in', values: perMonth('total') },
    ...(can('reports') ? [{ name: 'Purchases', cls: 'purch', values: perMonth('purch') }] : []),
    ...((can('finance') || can('reports')) ? [{ name: 'Expenses', cls: 'exp', values: perMonth('exp') }] : []),
    ...(can('reports') ? [{ name: 'Gross profit', cls: 'profit', values: perMonth('gp') }] : []),
  ];
  const cards: Record<string, any> = {
    figures: () => (
      <div className="stats kpis">
        {/* sales open Reports → Sales lines for the period (every medicine sold); staff without it get the sales list */}
        <Stat {...salesTo} label={isToday ? "Today's sales" : 'Sales'} value={fmtShort(c.total)} full={fmt(c.total)} tone="teal" icon={Banknote} hint={before(pv.total, fmt)} more="More info" card="sales" />
        {(can('finance') || can('reports')) && <Stat to="/expenses" label={isToday ? "Today's expenses" : 'Expenses'} value={fmtShort(c.exp)} full={fmt(c.exp)} tone="orange" icon={Wallet} hint={db.branches.length > 1 ? 'Whole pharmacy: expenses have no branch' : undefined} more="More info" card="expenses" />}
        <Stat to="/expiry" label="Soon expiring" value={exp.soon} tone="red" icon={CalendarClock} hint={`Batches that expire within ${warn} days; ${exp.expired} already expired`} more="More info" card="expiring" />
        {can('users.manage') && <Stat to="/users" label="Staff accounts" value={db.users.length.toLocaleString()} tone="amber" icon={Users} hint="People who can sign in to this pharmacy" more="More info" card="staff" />}
      </div>
    ),
    salesexp: () => (
      <div className="card">
        <MonthLines title="Sales vs expenses" fmt={fmt} months={yearMonths()} series={moneySeries()} />
      </div>
    ),
    chart: () => {
      return (
        <div className="card chart-card">
          {chart === 'daily'
            ? <DailyTrend byDay={m.byDay} fmt={fmt} days={chartDays(period)} onDay={(k: any) => navigate('/sales', { state: { from: k, to: k } })} />
            : <MonthLines fmt={fmt} months={period === '12m' || period === 'ytd' ? 12 : 6} series={moneySeries()} />}
        </div>
      );
    },
    health: () => <HealthCard health={health} fmt={fmt} value={money ? sv.value : null} exp={exp} low={lowStock.length} drafts={drafts} oldDrafts={oldDrafts} warn={warn} />,
    top: () => (
      <div className="card">
        <div className="card-head">
          <h3>Top 10 medicines · {topRange.words}</h3>
          <div className="seg" role="radiogroup" aria-label="Rank by">
            {TOP_BY.filter(([k]) => k !== 'profit' || can('reports')).map(([k, label]) => <button key={k} role="radio" aria-checked={topBy === k} className={topBy === k ? 'on' : ''} onClick={() => setTopBy(k)}>{label}</button>)}
          </div>
        </div>
        <table className="top-list">
          <tbody>
            {top.map((x, i) => (
              <tr key={x.name} className={can('reports') ? 'link' : ''} title={can('reports') ? 'Open the sales lines of this medicine' : undefined}
                onClick={can('reports') ? () => navigate('/reports', { state: { tab: 'lines', medicine: x.name, from: topRange.from, to: topRange.to } }) : undefined}>
                <td className="rank">{i + 1}</td>
                <td className="name"><strong>{x.name}</strong><small>{x.qty.toLocaleString()} sold{can('reports') && x.amount > 0 ? ` · profit ${fmt(x.profit)} (${Math.round((x.profit / x.amount) * 100)}%)` : ''}</small></td>
                <td className="w-28"><div className={'meter ' + topBy}><i style={{ width: `${Math.max(0, (x[topBy] / topMax) * 100)}%` }} /></div></td>
                <td className="num"><strong>{topBy === 'qty' ? x.qty.toLocaleString() : fmt(x[topBy])}</strong></td>
              </tr>
            ))}
            {!top.length && <Empty colSpan={4}>No sales {topRange.words} yet</Empty>}
          </tbody>
        </table>
        {can('reports') && <Link className="card-foot-link" to="/reports" state={{ tab: 'products', from: topRange.from, to: topRange.to }}>View all <ArrowRight size={14} /></Link>}
      </div>
    ),
    recent: () => <RecentSales sales={db.sales} branchId={branchId} fmt={fmt} />,
    checks: () => (can('audit') && (db.anomalies || []).some((a: any) => !a.reviewed) ? <SaleChecks /> : null),
    stockctl: () => (can('reports') || can('stock.adjust') ? <StockControlsCard db={db} branchId={branchId} fmt={fmt} exp={exp} lowCount={lowStock.length} /> : null),
    sellfirst: () => <SellFirstCard exp={exp} warn={warn} fmt={fmt} money={money} />,
    busy: () => { const wk = new Date(); wk.setDate(wk.getDate() - 6); const w7 = dayOf(wk.toISOString()); const from = fig.range.from < w7 ? fig.range.from : w7;
      return <BusyHours sales={db.sales} branchId={branchId} from={from} words={from === fig.range.from && !isToday ? (PERIOD_WORDS[period].startsWith('last') ? 'in the ' : '') + PERIOD_WORDS[period] : 'in the last 7 days'} />; },
    bento: () => <BentoDashboard byDay={m.byDay} db={db} branchId={branchId} fmt={fmt} fmtShort={fmtShort} can={can} counts={{ expiry: exp.soon + exp.expired, low: lowStock.length }} />,
    alerts: () => (
      <div className="stats alerts" aria-label="Stock alerts">
        <Stat to="/inventory" state={{ filter: 'low' }} label="Low stock" value={lowStock.length} sub="in stock, at or below reorder level" tone="amber alert" icon={PackageX} />
        <Stat to="/expiry" label="Soon expiring" value={exp.soon} sub={`within ${warn} days · ${exp.expired} already expired`} tone="amber alert" icon={CalendarClock} />
        {drafts.length > 0 && <Stat to={oldDrafts.some((d: any) => d.kind === 'delivery') || (!drafts.some((d: any) => d.kind === 'sale')) ? '/purchases' : '/sales'} state={{ tab: 'drafts' }} label="Open drafts" value={drafts.length}
          sub={oldDrafts.length ? `${oldDrafts.length} waiting too long · oldest ${ageText(oldest)}` : `held sales and unfinished deliveries · oldest ${ageText(oldest)}`} tone={oldDrafts.length ? 'red alert' : 'amber alert'} icon={PauseCircle} />}
        <Stat to="/expiry" label="Expired" value={exp.expired} sub={exp.expired ? 'in stock: return or write off' : 'nothing expired in stock'} tone={'alert ' + (exp.expired ? 'red' : 'ok')} icon={ShieldAlert} />
      </div>
    ),
    promote: () => (features.promos !== false && promote.length > 0 ? (
      <div className="card">
        <h3><Megaphone size={17} />Promote today</h3>
        <div className="promo-list">
          {promote.map((x) => (
            <div key={x.p.id} className={'promo-row promo-' + x.kind}>
              <span className="promo-art" aria-hidden="true"><ProductArt p={x.p} size={40} /></span>
              <div className="grow promo-body">
                <strong title={x.p.name}>{x.p.name}</strong>
                <small className="muted"><span className="promo-tag">{x.staff}</span>{x.note}</small>
              </div>
              <span className="num promo-price">{fmt(x.p.price)}</span>
              <a className="icon-btn promo-share" title="Share on WhatsApp" aria-label={`Share ${x.p.name} on WhatsApp`} target="_blank" rel="noreferrer" href={whatsappLink('', shareText(x.p, db.settings, fmt))}><Share2 size={16} /></a>
            </div>
          ))}
        </div>
      </div>
    ) : null),
    weather: () => (features.weather !== false ? <WeatherCard compact /> : null),
    totals: () => (
      <div className="stats">
        <Stat to="/medicines" label="Products" value={products.length.toLocaleString()} icon={Pill} />
        {money && <Stat to="/inventory" label="Inventory value" value={fmtShort(sv.value)} full={fmt(sv.value)} sub={`at cost · expired ${fmt(sv.expired)} not included`} icon={Coins} />}
        {money && <>
          {can('reports') && <Stat to="/reports" state={{ tab: 'profit', ...rangeState }} label={isToday ? 'Gross profit today' : 'Gross profit'} value={fmtShort(c.gp)} full={fmt(c.gp)} tone="violet" icon={TrendingUp} hint={c.total > 0 ? `${Math.round((c.gp / c.total) * 100)}% of sales` : undefined} />}
          <Stat to="/sales" state={rangeState} label="Transactions" value={c.n.toLocaleString()} tone="blue" icon={ReceiptText} hint={before(pv.n, (n: any) => n.toLocaleString())} />
        </>}
      </div>
    ),
    monthly: () => (
      <div className="card">
        <h3>Total monthly sales · {year}</h3>
        <div className="month-scroll" tabIndex={0} role="region" aria-label="Sales of each month"><table className="month-table">
          <thead><tr><th>Month</th><th className="num">No. of sales</th><th className="num">Total sales</th><th aria-label="Compared" /></tr></thead>
          <tbody>
            {monthRows.map(({ name, k }) => <tr key={k}><td>{name}</td><td className="num">{(m.byMonth[k]?.n || 0).toLocaleString()}</td><td className="num">{fmt(m.byMonth[k]?.total)}</td><td className="w-28"><div className="meter"><i style={{ width: `${((m.byMonth[k]?.total || 0) / monthMax) * 100}%` }} /></div></td></tr>)}
          </tbody>
        </table></div>
      </div>
    ),
  };
  const miniLeft = mini.on && !mini.done ? mini.total - mini.counted : 0;
  const td = m.byDay[today()] || { n: 0, total: 0 };
  const unpaid = can('stock.receive') || can('finance') ? db.purchases.filter((p: any) => (p.branchId || MAIN_BRANCH) === branchId && Math.max(0, (p.total || 0) - (p.paid ?? p.total)) > 0.5).length : 0;
  Object.assign(cards, {
    alertcentre: () => <AlertCentre items={[
      ['Expired batches still in stock', exp.expired, '/expiry', 'danger'],
      can('stock.receive') && ['Out of stock (medicines you keep)', outOfStock(products).length, '/reorder', 'danger'],
      ['Fridge and room temperature not logged today', tempsMissing(db.tempLogs, branchId, today(), dayOf) ? 1 : 0, '/storage', 'warn'],
      ['Yesterday is not closed', yesterdayOpen(db.dayCloses, db.sales, branchId, dayOf(new Date(Date.now() - 864e5).toISOString()), dayOf) ? 1 : 0, '/shifts', 'warn'],
      ['Expiring soon', exp.soon, '/expiry', 'warn'],
      can('stock.receive') && ['At or below the reorder level', lowStock.length, '/reorder', 'warn'],
      ['Sales started over an hour ago, not finished', oldDrafts.length, '/pos', 'warn'],
      ['To check in today\'s mini stock count', miniLeft, '/stock-count', 'info'],
      ['Reorder levels to review', levelsDue.length, '/reorder', 'info'],
      ['Supplier invoices not fully paid', unpaid, '/purchases', 'info'],
      ['Kits that can be made 3 times or fewer', lowKits.length, '/kits', 'info'],
    ]} />,
    staffboard: () => <StaffBoard />,
    whosin: () => <WhoIsIn />,
    momo: () => <MomoMatch />,
    clock: () => <ClockWidget />,
    'w-sales': () => <FigureWidget to="/sales" state={{ from: today(), to: today() }} label="Today's sales" value={fmtShort(td.total)} sub={`${td.n} sale${td.n === 1 ? '' : 's'}`} tone="teal" Icon={Banknote} />,
    'w-low': () => <FigureWidget to="/inventory" state={{ filter: 'low' }} label="Low stock" value={lowStock.length} sub="at or below reorder level" tone={lowStock.length ? 'amber' : 'ok'} Icon={PackageX} />,
    'w-expiry': () => <FigureWidget to="/expiry" label="Expiring" value={exp.soon + exp.expired} sub={`${exp.expired} already expired`} tone={exp.expired ? 'red' : exp.soon ? 'amber' : 'ok'} Icon={CalendarClock} />,
  });
  const dock = [['/pos', 'Sell', ShoppingCart, 'pos.sell'], ['/inventory', 'Inventory', Pill, 'inventory.view'], ['/sales', 'Sales', ReceiptText, 'sales.view'], ['/customers', 'Customers', Users, 'customers'], ['/reports', 'Reports', TrendingUp, 'reports']]
    .filter(([, , , perm]) => can(perm)).map(([to, label, Icon]) => ({ to, label, Icon }));
  if (!money) for (const id of SALES_CARDS) cards[id] = () => null;
  // without sales and money, the stock alert tiles stand in for the figures unless this device chose its cards
  const shown = money || deviceSettings().dash?.shown ? layout.shown : new Set<any>([...layout.shown, 'alerts']);
  const myLayout = money ? layout : { ...layout, shown, order: layout.order.filter((id) => !SALES_CARDS.has(id)) };
  const homeCatalogue = money ? HOME_WIDGETS : HOME_WIDGETS.filter((w) => !SALES_CARDS.has(w.id));
  const spans = Object.fromEntries(WIDGETS.map((w) => [w.id, w.span]));
  usePageMenu([
    !behaviour.home && { label: 'Choose cards…', Icon: SlidersHorizontal, run: () => setEditing(true) },
    !behaviour.home && Object.keys(layout.sizes || {}).length > 0 && { label: 'Cards back to their usual sizes', Icon: RotateCcw, run: () => saveDash({ sizes: undefined }) },
    { label: 'New sale', Icon: ShoppingCart, run: () => navigate('/pos') },
  ]);

  return (
    <div className="page dash-page">
      <section className="page-head welcome" aria-label="Welcome">
        {pharmacyLogo(db) && <img className="pro-logo" src={pharmacyLogo(db)} alt="" />}
        <div className="welcome-text">
          {/* 1.16.0 (the owner's clean-up): the pharmacy's name is in the menu; today's date is in the line under the greeting */}
          <h1>{greet}, {user.name.split(' ')[0]}</h1>
          <div className="sub"><Link className="date-pill" to="/calendar" title="Open the calendar">{new Date().toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</Link>{db.branches.length > 1 && <> · {branch?.name || 'This branch'}</>}{!isToday && <> · {PERIOD_WORDS[period]}</>}{money && <> <span className="muted" title="Sales are completed receipts at this branch (refunds left out), including tax. Gross profit is sales less tax and the cost recorded on each line.">· sales incl. tax, refunds left out</span></>}</div>
        </div>
        <div className="dash-tools">
          <Link data-act="go" className="btn primary" to="/pos"><ShoppingCart size={18} />New sale</Link>
        </div>
      </section>

      <div className="dash-bar">
        {money ? <div className="seg period-chips" role="radiogroup" aria-label="Period">
          {PERIODS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={period === k} className={period === k ? 'on' : ''} onClick={() => saveDash({ period: k })}>{l}</button>)}
        </div> : <span />}
        {!behaviour.home && <button data-act="plain" type="button" className="btn sm ghost" onClick={() => setEditing(true)}><SlidersHorizontal size={15} />Choose cards</button>}
      </div>

      {(older.state === 'loading' || older.state === 'offline') && <p className={'notice small' + (older.state === 'offline' ? ' warn-notice' : '')} role="status" data-testid="dash-older">{olderNote(older)}. Figures for longer periods are not complete yet.</p>}
      <WhatsNewCard db={db} />
      <SetupChecklist db={db} products={products} can={can} />

      {lowKits.length > 0 && (
        <div className="notice warn-notice kit-low-alert" role="status">
          <PackageX size={16} aria-hidden="true" /> <strong>Kits running low:</strong>{' '}
          {lowKits.slice(0, 4).map((k: any, i: any) => <span key={k.id}>{i ? '; ' : ''}{k.name}: {k.canMake === 0 ? 'none can be made' : `only ${k.canMake} can be made`}{shortText(k) ? `, ${shortText(k)}` : ''}</span>)}
          {lowKits.length > 4 && <span> and {lowKits.length - 4} more</span>} <Link to="/kits">Open kits</Link>
        </div>
      )}

      {/* the card itself is under Choose cards; what needs action always shows */}
      {!myLayout.shown.has('stockctl') && !deviceSettings().dash?.shown && (can('reports') || can('stock.adjust')) && <StockControlsCard db={db} branchId={branchId} fmt={fmt} exp={exp} lowCount={lowStock.length} noticesOnly />}
      {behaviour.home ? <HomeScreen catalogue={homeCatalogue} cards={cards} dock={dock} /> : <DashGrid layout={myLayout} spans={spans} cards={cards} onEdit={() => setEditing(true)} />}
      {editing && <EditWidgets layout={myLayout} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** Stock health: a gauge (0-100), what drives it, the biggest problem said plainly, and the stock figures */
function HealthCard({ health, fmt, value, exp, low, drafts, oldDrafts, warn }: any) {
  const r = 52, len = Math.PI * r, k = health.score / 100;
  const tone = health.score >= 80 ? 'ok' : health.score >= 60 ? 'warn' : 'danger';
  const rows = [
    ...(value == null ? [] : [['Stock value', fmt(value), '/inventory', null, 'at cost, expired not included']]),
    ['Low stock', low, '/inventory', { filter: 'low' }, 'at or below the reorder level'],
    ['Soon expiring', exp.soon, '/expiry', null, `within ${warn} days`],
    ['Expired', exp.expired, '/expiry', { tab: 'expired' }, 'in stock: return or write off'],
    ...(drafts.length ? [['Open drafts', drafts.length, drafts.some((d: any) => d.kind === 'sale') ? '/sales' : '/purchases', { tab: 'drafts' }, oldDrafts.length ? `${oldDrafts.length} waiting too long` : 'held sales and deliveries']] : []),
  ];
  return (
    <div className={'card health-card ' + tone} aria-label="Stock health">
      <div className="card-head"><h3>Stock health</h3></div>
      <div className="health-top">
        <svg className="gauge" viewBox="0 0 128 72" role="img" aria-label={`Stock health ${health.score} out of 100`}>
          <path className="gauge-track" d={`M12,64 A${r},${r} 0 0 1 116,64`} />
          <path className="gauge-fill" d={`M12,64 A${r},${r} 0 0 1 116,64`} style={{ strokeDasharray: len, '--off': len * (1 - k), '--len': len }} />
          <text x="64" y="58" textAnchor="middle" className="gauge-num">{health.score}%</text>
        </svg>
        <div className="health-insight">
          <strong>{health.insight.title}</strong>
          <small>{health.insight.text}</small>
        </div>
      </div>
      {health.drivers.length > 0 && (
        <div className="driven-by"><small className="muted">Driven by</small>{health.drivers.map((d: any) => <Link key={d.key} to={d.to} state={d.state} className={'chip-pill ' + d.tone}>{d.label}</Link>)}</div>
      )}
      <ul className="health-rows">
        {rows.map(([label, v, to, state, hint]) => (
          <li key={label}><Link to={to} state={state || undefined}><span className="grow">{label}<small className="muted">{hint}</small></span><b className="num">{v}</b></Link></li>
        ))}
      </ul>
    </div>
  );
}

/** The latest five sales of this branch with a Paid / Owing / Refunded pill */
function RecentSales({ sales, branchId, fmt }: any) {
  const recent = useMemo(() => {
    const out = [];
    for (const s of sales) {
      if ((s.branchId || MAIN_BRANCH) !== branchId) continue;
      if (out.length < 5) { out.push(s); out.sort((a, b) => (a.date < b.date ? 1 : -1)); } else if (s.date > out[4].date) { out[4] = s; out.sort((a, b) => (a.date < b.date ? 1 : -1)); }
    }
    return out;
  }, [sales, branchId]);
  const ago = (d: any) => { const mins = Math.round((Date.now() - Date.parse(d)) / 60000); return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }); };
  return (
    <div className="card recent-card">
      <div className="card-head"><h3>Latest sales</h3><Link to="/sales" className="card-head-link">View all <ArrowRight size={14} /></Link></div>
      <table className="recent-table">
        <thead><tr><th>Client</th><th>Receipt</th><th>Time</th><th>Status</th><th className="num">Total</th></tr></thead>
        <tbody>
          {recent.map((s) => { const [st, cls] = saleStatus(s); const who = s.customerName || 'Walk-in'; return (
            <tr key={s.id}>
              <td><span className="avatar-sm" aria-hidden="true">{who.split(/\s+/).map((w: any) => w[0]).slice(0, 2).join('').toUpperCase()}</span>{who}</td>
              <td className="muted">{s.number}</td>
              <td className="muted">{ago(s.date)}</td>
              <td>{cls !== 'paid' && <span className={'status-pill ' + cls}>{st}</span>}</td>
              <td className="num"><b>{fmt(s.total)}</b></td>
            </tr>
          ); })}
          {!recent.length && <Empty colSpan={5} action={{ label: 'New sale', to: '/pos' }}>No sales yet. Your latest sales show here as you sell.</Empty>}
        </tbody>
      </table>
    </div>
  );
}

const SIZES: any[] = [[4, 'Small (a third)'], [6, 'Half'], [8, 'Large (two thirds)'], [12, 'Full width']];
/**
 * The dashboard's cards (the owner's request, 2026-11-20): each card is moved by dragging its grip onto another card,
 * resized by dragging its right edge (it snaps to the 12-column grid), and has a menu (right-click or a long press)
 * to size, move or hide it. Everything is kept on this device; "Back to the standard dashboard" undoes it.
 */
function DashGrid({ layout, spans, cards, onEdit }: any) {
  const gridRef = useRef<any>(null);
  const [drag, setDrag] = useState<any>(null); // the card being moved
  const [over, setOver] = useState<any>(null); // the card it would go before
  const [live, setLive] = useState<any>(null); // { id, span } while a card is being resized
  const menu = useContextMenu();
  const ids = layout.order.filter((id: any) => layout.shown.has(id));
  const spanOf = (id: any) => (live?.id === id ? live.span : layout.sizes[id] || spans[id]);
  const moveBefore = (id: any, target: any) => {
    if (!id || id === target) return;
    const o = layout.order.filter((x: any) => x !== id);
    o.splice(target ? o.indexOf(target) : o.length, 0, id);
    saveDash({ order: o });
  };
  const step = (id: any, d: any) => { const i = ids.indexOf(id), j = i + d; if (j < 0 || j >= ids.length) return; moveBefore(id, d < 0 ? ids[j] : ids[j + 1]); };
  const setSize = (id: any, span: any) => saveDash({ sizes: { ...layout.sizes, [id]: span } });
  const hide = (id: any) => { const sh = new Set<any>(layout.shown); sh.delete(id); saveDash({ shown: [...sh] }); };
  // resizing: the right edge follows the pointer; the width snaps to whole columns (at least a quarter of the row)
  const startResize = (e: any, id: any) => {
    e.preventDefault(); e.stopPropagation();
    const cell = e.currentTarget.parentElement, grid = gridRef.current.getBoundingClientRect(), left = cell.getBoundingClientRect().left;
    const col = grid.width / 12;
    let span = spanOf(id);
    const mv = (ev: any) => { span = Math.max(3, Math.min(12, Math.round((ev.clientX - left) / col))); setLive({ id, span }); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); setLive(null); setSize(id, span); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  const cardMenu = (e: any, id: any, name: any) => menu.open(e, [
    ...SIZES.map(([sp, label]) => ({ label: `${spanOf(id) === sp ? '✓ ' : ''}${label}`, Icon: sp === 12 ? Maximize2 : Minimize2, run: () => setSize(id, sp) })),
    '-',
    { label: 'Move earlier', Icon: ArrowUp, disabled: ids[0] === id, run: () => step(id, -1) },
    { label: 'Move later', Icon: ArrowDown, disabled: ids.at(-1) === id, run: () => step(id, 1) },
    { label: `Hide ${name}`, Icon: EyeOff, run: () => hide(id) },
    '-',
    { label: 'Choose cards…', Icon: SlidersHorizontal, run: onEdit },
  ]);
  let n = 0;
  return (
    <div className={'dash-grid' + (drag ? ' dragging' : '')} ref={gridRef} onDragOver={(e) => drag && e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag && !over) moveBefore(drag, null); setDrag(null); setOver(null); }}>
      {ids.map((id: any) => {
        const el = cards[id]();
        if (!el) return null;
        const name = WIDGETS.find((w) => w.id === id)?.name || 'card';
        return (
          <div key={id} className={'dash-cell span-' + spanOf(id) + (drag === id ? ' is-dragged' : '') + (over === id && drag !== id ? ' drop-before' : '') + (live?.id === id ? ' resizing' : '')} data-widget={id} style={{ '--i': n++ }}
            onDragOver={(e) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); setOver(id); }}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); moveBefore(drag, id); setDrag(null); setOver(null); }}
            onContextMenu={(e: any) => { if (e.target.closest('input, textarea, select')) return; cardMenu(e, id, name); }}>
            <button type="button" className="dash-grip" draggable title={`Drag to move ${name}`} aria-label={`Move ${name}: drag, or use its menu`}
              onDragStart={(e: any) => { setDrag(id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); e.dataTransfer.setDragImage(e.currentTarget.parentElement, 20, 20); }}
              onDragEnd={() => { setDrag(null); setOver(null); }} onClick={(e) => cardMenu(e, id, name)}><GripVertical size={14} /></button>
            {el}
            <span className="dash-resize" role="separator" aria-orientation="vertical" aria-label={`Resize ${name}`} title="Drag to make it wider or narrower" onPointerDown={(e) => startResize(e, id)} />
            {live?.id === id && <span className="dash-size-tip">{live.span} of 12</span>}
          </div>
        );
      })}
      {menu.node}
    </div>
  );
}

/** Choose cards: show or hide each card and move it up or down; kept on this device */
function EditWidgets({ layout, onClose }: any) {
  const move = (i: any, d: any) => { const o = [...layout.order]; [o[i], o[i + d]] = [o[i + d], o[i]]; saveDash({ order: o }); };
  const toggle = (id: any) => { const s = new Set<any>(layout.shown); s.has(id) ? s.delete(id) : s.add(id); saveDash({ shown: [...s] }); };
  return (
    <Modal title="Choose cards" onClose={onClose} size="sm">
      <p className="muted small">Choose the cards on your dashboard and their order. Only this device changes.</p>
      <ul className="widget-list">
        {layout.order.map((id: any, i: any) => { const w = WIDGETS.find((x) => x.id === id)!; return (
          <li key={id}>
            <label className="field check"><input type="checkbox" checked={layout.shown.has(id)} onChange={() => toggle(id)} /><span>{w.name}</span></label>
            <button type="button" className="icon-btn sm" aria-label={`Move ${w.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
            <button type="button" className="icon-btn sm" aria-label={`Move ${w.name} down`} disabled={i === layout.order.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
          </li>
        ); })}
      </ul>
      <div className="form-actions">
        <button data-act="plain" type="button" className="btn ghost" onClick={() => saveDash({ order: undefined, shown: undefined, sizes: undefined })}><X size={15} />Back to the standard dashboard</button>
        <button data-act="go" type="button" className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

// Step 3: what the cloud found when it re-checked a sale (worker/anomalies.ts). Only roles with the audit log receive
// these records; the sale itself was kept as it was sold. "Checked" keeps the finding, marked, in the audit trail.
const CHECK_KINDS: Record<string, any> = { desk: 'Cashier desk', branch: 'Another branch', proforma: 'Proforma doesn’t match', stock: 'Stock doesn’t match the sale', stale: 'Older change not applied', totals: 'Totals don’t add up', discount: 'Discount without permission', price: 'Sold below price', paid: 'Paid more than the total', invalid: 'Invalid amounts', credit: 'Over credit limit', late: 'Recorded after the day was closed', 'discount-limit': 'Discount above the role\'s limit', 'closed-refund': 'Refund from a closed day', insurance: 'Insurance split doesn’t add up', 'stock-loss': 'Big stock loss by hand', 'stock-loss-day': 'Day\'s stock losses over the limit', 'delivery-no-stock': 'Delivery without its stock' };
function SaleChecks() {
  const { db, fmt, user, update, branchId } = useStore();
  const open = (db.anomalies || []).filter((a: any) => !a.reviewed).sort((a: any, b: any) => String(b.saleDate).localeCompare(String(a.saleDate)));
  if (!open.length) return null;
  const here = open.filter((a: any) => (a.branchId || MAIN_BRANCH) === branchId);
  const list = (here.length ? here : open).slice(0, 8);
  const checked = (a: any) => update((d: any) => {
    put(d, 'anomalies', { ...a, reviewed: true, reviewedBy: user.name, reviewedAt: now() });
    audit(d, user, 'Sale check reviewed', `${a.saleNumber}: ${CHECK_KINDS[a.kind] || a.kind}`, a.branchId || branchId);
  });
  return (
    <div className="card sale-checks" aria-label="Sales to check">
      <h3><SearchCheck size={17} />Sales and stock to check <span className="badge warn">{open.length}</span></h3>
      <small className="muted">The cloud re-checks every sale and every big stock loss. These were kept as they were made; look at each one and mark it checked.</small>
      <table className="compact"><tbody>
        {list.map((a: any) => (
          <tr key={a.id}>
            <td><strong>{a.saleNumber || '—'}</strong><br /><small className="muted">{showDateTime(a.saleDate)} · {a.cashier || a.pushedBy}</small></td>
            <td><span className="badge warn">{CHECK_KINDS[a.kind] || a.kind}</span><br /><small>{a.detail}</small></td>
            <td className="num">{a.amount ? fmt(a.amount) : ''}</td>
            <td className="actions"><button data-act="plain" className="btn sm ghost" onClick={() => checked(a)}>Checked</button></td>
          </tr>
        ))}
      </tbody></table>
      {open.length > list.length && <small className="muted">{open.length - list.length} more after these.</small>}
    </div>
  );
}
