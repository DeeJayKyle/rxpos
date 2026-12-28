import { slowNet } from './slownet.ts';
import { ErrorBoundary, QuietParts } from './components/ErrorBoundary.tsx';
import { markStart, pageOpening, pageShown } from './speedlog.ts';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { HashRouter, Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { MessageCircle, Banknote,
  LayoutDashboard, ShoppingCart, PackageOpen, ReceiptText, FileText, ClipboardPlus, Users, Truck, Pill, FlaskConical,
  Boxes, PackagePlus, History, CalendarClock, PencilRuler, ScrollText, Wallet, Tags, Landmark, ArrowLeftRight, HandCoins,
  ArrowDownLeft, ArrowUpRight, ClipboardCheck, RefreshCw, Undo2, ShieldPlus, BookOpen, BarChart3, Settings as SettingsIcon, Search, Sun, Moon, Menu, LogOut, ChevronDown,
  BellRing, Plus, ShoppingBag, Tag, FileUp, Building2, Send, ShieldCheck, Clock, BookMarked, MessagesSquare, UserCog, KeyRound, CalendarDays, Thermometer, Palette, MonitorSmartphone, LifeBuoy, ScanText, GraduationCap, Megaphone, CalendarRange, LockKeyhole, NotebookPen, PanelLeftClose, PanelLeftOpen, WifiOff, X,
  Pin, Keyboard, UserPlus, Archive, BadgeCheck, BriefcaseMedical, ArrowLeft, Printer, ExternalLink, SlidersHorizontal, Gift,
} from 'lucide-react';
import { endOtherSessions, setPersonGuard, borrowedToken, cloudLogin } from './cloud.ts';
import { endRenewal } from './session.ts';
import { useTabOrder } from './tablekit.tsx';
import { LayoutSync } from './layoutsync.tsx';
import { useStore, useSyncState, makePassword, put, audit, isLowStock, expiryCounts, localDate } from './store.tsx';
import { planState, planLine } from './plan.ts';
import { WindowButtons } from './components/WindowButtons.tsx';
import { askText, ask, toast } from './feedback.tsx';
import { hasPin, setPin, clearPin, verifyOffline } from './offline.ts';
import Auth from './pages/Auth.tsx';
import { showsWelcome, siteHomeIsWebsite } from './welcomeroute.ts';
import { BrandLogo, pharmacyLogo, setFileBase } from './logo.tsx';
import { unreadCount } from './chatlib.ts';
import { Spotlight, HourlyReminder, NotificationBell, AlertWatcher, MessageWatcher, WeatherLogger } from './engage.tsx';
import { PopupHost } from './notify.tsx';
import { CallManager } from './calls.tsx';
import { deskOn } from './deskon.ts';
import { AutoReorder } from './reorder.ts';
import { EfrisQueue } from './efrisqueue.tsx';
import { isWeb, isNative } from './platform.ts';
import { openInNewWindow, shortLabel, canFullScreen, isMainWindow } from './screenfit.ts';
import { keepsData } from './webpolicy.ts';
import { liveUp, onLive } from './live.ts';
import RefreshHost from './refresh.tsx';
import { startUpdates, onUpdate, applyUpdate, justUpdated, LABEL, VERSION } from './update.ts';
import { applyTheme, saveTheme, savedTheme, allowedThemes, THEME_GROUPS, currentThemeId, setBrandColor, savedMode, saveMode, systemDark, paletteFor, startupTheme, savedAccent, saveAccent, twinFor, themeById } from './themes.ts';
import { applyStyle, savedStyle, saveStyle } from './surface.ts';
import { startShift, openShiftOf, shiftQuestions } from './shiftstart.ts';
import { pageMenuFor, keepsNativeMenu, longPressToContextMenu } from './pagemenu.ts';
import { useContextMenu } from './listcontrols.tsx';
import { seenMap, unreadCount as newCount, markCounts, settleCounts, NAV_SEEN } from './seen.ts';
import { setCrashCloud } from './crash.ts';
import { homeFor, chosenTabs, everydayOf, shortMenu } from './landing.ts';
import { MENU_PAGES } from './menupages.ts';
import { setBadge } from './badges.ts';
import { ACTIONS, keyOf, keyMatcher, showKey, typing } from './keymap.ts';
import { deviceSettings, setDevice, onDevice } from './device.ts';
import { Modal, PageSkeleton } from './ui.tsx';
import { MegaMenu, TopNav } from './components/NavMenus.tsx';
import { ControlCentre, useBehaviour } from './components/ControlCentre.tsx';
import { saveBehaviour } from './behaviour.ts';
import { useIdleSignOut, idleSignOutMinutes } from './idlesignout.ts';
import { BackButton, markNav, usePageMotion, useEdgeSwipeBack, useAndroidBack, useKeyboardFit, useDockMagnify } from './mobilenav.tsx';
import AiOmnibar from './components/AiOmnibar.tsx';
import { warmSearchKeys } from './search.ts';
import { dateLocale } from './showdate.ts';
import { ProLookHost, DayNotes } from './prolookhost.tsx';
import IdleCountdown from './components/IdleCountdown.tsx';
const WeeklyPopup = lazy(() => import('./pages/Weekly.tsx').then((m) => ({ default: m.WeeklyPopup }))); // 2026-12 audit: not in the first download
const OwnerConsole = lazy(() => import('./pages/OwnerConsole.tsx'));
const Welcome = lazy(() => import('./pages/Welcome.tsx')); // 1.42 item 28: the website's pages load only when shown
const DeskWatcher = lazy(() => import('./components/DeskWatcher.tsx')); // only where the cashier desk is on
const TwoStepModal = lazy(() => import('./twostep.tsx').then((m) => ({ default: m.TwoStepModal })));
const ExitScreen = lazy(() => import('./components/ExitScreen.tsx'));
const AppLibrary = lazy(() => import('./components/AppLibrary.tsx').then((m) => ({ default: m.AppLibrary })));

// Pages load on demand so the app opens fast, even on low-end PCs and phones; once it is open and idle every page's
// code is loaded in the background (one at a time), so opening a page for the first time is as quick as the second
const loaders = new Set<any>();
const page = (loader: any, name = 'default') => { loaders.add(loader); return lazy(() => loader().then((m: any) => ({ default: m[name] }))); };
const whenIdle = (fn: any) => (window.requestIdleCallback as unknown ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 200));
let preloaded = false;
function preloadPages() {
  if (preloaded || slowNet()) return; // slow connection (1.46, src/slownet.ts): each page loads when opened
  preloaded = true;
  const list = [...loaders];
  const next = () => { const l = list.shift(); if (l) l().catch(() => {}).finally(() => whenIdle(next)); };
  setTimeout(() => whenIdle(next), 1500); // after the first screen is drawn and the first sync has started
}
const inv = () => import('./pages/Inventory.tsx');
const fin = () => import('./pages/Finance.tsx');
const ppl = () => import('./pages/People.tsx');
const P = {
  Dashboard: page(() => import('./pages/Dashboard.tsx')),
  POS: page(() => import('./pages/POS.tsx')),
  Sales: page(() => import('./pages/Sales.tsx')),
  Proformas: page(() => import('./pages/Proformas.tsx')),
  Prescriptions: page(() => import('./pages/Prescriptions.tsx')),
  Customers: page(ppl, 'Customers'), Suppliers: page(ppl, 'Suppliers'),
  Insurers: page(() => import('./pages/Insurers.tsx')),
  Loyalty: page(() => import('./pages/Loyalty.tsx')),
  Shelves: page(() => import('./pages/Shelves.tsx')),
  Kits: page(() => import('./pages/Kits.tsx')),
  Payroll: page(() => import('./pages/Payroll.tsx')),
  MedicineList: page(inv, 'MedicineList'), Formulations: page(inv, 'Formulations'), StockLevels: page(inv, 'StockLevels'),
  QuickEdit: page(inv, 'QuickEdit'), StockCard: page(inv, 'StockCard'), Expiry: page(inv, 'Expiry'),
  AddStock: page(() => import('./pages/Purchases.tsx'), 'AddStock'), Purchases: page(() => import('./pages/Purchases.tsx')),
  Expenses: page(fin, 'Expenses'), ExpenseCategories: page(fin, 'ExpenseCategories'), Banks: page(fin, 'Banks'), BankTx: page(fin, 'BankTx'),
  Loans: page(fin, 'Loans'), Debtors: page(fin, 'Debtors'), Creditors: page(fin, 'Creditors'), CashBook: page(fin, 'CashBook'),
  Reports: page(() => import('./pages/Reports.tsx')),
  Settings: page(() => import('./pages/Settings.tsx')),
  Branches: page(() => import('./pages/Branches.tsx')), Transfers: page(() => import('./pages/Branches.tsx'), 'Transfers'),
  Audit: page(() => import('./pages/Audit.tsx')),
  Reminders: page(() => import('./pages/Reminders.tsx')),
  Labels: page(() => import('./pages/Labels.tsx')),
  Import: page(() => import('./pages/Import.tsx')),
  Reorder: page(() => import('./pages/Reorder.tsx')),
  Shifts: page(() => import('./pages/Shifts.tsx')),
  Chat: page(() => import('./pages/Chat.tsx')),
  DrugInfo: page(() => import('./pages/DrugInfo.tsx')),
  Users: page(() => import('./pages/Users.tsx')),
  Calendar: page(() => import('./pages/Calendar.tsx')),
  Notes: page(() => import('./pages/Notes.tsx')),
  Scan: page(() => import('./pages/Scan.tsx')),
  Quiz: page(() => import('./pages/Quiz.tsx')),
  Messages: page(() => import('./pages/Messages.tsx')),
  CashierDesk: page(() => import('./pages/CashierDesk.tsx')),
  Weekly: page(() => import('./pages/Weekly.tsx')),
  Storage: page(() => import('./pages/Storage.tsx')),
  StockCount: page(() => import('./pages/StockCount.tsx')),
  Returns: page(() => import('./pages/Returns.tsx')),
  Controlled: page(() => import('./pages/Controlled.tsx')),
  Device: page(() => import('./pages/Device.tsx')),
  Appearance: page(() => import('./pages/Appearance.tsx')),
  Help: page(() => import('./pages/Help.tsx')),
};

// [path, label, Icon, shortcut, badge, element, permission, feature]
const TAB_ICONS: Record<string, any> = { '/': LayoutDashboard, '/inventory': Boxes, '/customers': Users, '/prescriptions': ClipboardPlus, '/sales': ReceiptText, '/shifts': Clock, '/expiry': CalendarClock, '/add-stock': PackagePlus, '/chat': MessageCircle, '/reports': BarChart3, '/expenses': Wallet };
// 1.22.0 (the owner's clean-up, 26 Nov 2026): six headings (Sell, Stock, People, Money, Reports, Settings). Pages that
// overlap share one menu entry and show as tabs at the top of the page (HUBS); every page keeps its own address, keys
// and Ctrl+K entry, so nothing was taken away, only moved.
const NAV = [
  { items: [['/', 'Dashboard', LayoutDashboard, null, null, <P.Dashboard />]] as any[] },
  { group: 'Sell', items: [
    ['/pos', 'POS – Retail', ShoppingCart, 'F2', null, <P.POS mode="retail" />, 'pos.sell'],
    ['/pos/wholesale', 'POS – Wholesale', PackageOpen, 'F3', null, <P.POS mode="wholesale" key="w" />, 'pos.wholesale', 'wholesale'],
    ['/cashier', 'Cashier Desk', Banknote, null, 'desk', <P.CashierDesk />, ['pos.sell', 'pos.wholesale', 'pos.pay'], 'cashierDesk'],
    ['/shifts', 'Shifts & Cash-up', Clock, null, null, <P.Shifts />, 'shifts', 'shifts'],
    ['/proformas', 'Proformas', FileText, null, null, <P.Proformas />, 'proformas', 'proformas'],
    ['/prescriptions', 'Prescriptions & Refills', ClipboardPlus, null, null, <P.Prescriptions />, 'prescriptions', 'prescriptions'],
    ['/scan', 'Scan Prescription', ScanText, null, null, <P.Scan />, ['prescriptions', 'pos.sell'], 'ai'], // 1.22.0: moved off the till
    ['/drug-info', 'Drug Information', BookMarked, null, null, <P.DrugInfo />, null, 'drugInfo'],
    ['/quiz', 'Drug Quiz', GraduationCap, null, null, <P.Quiz />, null, 'drugInfo'],
  ] as any[] },
  { group: 'Stock', items: [
    ['/inventory', 'Inventory', Boxes, 'F7', 'low', <P.StockLevels />, 'inventory.view'],
    ['/medicines', 'Medicine List', Pill, null, null, <P.MedicineList />, 'inventory.view'],
    ['/quick-edit', 'Quick Edit', PencilRuler, null, null, <P.QuickEdit />, ['medicines.manage', 'prices.edit', 'costs.edit']],
    ['/stock-card', 'Stock Card', ScrollText, null, null, <P.StockCard />, 'inventory.view'],
    ['/formulations', 'Formulations', FlaskConical, null, null, <P.Formulations />, 'medicines.manage'],
    ['/add-stock', 'Add Stock', PackagePlus, 'F4', null, <P.AddStock />, 'stock.receive'],
    ['/purchases', 'Purchase History', History, null, null, <P.Purchases />, 'stock.receive'],
    ['/returns', 'Returns to Supplier', Undo2, null, null, <P.Returns />, ['stock.receive', 'stock.adjust']],
    ['/stock-count', 'Stock Count', ClipboardCheck, null, null, <P.StockCount />, ['stock.count', 'stock.adjust']],
    ['/expiry', 'Expiring / Expired', CalendarClock, null, 'expiry', <P.Expiry />, 'inventory.view'],
    ['/reorder', 'Reorder & Dead Stock', ShoppingBag, null, null, <P.Reorder />, 'stock.receive', 'reorder'],
    ['/controlled', 'Controlled Drugs & Recalls', ShieldPlus, null, null, <P.Controlled />, 'inventory.view'],
    ['/kits', 'Kits', BriefcaseMedical, null, 'kits', <P.Kits />, 'inventory.view'],
    ['/shelves', 'Shelves', Archive, null, null, <P.Shelves />, 'inventory.view'],
    ['/labels', 'Barcode Labels', Tag, null, null, <P.Labels />, 'medicines.manage', 'labels'],
    ['/import', 'Import Medicines', FileUp, null, null, <P.Import />, 'medicines.manage', 'import'],
    ['/storage', 'Weather & Storage', Thermometer, null, null, <P.Storage />, 'inventory.view', 'weather'],
    ['/branches', 'All Branches', Building2, null, null, <P.Branches />, 'branches.view', 'branches'],
    ['/transfers', 'Stock Transfers', Send, null, 'transfers', <P.Transfers />, 'transfers', 'branches'],
  ] as any[] },
  { group: 'People', items: [
    ['/customers', 'Customers', Users, null, null, <P.Customers />, 'customers'],
    ['/suppliers', 'Suppliers', Truck, null, null, <P.Suppliers />, 'suppliers'],
    ['/insurers', 'Insurers', ShieldCheck, null, null, <P.Insurers />, ['customers', 'finance']],
    ['/loyalty', 'Loyalty & Vouchers', Gift, null, null, <P.Loyalty />, ['vouchers', 'settings.manage']],
    ['/chat', 'Chat', MessagesSquare, null, 'chat', <P.Chat />, 'chat', 'chat'],
    ['/messages', 'Messages & SMS', Megaphone, null, null, <P.Messages />, 'reminders', 'reminders'],
    ['/reminders', 'Reminders', BellRing, null, null, <P.Reminders />, 'reminders', 'reminders'],
    ['/notes', 'Notes & SOPs', NotebookPen, null, null, <P.Notes />, null, 'notes'],
    ['/calendar', 'Calendar', CalendarDays, null, null, <P.Calendar />, null, 'calendar'],
  ] as any[] },
  { group: 'Money', items: [
    ['/expenses', 'Expenses', Wallet, null, null, <P.Expenses />, 'finance', 'finance'],
    ['/expense-categories', 'Expense Categories', Tags, null, null, <P.ExpenseCategories />, 'finance', 'finance'],
    ['/banks', 'Banks', Landmark, null, null, <P.Banks />, 'finance', 'finance'],
    ['/bank-tx', 'Deposits & Withdrawals', ArrowLeftRight, null, null, <P.BankTx />, 'finance', 'finance'],
    ['/loans', 'Loans', HandCoins, null, null, <P.Loans />, 'finance', 'finance'],
    ['/debtors', 'Debtors', ArrowDownLeft, null, null, <P.Debtors />, 'finance', 'finance'],
    ['/creditors', 'Creditors', ArrowUpRight, null, null, <P.Creditors />, 'finance', 'finance'],
    ['/cash-book', 'Cash Book', BookOpen, null, null, <P.CashBook />, 'finance', 'finance'],
    ['/payroll', 'Payroll & HR', BadgeCheck, null, null, <P.Payroll />, 'payroll', 'finance'],
  ] as any[] },
  { group: 'Reports', items: [
    ['/reports', 'Reports', BarChart3, null, null, <P.Reports />, ['reports', 'reports.lines'], 'reports'],
    ['/sales', 'Sales History', ReceiptText, 'F6', null, <P.Sales />, ['sales.view', 'pos.sell', 'pos.wholesale']], // without sales.view: own receipts from today
    ['/weekly', 'Weekly Summary', CalendarRange, null, null, <P.Weekly />, 'reports', 'reports'],
    ['/audit', 'Audit Log', ShieldCheck, null, null, <P.Audit />, 'audit'],
  ] as any[] },
  { group: 'Settings', items: [
    ['/settings', 'Settings', SettingsIcon, null, null, <P.Settings />, 'settings.manage'],
    ['/users', 'Users & Roles', UserCog, null, null, <P.Users />, 'users.manage'],
    ['/device', 'This Device & Updates', MonitorSmartphone, null, 'update', <P.Device />],
    ['/appearance', 'Appearance', Palette, null, null, <P.Appearance />],
    ['/help', 'Get help', LifeBuoy, null, null, <P.Help />],
  ] as any[] },
];

MENU_PAGES.push(...NAV.map((g: any) => ({ group: g.group || 'Home', items: g.items.map(([to, label, , , , , perm, feat]: any) => [to, label, perm, feat]) })));

import { HUBS, VIEW_OF } from './hubs.ts';
export { HUBS };
const hubOf = (to: any) => HUBS.find(([, , list]) => list.includes(to));
/** The pages only the account menu lists for someone who can't change the pharmacy's settings (Ctrl+K still finds them) */
const ACCOUNT_ONLY = ['/device', '/appearance'];

/** 1.46 speed report: a page has drawn (it sits in the same Suspense as the page, so it waits for the page's code) */
function PageShown({ to }: { to: string }) { useEffect(() => pageShown(to), [to]); return null; }

/** The menu: each hub folded into one entry (its first page this person may use), in the place of its first page.
 *  An entry is the item with a ninth field, the hub's pages. */
export function menuOf(groups: any, can: any) {
  return groups.map((g: any) => {
    const items = [];
    for (const it of g.items) {
      if (ACCOUNT_ONLY.includes(it[0]) && !can('settings.manage')) continue;
      // recommendation 7 (1.44 walk-through): the till has its own Retail / Wholesale switch (and F3), so Wholesale is
      // not a second menu entry for someone who also has the till
      if (it[0] === '/pos/wholesale' && g.items.some(([t]: any) => t === '/pos')) continue;
      const hub = hubOf(it[0]);
      if (!hub) { items.push(it); continue; }
      const mine = hub[2].filter((to: any) => g.items.some(([t]: any) => t === to));
      if (it[0] !== mine[0]) continue;
      if (mine.length === 1) { items.push(it); continue; }
      const badge = mine.map((to: any) => g.items.find(([t]: any) => t === to)[4]).find(Boolean) || null;
      items.push([it[0], hub[0], hub[1], it[3], badge, it[5], it[6], it[7], mine]);
    }
    return { ...g, items };
  }).filter((g: any) => g.items.length);
}

/** The tabs at the top of a page that shares its menu entry with others (HUBS) */
/** 2026-12 audit: a page this person's role can't open used to turn into the dashboard without a word */
function NotForYou({ path }: any) {
  const page = NAV.flatMap((g) => g.items).find(([to]: any) => to === path);
  if (!page) return <Navigate to="/" />;
  return (
    <div className="page"><div className="card stack" role="status" data-testid="no-access">
      <h1>{page[1]}</h1>
      <p>Your role can’t open this page, or it is switched off for this pharmacy. If you need it, ask your administrator (Users &amp; Roles).</p>
      <div className="row gap"><NavLink className="btn primary" to="/">Go to the dashboard</NavLink></div>
    </div></div>
  );
}

function HubTabs({ groups, here }: any) {
  const hub = hubOf(here);
  const all = groups.flatMap((g: any) => g.items);
  const tabs = hub ? hub[2].map((to: any) => all.find(([t]: any) => t === to)).filter(Boolean).filter(([to]: any) => !VIEW_OF[to] || !all.some(([t]: any) => t === VIEW_OF[to])) : [];
  const under = tabs.some(([to]: any) => to === here) ? here : VIEW_OF[here] || here;
  const order = useTabOrder('hub:' + (hub?.[0] || ''), tabs.map(([to]: any) => to), under);
  // phones: the strip scrolls sideways; the open page's tab is brought into view (2026-12 audit)
  const strip = useRef<any>(null);
  useEffect(() => {
    const box = strip.current, on = box?.querySelector('.hub-tab.active');
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    const l = on.offsetLeft - box.offsetLeft;
    if (l < box.scrollLeft || l + on.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.max(0, l - 24);
  }, [here]);
  if (!hub || tabs.length < 2) return null;
  const byTo = Object.fromEntries(tabs.map((t: any) => [t[0], t]));
  return (
    <nav className="hub-tabs" ref={strip} aria-label={`${hub[0]} pages`}>
      {order.keys.map((to) => { const [, label, Icon] = byTo[to]; const p = order.props(to, label); return <NavLink key={to} to={to} end {...p} className={({ isActive }) => ['hub-tab', isActive || to === under ? 'active' : '', p.className].filter(Boolean).join(' ')}><Icon size={15} aria-hidden="true" />{label}</NavLink>; })}
      {order.menu}
    </nav>
  );
}

/** The device's colour theme (any theme the owner allows for this pharmacy) and whether it follows the system */
function useTheme(brandColor: any) {
  const [theme, setTheme] = useState(startupTheme);
  // the Brand colour theme in the pharmacy's colour (Settings → Receipts & stock), repainted when it changes
  useEffect(() => { setBrandColor(brandColor); if (themeById(theme).id.startsWith('brand')) applyTheme(theme); }, [brandColor]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState(savedMode);
  const [accent, setAccent] = useState(savedAccent);
  useEffect(() => { applyTheme(theme, accent); saveTheme(theme); saveAccent(accent); }, [theme, accent]);
  useEffect(() => saveMode(mode), [mode]);
  // This device → Quick switches → High contrast (16 Dec 2026): on, it remembers the theme to go back to
  useEffect(() => {
    const on = (e: any) => { if (e.detail === 'system') return setMode('system'); setMode(''); setTheme(e.detail); };
    addEventListener('rxpos-set-theme', on); return () => removeEventListener('rxpos-set-theme', on);
  }, []);
  // Appearance → Look → Accent
  useEffect(() => { const on = (e: any) => setAccent(e.detail || ''); window.addEventListener('rxpos:accent', on); return () => window.removeEventListener('rxpos:accent', on); }, []);
  return [theme, setTheme, mode, setMode, accent, setAccent];
}

/** The device's surface style (glass, clay, skeuomorphism, neumorphism, or flat) */
function useSurface() {
  const [style, setStyle] = useState(() => savedStyle());
  useEffect(() => { applyStyle(style); saveStyle(style); }, [style]);
  return [style, setStyle];
}

/** The theme menu (1.22.0, the owner's clean-up): Light / Dark / System and the four themes. The colour level, gradient
 *  and surface style moved to Appearance → Look (src/components/LookExtras.tsx). */
// 1.42: with every look allowed, the owner's default look is what a device starts on until someone picks one there
let ownerDefaultDue = !savedTheme();
function ThemePicker({ theme, setTheme, mode, setMode }: any) {
  const { db } = useStore();
  const branding = db.license?.[0]?.branding;
  const list = allowedThemes(branding);
  const [open, setOpen] = useState(false);
  const ref = useRef<any>();
  const current = themeById(theme);
  // Keep within what the owner allows for this pharmacy
  useEffect(() => {
    const d = currentThemeId(branding?.defaultTheme || '');
    if (ownerDefaultDue && d && list.some((t) => t.id === d)) { ownerDefaultDue = false; if (theme !== d) setTheme(d); }
  }, [branding]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (list.length && !list.some((t) => t.id === theme)) { const d = currentThemeId(branding?.defaultTheme || ''); setTheme(d && list.some((t) => t.id === d) ? d : list[0].id); } }, [branding]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow system: light or dark with the operating system, live when it changes
  useEffect(() => {
    if (mode !== 'system') return;
    const follow = () => setTheme((cur: any) => { const b = systemDark() ? 'dark' : 'light', tw = twinFor(cur, b); return tw && list.some((t) => t.id === tw) ? tw : paletteFor(b, list, branding?.defaultTheme); });
    follow();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', follow);
    return () => mq.removeEventListener?.('change', follow);
  }, [mode, branding]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickBase = (base: any) => {
    setMode('');
    if (current?.base === base) return;
    const tw = twinFor(theme, base); // Dark keeps this theme's colours (its dark twin), Light goes back
    setTheme(tw && list.some((t) => t.id === tw) ? tw : paletteFor(base, list, branding?.defaultTheme));
  };
  // the list shows each theme once; its dark twin is reached with Dark
  const shownList = list.filter((t) => !t.twinOf);
  const isOn = (t: any) => t.id === theme || t.id + '-dark' === theme;
  const pick = (t: any) => current?.base === 'dark' && twinFor(t.id, 'dark') ? twinFor(t.id, 'dark') : t.id;
  const MODES: any[] = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', MonitorSmartphone]];
  const activeMode = mode === 'system' ? 'system' : current?.base;
  // a theme is previewed while the pointer is on it; closing the menu puts the chosen one back
  useEffect(() => { if (!open) applyTheme(theme); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const off = (e: any) => !ref.current?.contains(e.target) && setOpen(false);
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <div className="bell" ref={ref}>
      <button className="icon-btn" title="Theme" aria-label="Theme" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Palette size={19} /></button>
      {open && (
        <div className="bell-menu theme-menu" onMouseLeave={() => applyTheme(theme)}>
          <div className="bell-head">Appearance</div>
          <div className="mode-toggle" role="radiogroup" aria-label="Appearance">
            {MODES.map(([id, label, Icon]) => (
              <button key={id} role="radio" aria-checked={activeMode === id} className={'mode-opt' + (activeMode === id ? ' on' : '')}
                onClick={() => (id === 'system' ? setMode('system') : pickBase(id))}><Icon size={14} />{label}</button>
            ))}
          </div>
          {THEME_GROUPS.map((g): any[] => [g, shownList.filter((t) => t.group === g)]).filter(([, ts]) => ts.length).map(([g, ts]) => (
          <div key={g} className="theme-group" role="group" aria-label={g}>
            <div className="bell-sub">{g}</div>
            {ts.map((t: any) => (
              <button key={t.id} className={'theme-item' + (isOn(t) ? ' on' : '')} onClick={() => { setMode(''); setTheme(pick(t)); setOpen(false); }}
                onMouseEnter={() => applyTheme(pick(t))} onFocus={() => applyTheme(pick(t))}>
                <span className="swatch" style={{ background: t.trio ? `linear-gradient(135deg, ${t.trio[0]} 0 40%, ${t.trio[1]} 40% 72%, ${t.trio[2]} 72%)` : `linear-gradient(135deg, ${t.c.sidebar} 0 30%, ${t.c.surface} 30% 55%, ${t.c.primary} 55% 78%, ${t.c.primary2} 78%)`, borderColor: t.c.borderStrong }} />{/* 1.47: the theme's three colours */}
                <span className="grow">{t.name}<small className="muted"> · {t.inspired}</small></span>
                {t.base === 'dark' ? <Moon size={13} /> : <Sun size={13} />}
              </button>
            ))}
          </div>
          ))}
          <NavLink className="style-item" to="/appearance" onClick={() => setOpen(false)}><SlidersHorizontal size={14} /><span className="grow">Look and size<small className="muted"> · This device</small></span></NavLink>
        </div>
      )}
    </div>
  );
}

/** F4 (UI batch 3): a slim banner under the top bar while offline ("Offline · 3 changes waiting to send"), which turns
 *  green ("All sent") for 3 s once the internet is back and everything has gone */
/** The RxPOS plan's renewal, for those who manage the pharmacy (src/plan.ts): from 30 days before the paid-until date.
 *  It only reminds; nothing is locked. "Later" hides it until tomorrow on this device. */
function PlanNotice() {
  const { db, can } = useStore();
  const plan = db.license?.[0]?.plan;
  const day = localDate();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('rxpos.planNotice') === day; } catch { return false; } });
  if (!plan || hidden || !can('settings.manage')) return null;
  const { state } = planState(plan, day);
  if (!['due', 'grace', 'overdue'].includes(state)) return null;
  const later = () => { try { localStorage.setItem('rxpos.planNotice', day); } catch {} setHidden(true); };
  return (
    <div className={'plan-notice ' + state} role="status">
      <CalendarClock size={18} aria-hidden="true" />
      <span className="grow">{planLine(plan, day)}</span>
      <NavLink className="btn sm" to="/settings" state={{ tab: 'online' }}>Renew</NavLink>
      <NavLink className="btn sm ghost" to="/help">Contact support</NavLink>
      <button type="button" className="btn sm ghost" onClick={later}>Later</button>
    </div>
  );
}

function OfflineBanner() {
  const online = useOnline();
  const { pending = 0, syncStatus } = useSyncState() || {};
  const [back, setBack] = useState(false);
  const was = useRef(online);
  useEffect(() => {
    if (online && !was.current) setBack(true);
    was.current = online;
  }, [online]);
  useEffect(() => {
    if (!back || pending) return undefined;
    const t = setTimeout(() => setBack(false), 3000);
    return () => clearTimeout(t);
  }, [back, pending]);
  const off = !online || syncStatus?.state === 'offline';
  if (!off && !back) return null;
  return (
    <div className={'offline-banner' + (off ? '' : pending ? ' sending' : ' sent')} role="status" aria-live="polite">
      {off ? <>Offline · {pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to send` : 'your work is kept on this device'}</> : pending ? <>Back online · sending {pending} change{pending === 1 ? '' : 's'}…</> : <>All sent</>}
    </div>
  );
}

/** The connection and version at the foot of the menu; shown by the Pharmacy themes only (styles/glossy.css) */
function SideStatus() {
  const online = useOnline();
  const { pending = 0, syncStatus } = useSyncState() || {};
  const off = !online || syncStatus?.state === 'offline';
  // the owner's request (2026-11-20): no "Online" card; it shows only when the device is offline (the clock in the top
  // bar keeps saying how the sync stands)
  if (!off) return null;
  return (
    <div className={'side-status' + (off ? ' off' : '')} role="status" title={off ? 'Offline: your work is kept on this device' : 'Online'}>
      <span className="dot" aria-hidden="true" />
      <span>{off ? 'Offline' : 'Online'}<small>{pending ? `${pending} change${pending === 1 ? '' : 's'} to send · ` : ''}RxPOS {VERSION}</small></span>
    </div>
  );
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/** Live clock (with seconds). The dot shows the connection: green = up to date, amber = offline, red = needs attention. */
/**
 * Live clock plus where this device's work stands (1.6): Offline (with how many changes are waiting), Syncing, a count
 * of changes waiting, Synced, or Needs attention (a change the cloud refused, a failed save on the device, an expired
 * sign-in). The tooltip says why; clicking tries again (or opens This device when something needs attention).
 */
/** Whether the live line to the cloud is up (1.34: the web version says "Live" while it is) */
function useLiveLine() {
  const [up, setUp] = useState(liveUp);
  useEffect(() => {
    const off = onLive((m: any) => { if (m.type === 'open' || m.type === 'closed') setUp(liveUp()); });
    const t = setInterval(() => setUp(liveUp()), 10000); // a silent line is replaced: check now and then
    return () => { off(); clearInterval(t); };
  }, []);
  return up;
}

function ClockPill() {
  const { syncNow, setUser } = useStore();
  const live = useLiveLine();
  const { syncStatus, pending, storageIssue } = useSyncState();
  const navigate = useNavigate();
  const online = useOnline();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const s = syncStatus.state;
  const waiting = pending > 0 ? `${pending} waiting` : '';
  const attention = storageIssue || syncStatus.rejected > 0 || s === 'error' || syncStatus.expired;
  const tone = attention ? 'danger' : s === 'offline' || !online ? 'warn' : s === 'syncing' || pending ? 'syncing' : 'ok';
  const tip = storageIssue || (syncStatus.expired ? 'Signed out of the cloud: click to sign in again'
    : syncStatus.rejected > 0 ? `${syncStatus.rejected} change(s) were refused by the cloud and kept on this device for review (This device → Sync & storage)`
    : s === 'error' ? `${syncStatus.error}${pending ? ` · ${pending} change(s) waiting, kept on this device` : ''}${syncStatus.retryAt ? ` · trying again at ${new Date(syncStatus.retryAt).toLocaleTimeString()}` : ''}`
    : !online || s === 'offline' ? (keepsData() ? `Offline: your work is saved on this device${pending ? ` (${pending} change(s) waiting)` : ''} and goes up when the internet is back` : 'Offline: the web version needs the internet')
    : syncStatus.lastSync ? (pending ? `${pending} change(s) on their way · ` : '') + 'Up to date ' + new Date(syncStatus.lastSync).toLocaleTimeString() : 'Connecting…');
  // 27 Nov 2026 (the owner's pick from the SmarterPOS review, replacing 17 Nov's "hidden while all is well"): the status
  // stays in sight, quietly: "Synced 14:05" with a green dot while all is well, never a clock with seconds; a routine
  // pull every few seconds doesn't flash "Syncing…" unless changes from this device are on their way
  const quiet = tone === 'ok' || (tone === 'syncing' && !pending);
  const lastAt = syncStatus.lastSync ? new Date(syncStatus.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const label = s === 'off' && !pending ? 'On this device' : storageIssue ? 'Needs attention' : syncStatus.expired ? 'Sign in again' : attention ? 'Needs attention'
    : !online || s === 'offline' ? ['Offline', waiting].filter(Boolean).join(' · ') : quiet ? (lastAt ? `Synced ${lastAt}` : 'Connecting…') : s === 'syncing' ? 'Syncing…' : waiting || 'Synced';
  const clockTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), clockDate = now.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const liveShown = isWeb && live && quiet && online; // 1.34: "Synced 14:05 · Live" on the web
  const spoken = liveShown ? `${label} · Live` : label; // the accessible name starts with the visible words
  const click = () => (syncStatus.expired ? setUser(null) : storageIssue || syncStatus.rejected > 0 ? navigate('/device') : syncNow());
  return (
    // step 24: the spoken name starts with the words on the pill (axe label-content-name-mismatch), then the detail
    // shown only when something needs the person (offline, refused changes, sign in again, storage): the owner asked for
    // no sync button while all is well (17 Nov 2026); F5 still syncs, and the account menu has Sync now
    <button className={'pill clock ' + (quiet ? 'ok quiet' : tone)} title={tip} aria-label={quiet ? `${spoken}. ${tip}` : `${spoken} ${clockTime} ${clockDate}. ${tip}`} onClick={click}>
      {/* 1.34: the web version shows Live while its live line to the cloud is up */}
      <i /><span className="clock-state" aria-live="polite">{label}{liveShown && <span className="clock-live"> · Live</span>}</span>
      {!quiet && <>{' '}<span className="clock-time">{clockTime}</span>{' '}<span className="clock-date">{clockDate}</span></>}
    </button>
  );
}

/** ? on any page: the keys as they are on this device, and what the mouse does */
function KeysHelp({ onClose, pages }: any) {
  const navigate = useNavigate();
  const allowed = new Set<any>(pages.map((p: any) => 'go:' + p.to));
  const groups = ['Pages', 'Anywhere', 'Lists'];
  return (
    <Modal title="Keyboard and mouse" onClose={onClose} wide>
      <div className="keys-help">
        {groups.map((g) => (
          <section key={g}>
            <h4>{g === 'Lists' ? 'In lists (customers, medicines, sales…)' : g}</h4>
            <table className="keys-table"><tbody>
              {ACTIONS.filter(([id, , grp]) => grp === g && (!id.startsWith('go:') || allowed.has(id)) && keyOf(id)).map(([id, label]) => <tr key={id}><td><kbd>{showKey(keyOf(id))}</kbd></td><td>{label}</td></tr>)}
            </tbody></table>
          </section>
        ))}
        <section>
          <h4>Mouse</h4>
          <table className="keys-table"><tbody>
            <tr><td><kbd>Double-click</kbd></td><td>Open or edit a row</td></tr>
            <tr><td><kbd>Right-click</kbd></td><td>What you can do with a row</td></tr>
            <tr><td><kbd>Shift+click</kbd></td><td>Tick every row between two ticks</td></tr>
            <tr><td><kbd>Ctrl+click</kbd></td><td>Open a menu page in a new tab or window</td></tr>
            <tr><td><kbd>Hover</kbd></td><td>A medicine's stock and batches (Medicine List, Inventory)</td></tr>
          </tbody></table>
          <p className="muted small">The till has its own keys: press ? there.</p>
        </section>
      </div>
      <div className="form-actions"><button className="btn" onClick={() => { onClose(); navigate('/device', { state: { tab: 'keyboard' } }); }}>Change the keys</button><button className="btn primary" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

function Shell() {
  const { db, products, user, setUser, branchId, branch, update, syncNow, syncCfg, saveSyncCfg, fmt } = useStore();
  // Audit P2-7, option 1: before a call that acts as a person in the cloud, someone who signed in with a PIN or offline
  // password on a device holding another person's token confirms with their own password (src/cloud.ts personGuard).
  // The device then keeps their token; syncing and selling never wait for this.
  const guardRef = useRef<any>({});
  guardRef.current = { user, syncCfg, saveSyncCfg, users: db.users };
  useEffect(() => {
    setPersonGuard(async (cfg: any) => {
      const { user: u, syncCfg: sc, saveSyncCfg: save, users } = guardRef.current;
      if (!u || !borrowedToken(cfg, u.id)) return cfg;
      const me = users.find((x: any) => x.id === u.id) || u;
      const pw = await askText({ title: 'Confirm it is you', message: `This device is still signed in to the cloud as someone else (they signed in last with their password). To do this as ${u.name}, type your password.`, type: 'password', confirmText: 'Continue' });
      if (!pw) throw new Error('Not done: it needs your own password on this device.');
      const r = await cloudLogin(cfg.url, me.email || me.username || '', pw, cfg.tenant);
      if (r.twoFactor) throw new Error('You use two-step sign-in: sign out, then sign in with your password and code to do this.');
      if (!r.token || r.user?.id !== u.id) throw new Error('That password signed in a different account. Nothing was done.');
      const prev = sc || cfg;
      if (prev.refresh && prev.sid !== r.sid) endRenewal(prev); // the other person's sign-in ends on this device
      const mine = { key: r.token, refresh: r.refresh || '', sid: r.sid || '', swapTried: false, keyUser: r.user.id };
      await save({ ...prev, ...mine });
      toast('Signed in to the cloud as you on this device');
      return { ...cfg, ...mine };
    });
    return () => setPersonGuard(null);
  }, []);
  useEffect(() => preloadPages(), []); // every page's code, in the background once the app is open
  useEffect(() => markStart(), []); // 1.46 speed report: the first screen is ready (src/speedlog.ts)
  useEffect(() => warmSearchKeys(products), [products.length]); // eslint-disable-line react-hooks/exhaustive-deps -- once per new medicine count
  const navigate = useNavigate();
  const location = useLocation();
  const [theme, setTheme, themeMode, setThemeMode] = useTheme(db.settings.brandColor);
  useSurface(); // the surface style saved on this device, painted at start (chosen in Appearance → Look)
  const [drawer, setDrawer] = useState(false);
  // compact navigation rail (icons only) for more working width, e.g. at the POS; remembered on this device
  const [rail, setRail] = useState(() => {
    try { const v = localStorage.getItem('rxpos-rail'); if (v) return v === '1'; } catch { /* storage blocked */ }
    return matchMedia('(pointer: coarse) and (max-height: 520px)').matches; // a phone on its side: give the work the width
  });
  const toggleRail = () => setRail((r) => { try { localStorage.setItem('rxpos-rail', r ? '0' : '1'); } catch { /* storage blocked */ } return !r; });
  const [palette, setPalette] = useState(false);
  // scans that wait for the AI (src/ai/scans.ts): read when the internet is back, and every 10 minutes
  useEffect(() => {
    if (!syncCfg?.url || !syncCfg?.key) return undefined;
    const go = async () => {
      if (!navigator.onLine) return;
      const n = await import('./ai/scans.ts').then((m) => m.readWaiting(syncCfg)).catch(() => 0); // not now: the next time
      if (n) toast(`${n} scan${n === 1 ? ' has' : 's have'} been read and wait${n === 1 ? 's' : ''} for you to check: Add Stock → Scan with AI, or Scan Rx at the till.`, 'info');
    };
    const first = setTimeout(go, 20000), t = setInterval(go, 600000);
    window.addEventListener('online', go);
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener('online', go); };
  }, [syncCfg?.url, syncCfg?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [twoStepOpen, setTwoStepOpen] = useState(false);
  const [tfLater, setTfLater] = useState(() => { try { return Date.now() - Number(localStorage.getItem('rxpos-2fa-later') || 0) < 30 * 864e5; } catch { return true; } });
  useEffect(() => { setCrashCloud(syncCfg?.url && syncCfg?.key ? { url: syncCfg.url, key: syncCfg.key } : null); }, [syncCfg?.url, syncCfg?.key]);
  setFileBase(syncCfg?.url); // E6: the pharmacy's logo and other files come from its cloud
  // E8: the opening screen next time shows this pharmacy's logo and name
  const splashLogo = pharmacyLogo(db), splashName = db.settings?.name || '';
  useEffect(() => { try { localStorage.setItem('rxpos-splash', JSON.stringify({ logo: splashLogo, name: splashName })); } catch { /* storage blocked */ } }, [splashLogo, splashName]);
  // Menu groups: someone who never folded the menu starts with only Sales open (plus the page they are on), so
  // ~45 pages don't all compete for attention; their own choices are remembered after that
  const [collapsed, setCollapsed] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem('pharmapos-nav') as string); if (saved) return saved; } catch { /* first visit */ }
    return Object.fromEntries(NAV.filter((g) => g.group && g.group !== 'Sell').map((g) => [g.group, true]));
  });

  const { can, features, batchesOf, day, kits } = useStore();
  const deskHere = deskOn(features, db.settings, branchId); // the Cashier Desk page shows only where the branch has it on
  const [deskCount, setDeskCount] = useState(0);
  // Show only what this person's role may use and what is switched on for this pharmacy
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter(([, , , , , , perm, feat]) => (!perm || [].concat(perm).some(can)) && (!feat || (feat === 'cashierDesk' ? deskHere : features[feat] !== false))) })).filter((g) => g.items.length);
  const pages = groups.flatMap((g) => g.items.map(([to, label, Icon, key]) => ({ to, label, Icon, key })));
  // the menu: overlapping pages folded into one entry with tabs (HUBS), the account menu's pages left out
  const menu = menuOf(groups, can);
  // 12 Dec 2026 (the owner's choice): a simple menu, one plain list of pages; an administrator hides pages from it for
  // everyone and can turn the group headings back on (Settings → Menu). Hidden pages still open from Ctrl K and links,
  // and the page open now always shows.
  const simpleMenu = !db.settings?.menuGroups;
  const hiddenMenu = new Set<string>(Array.isArray(db.settings?.hiddenMenu) ? db.settings.hiddenMenu : []);
  const sideMenu = hiddenMenu.size ? menuOf(groups.map((g) => ({ ...g, items: g.items.filter(([to]: any) => !hiddenMenu.has(to) || to === location.pathname) })).filter((g) => g.items.length), can) : menu;
  // 1.42 (review item 6): the sidebar shows the role's everyday pages; "All pages" shows the rest (on this device)
  const [allPages, setAllPages] = useState(() => { try { return localStorage.getItem('rxpos-all-pages') === '1'; } catch { return false; } });
  const showAllPages = (on: boolean) => { setAllPages(on); try { localStorage.setItem('rxpos-all-pages', on ? '1' : '0'); } catch { /* storage blocked */ } };
  // F8: the four pages this device chose for the phone's bottom bar (This device), else the role's standard bar
  const [barPick, setBarPick] = useState(() => deviceSettings().bottomBar || null);
  useEffect(() => onDevice((d: any) => setBarPick(d.bottomBar || null)), []);
  const tabs = chosenTabs(barPick, can, (to) => pages.some((x) => x.to === to));
  // role-based landing (src/landing.ts): once per sign-in in this tab, from the dashboard to the role's own page
  useEffect(() => {
    if (!user?.id) return;
    let seen = null; try { seen = sessionStorage.getItem('rxpos-landed'); } catch { /* storage blocked */ }
    if (seen === user.id) return;
    try { sessionStorage.setItem('rxpos-landed', user.id); } catch { /* storage blocked */ }
    const home = homeFor(user.role, can);
    if (location.pathname === '/' && home !== '/' && pages.some((x) => x.to === home)) navigate(home, { replace: true });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [updReady, setUpdReady] = useState(false);
  useEffect(() => onUpdate((u: any) => setUpdReady(u.status === 'ready')), []);
  // menu counts already seen on this device (src/seen.ts): opening a page marks its count read, so it stops
  // highlighting and its folded group closes again; a higher count shows again (the owner's request, 2026-11-20)
  const [navSeen, setNavSeen] = useState(() => seenMap(NAV_SEEN));
  const counts = useMemo<Record<string, any>>(() => ({
    update: updReady ? 1 : 0,
    expiry: (() => { const c = expiryCounts(products, batchesOf, db.settings.expiryWarnDays || 90); return c.soon + c.expired; })(),
    low: products.filter(isLowStock).length,
    kits: kits.filter((k: any) => k.active !== false && k.canMake != null && k.canMake <= 3).length, // recommendation 6: kits running low
    transfers: db.transfers.filter((t: any) => t.toId === branchId && t.status === 'In transit').length,
    chat: unreadCount(db, user),
    desk: deskHere ? deskCount : 0,
  }), [deskHere, deskCount, products, kits, batchesOf, db.settings.expiryWarnDays, db.transfers, db.messages, branchId, user, day, updReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setBadge(counts.chat + counts.transfers), [counts.chat, counts.transfers]); // the number on the app / taskbar icon
  // the page open now: its menu count is read; counts that fell are lowered so the next rise shows (src/seen.ts)
  const countsNow = JSON.stringify(counts);
  useEffect(() => {
    const here = NAV.flatMap((g) => g.items).find(([to, , , , badge]) => badge && to === location.pathname);
    setNavSeen((seen: any) => { const settled = settleCounts(NAV_SEEN, seen, counts); return here ? markCounts(NAV_SEEN, settled, { [here[4]]: counts[here[4]] }) : settled; });
  }, [location.pathname, countsNow]); // eslint-disable-line react-hooks/exhaustive-deps -- the counts' values

  useEffect(() => setDrawer(false), [location.pathname]);
  // phones: gliding page transitions, swipe from the left edge to go back, room for the on-screen keyboard
  const contentRef = useRef<any>(null);
  usePageMotion(contentRef);
  const dockRef = useRef<any>(null);
  useDockMagnify(dockRef);
  useEdgeSwipeBack(contentRef);
  useAndroidBack();
  useKeyboardFit();
  // the keyboard map (src/keymap.ts): pages, Ctrl+K, ?, back / forward, pin; the keys can be changed per device
  const [help, setHelp] = useState(false);
  const [nav, setNav] = useState(() => ({ pins: deviceSettings().navPins || [], recent: deviceSettings().navRecent || [] }));
  // the navigation style chosen in Appearance → Navigation: the sidebar (default) or the top pill navbar (wide screens)
  const [navStyle, setNavStyle] = useState(() => deviceSettings().navStyle || 'sidebar');
  // 1.46: the side menu's width, dragged at its right edge (double-click: standard), remembered on this device
  const [sideW, setSideW] = useState<number | null>(() => Number(deviceSettings().sideW) || null);
  const dragSide = (e: any) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = e.currentTarget.parentElement.getBoundingClientRect().width;
    let w = w0;
    const move = (ev: any) => { w = Math.round(Math.min(360, Math.max(200, w0 + ev.clientX - x0))); setSideW(w); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); document.body.classList.remove('side-resizing'); setDevice({ sideW: w }); };
    document.body.classList.add('side-resizing');
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  const sideKey = (e: any) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = Math.min(360, Math.max(200, (sideW || 252) + (e.key === 'ArrowRight' ? 12 : -12))); setSideW(w); setDevice({ sideW: w }); };
  useEffect(() => onDevice((d: any) => { setNav({ pins: d.navPins || [], recent: d.navRecent || [] }); setNavStyle(d.navStyle || 'sidebar'); }), []);
  const [mega, setMega] = useState(false); // every page as a bento sheet (phones: More; top navbar: All)
  // 1.18.0 (the owner's choice): Control Centre, the App Library and tiling (src/behaviour.ts); 1.31 (the owner's
  // choice): no lock screen any more
  const behaviour = useBehaviour();
  const [library, setLibrary] = useState(false);
  useEffect(() => setLibrary(false), [location.pathname]);
  const darkNow = themeById(theme)?.base === 'dark';
  const setDark = (on: any) => {
    const list = allowedThemes(db.license?.[0]?.branding), base = on ? 'dark' : 'light';
    setThemeMode('');
    const tw = twinFor(theme, base);
    setTheme(tw && list.some((t) => t.id === tw) ? tw : paletteFor(base, list, db.license?.[0]?.branding?.defaultTheme));
  };
  useEffect(() => setMega(false), [location.pathname]);
  // options on every page (the owner's request, 2026-11-20): a right-click, or a long press on a phone or tablet,
  // opens what this page can do (its own options, src/pagemenu.ts) and what every page can do. A row, card or field
  // with its own menu keeps it; typing boxes keep the browser's (copy, paste).
  const pageMenu = useContextMenu();
  useEffect(() => longPressToContextMenu(document), []);
  const openPageMenu = (e: any) => {
    if (e.defaultPrevented || keepsNativeMenu(e.target)) return;
    const own = pageMenuFor(location.pathname);
    pageMenu.open(e, [
      ...own, ...(own.length ? ['-'] : []),
      here !== '/' && { label: 'Back', Icon: ArrowLeft, run: () => navigate(-1) },
      { label: 'Search or ask AI', Icon: Search, keyId: 'palette', run: () => setPalette(true) },
      { label: 'Sync now', Icon: RefreshCw, run: () => syncNow() },
      here !== '/' && pages.some((x) => x.to === here) && { label: nav.pins.includes(here) ? 'Unpin this page' : 'Pin this page', Icon: Pin, run: () => togglePin(here) },
      { label: 'Print this page', Icon: Printer, run: () => window.print() },
      // 1.46: this page in a window (or tab) of its own, e.g. stock or a report beside the till
      !isNative && { label: 'Open in a new window', Icon: ExternalLink, run: () => openInNewWindow(here + (location.search || '')) },
    ]);
  };
  const togglePin = (to: any) => { const pins = nav.pins.includes(to) ? nav.pins.filter((x: any) => x !== to) : [...nav.pins, to].slice(-8); setDevice({ navPins: pins }); toast(nav.pins.includes(to) ? 'Unpinned from the menu' : 'Pinned to the top of the menu'); };
  const here = location.pathname;
  useMemo(() => pageOpening(here), [here]); // 1.46 speed report: the clock starts as the new page begins to draw
  const pinRef = useRef<any>(); pinRef.current = () => togglePin(here);
  useEffect(() => {
    const ids = ACTIONS.map(([id]) => id).filter((id) => !id.startsWith('list:'));
    const match = keyMatcher(ids);
    const onKey = (e: any) => {
      // 1.10 don't fire global navigation/command shortcuts while a dialog or modal is open
      if (document.querySelector<any>('.modal-bg')) return;
      const c = e.key;
      // a plain letter, digit or ? while typing in a box is the box's (F-keys and Ctrl/Alt combinations still work)
      if (typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey && c.length === 1) return;
      const id = match(e);
      if (!id) return;
      const onTill = window.location.hash.startsWith('#/pos');
      if (onTill && (id === 'help' || id === 'back' || id === 'forward')) return; // the till has its own ? sheet, and Alt+←/→ switch held sales
      if (id === 'palette' && document.querySelector<any>('.pos.lay-adv')) return; // the Advanced till keeps Ctrl+K for its command bar
      e.preventDefault();
      e.stopImmediatePropagation(); // G then E is Expenses, not also "edit the row" in a list
      if (id.startsWith('go:')) navigate(id.slice(3));
      else if (id === 'palette') setPalette(true);
      else if (id === 'help') setHelp(true);
      else if (id === 'back') navigate(-1);
      else if (id === 'forward') navigate(1);
      else if (id === 'pin') pinRef.current();
    };
    // capture: before the lists' keys (src/listcontrols.tsx), so G then E is Expenses and not also "edit the row"
    window.addEventListener('keydown', onKey, true);
    const search = () => setPalette(true); // the Dashboard's search box
    window.addEventListener('rxpos:search', search);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('rxpos:search', search); };
  }, [navigate]);
  // recent pages (this device), and each page's scroll position, kept while the app is open
  const scrolls = useRef<any>({});
  useEffect(() => {
    const recent = [here, ...(deviceSettings().navRecent || []).filter((x: any) => x !== here)].slice(0, 6);
    setDevice({ navRecent: recent });
    const box = document.querySelector<any>('main.content');
    const y = scrolls.current[here] || 0;
    const t = setTimeout(() => { if (box) box.scrollTop = y; }, 60);
    const save = () => { if (box) scrolls.current[here] = box.scrollTop; };
    box?.addEventListener('scroll', save, { passive: true });
    return () => { clearTimeout(t); box?.removeEventListener('scroll', save); };
  }, [here]);

  // the page's own group opens when it is reached (from a link, a key or the search), the others fold (1.16.0)
  useEffect(() => {
    const g = NAV.find((x) => x.group && x.items.some(([t]) => t === location.pathname))?.group;
    if (!g) return;
    setCollapsed((c: any) => (c[g] === false ? c : { ...Object.fromEntries(NAV.filter((x) => x.group).map((x) => [x.group, true])), Pinned: c.Pinned, [g]: false }));
  }, [location.pathname]);
  // one group open at a time (1.16.0): opening a group folds the others; Pinned folds on its own
  const toggleGroup = (g: any) => setCollapsed((c: any) => {
    const opening = c[g] !== false && !!c[g];
    const next = g === 'Pinned' || !opening ? { ...c, [g]: !c[g] } : { ...Object.fromEntries(NAV.filter((x) => x.group).map((x) => [x.group, true])), Pinned: c.Pinned, [g]: false };
    try { localStorage.setItem('pharmapos-nav', JSON.stringify(next)); } catch {}
    return next;
  });
  const title = pages.find((p) => p.to === location.pathname)?.label || 'RxPOS';
  useEffect(() => { document.title = `${title} · RxPOS`; }, [title]);
  // Change my own password; staff brought over from another system must set their own on first sign-in
  const me = db.users.find((u: any) => u.id === user.id);
  const changePassword = async (forced: any) => {
    for (;;) {
      const pw = await askText({ title: forced ? `Welcome, ${user.name.split(/\s+/)[0]}. Set your own password` : 'Change my password', message: forced ? 'You signed in with a temporary password. Choose a new one (8+ characters) that only you know.' : 'New password (8+ characters)', type: 'password', minLength: 10, confirmText: 'Next' });
      if (!pw) return;
      const again = await askText({ title: 'Type the new password again', type: 'password', minLength: 10, confirmText: 'Save password' });
      if (again === null) return;
      if (again !== pw) { toast('The two passwords did not match. Try again.', 'error'); continue; }
      const fields = await makePassword(pw);
      update((d: any) => {
        const u = d.users.find((x: any) => x.id === user.id);
        if (!u) return;
        const { mustChangePassword, ...rest } = u;
        put(d, 'users', { ...rest, ...fields });
        audit(d, user, 'Password changed', user.name, branchId);
      });
      return toast('Password changed');
    }
  };
  // Quick device PIN (0.2): a per-device offline shortcut, stored only on this device, never synced.
  const [pinSet, setPinSet] = useState(() => hasPin(syncCfg?.tenant, user.id));
  /** The current password before a change to how someone signs in on this device (checked with this device's verifier) */
  const confirmItsYou = async (why: any) => {
    const pw = await askText({ title: 'Confirm it is you', message: `${why} Type your current password.`, type: 'password', minLength: 1, confirmText: 'Continue' });
    if (pw === null || pw === undefined) return false;
    const ok = await verifyOffline(syncCfg?.tenant, user.id, pw).catch(() => false);
    if (!ok) toast('Wrong password. Nothing was changed.', 'error');
    return ok;
  };
  const manageDevicePin = async () => {
    const tenant = syncCfg?.tenant;
    if (hasPin(tenant, user.id)) {
      if (await ask({ title: 'Remove this device’s quick PIN?', message: 'You will sign in with your full password on this device. You can set a new PIN any time.', confirmText: 'Remove PIN', danger: true })) {
        if (!(await confirmItsYou('Removing the quick PIN changes how you sign in on this device.'))) return;
        clearPin(tenant, user.id); setPinSet(false); toast('PIN removed from this device');
        update((d: any) => audit(d, user, 'Quick PIN removed from a device', 'this device only', branchId));
      }
      return;
    }
    if (!(await confirmItsYou('A quick PIN lets you sign in on this device without your full password.'))) return;
    const pin = await askText({ title: 'Set a quick PIN for this device', message: 'A 4–8 digit PIN signs you in on this device, even offline, without typing your full password. It is kept on this device only, never synced.', type: 'password', minLength: 4, confirmText: 'Next' });
    if (!pin) return;
    const again = await askText({ title: 'Type the PIN again', type: 'password', minLength: 4, confirmText: 'Save PIN' });
    if (again === null) return;
    if (again !== pin) return toast('The two PINs did not match. Try again.', 'error');
    try { await setPin(tenant, user.id, pin); setPinSet(true); toast('Quick PIN set for this device'); update((d: any) => audit(d, user, 'Quick PIN set on a device', 'this device only', branchId)); } catch (e: any) { toast(e.message, 'error'); }
  };
  const asked = useRef(false);
  useEffect(() => { if (me?.mustChangePassword && !asked.current) { asked.current = true; changePassword(true); } }, [me?.mustChangePassword]); // eslint-disable-line react-hooks/exhaustive-deps
  // Signing out never deletes unsent work: the Windows and Android apps keep it and send it later;
  // the web version keeps nothing, so it asks before letting it go
  const { db: dbNow } = useStore();
  const { pending: unsent } = useSyncState();
  const signOut = async (keepShift: any = false) => {
    // the owner's rule (2026-11-20): someone who started a shift is asked whether to end it; ending it counts the cash
    // on the Shifts page first, then signs them out (Shifts.jsx sends rxpos:signout)
    const shiftOpen = openShiftOf(dbNow, user, branchId);
    // 16 Dec 2026 (the owner's rule): a shift is never closed by itself. Signing out asks: close it now (count the cash),
    // hold it and continue later, or stay signed in (Esc or a tap outside stays signed in)
    if (keepShift !== true && shiftOpen && shiftQuestions()) {
      const r = await ask({ title: 'Your shift is still open', message: `You started it at ${new Date(shiftOpen.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Close it now and count the cash, or hold it and continue when you sign in again.`,
        confirmText: 'Close shift and count cash', altText: 'Hold shift, continue later', cancelText: 'Stay signed in' });
      if (r === true) { navigate('/shifts', { state: { close: 'signout' } }); return; }
      if (r !== 'alt') return;
      toast('Your shift is held: it continues when you sign in again.', 'info');
    }
    const mine = (dbNow.drafts || []).filter((d: any) => d.userId === user.id && d.kind !== 'desk').length;
    const out = await setUser(null, { confirmLoss: (n: any) => ask({ title: `${n} change(s) haven't reached the cloud`, message: 'This browser keeps nothing on the computer, so signing out now loses them. Stay signed in until the internet is back, or sign out anyway.', confirmText: 'Sign out anyway', cancelText: 'Stay signed in', danger: true }) });
    if (out) { try { sessionStorage.removeItem('rxpos-shift-asked:' + user.id); } catch { /* blocked */ } }
    if (out && keepsData() && unsent) toast(`${unsent} change(s) are kept on this device and will be sent when someone signs in again.`, 'info');
    else if (out && mine) toast(`Your ${mine} held sale${mine === 1 ? '' : 's'}/draft${mine === 1 ? '' : 's'} stay saved: continue ${mine === 1 ? 'it' : 'them'} after signing in, on any device.`, 'info');
  };
  const initials = user.name.split(/\s+/).map((w: any) => w[0]).slice(0, 2).join('').toUpperCase();
  // the account card on This device asks for these (pages/Device.jsx AccountCard)
  const accountRef = useRef<any>(null);
  // 2026-11 audit: end every other sign-in of this person (a lost phone, a shared computer); this device stays signed in
  const signOutOthers = async () => {
    if (passOwner(syncCfg?.key) !== user.id) return toast('Sign out and sign in again with the internet on this device first, so it is signed in as you.', 'warn');
    if (!(await ask({ title: 'Sign out everywhere else?', message: 'Every other phone, computer or browser signed in as you is signed out now (they need your password again). This device stays signed in.', confirmText: 'Sign out everywhere else', danger: true }))) return;
    try { await endOtherSessions(syncCfg); toast('Signed out everywhere else'); } catch (e: any) { toast(e.message, 'error'); }
  };
  accountRef.current = { password: () => changePassword(false), pin: manageDevicePin, twostep: () => setTwoStepOpen(true), logout: signOut, others: signOutOthers };
  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;
  useEffect(() => { const after = () => signOutRef.current(true); window.addEventListener('rxpos:signout', after); return () => window.removeEventListener('rxpos:signout', after); }, []);
  // 1.31 (the owner's choice): a shared till signs itself out after the pharmacy's idle time (src/idlesignout.ts; Off
  // unless set in Settings → Alerts & storage). A full sign-out, no lock screen: the shift stays open, held sales stay
  // saved, and the web version stays signed in rather than lose changes the cloud has not got yet
  useIdleSignOut(idleSignOutMinutes(dbNow.settings), async () => {
    const out = await setUser(null, { confirmLoss: () => Promise.resolve(false) });
    if (out) { try { sessionStorage.removeItem('rxpos-shift-asked:' + user.id); } catch { /* blocked */ } toast(`${user.name} was signed out: nobody used the till for a while.`, 'info'); }
  });
  // the owner's rule (2026-11-20): on signing in, someone who works shifts and has none open here is asked whether to
  // start one (with the cash already in the drawer); asked once per sign-in
  useEffect(() => {
    if (!user?.id || !(deskHere ? can('pos.pay') : can('shifts') || can('pos.sell')) || features.shifts === false || openShiftOf(dbNow, user, branchId) || !shiftQuestions()) return;
    const key = 'rxpos-shift-asked:' + user.id;
    try { if (sessionStorage.getItem(key)) return; } catch { /* blocked: ask anyway */ }
    const t = setTimeout(async () => {
      // marked as asked only when the question is shown (the screen can be rebuilt in the first second after signing in)
      try { sessionStorage.setItem(key, '1'); } catch { /* blocked */ }
      const float = await askText({ title: 'Start your shift?', message: 'Your sales are then counted in your shift. Type the cash already in the drawer (the float), or leave it empty for none.', type: 'number', placeholder: 'Opening float, e.g. 50000', minLength: 0, confirmText: 'Start shift', cancelText: 'Not now' });
      if (float == null) return;
      startShift(update, user, branchId, float, fmt);
      toast('Shift started');
    }, 1200);
    return () => clearTimeout(t);
  }, [user?.id, branchId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [accountOpen, setAccountOpen] = useState(false);
  const accountMenuRef = useRef<any>(null);
  useEffect(() => {
    if (!accountOpen) return;
    const off = (e: any) => !accountMenuRef.current?.contains(e.target) && setAccountOpen(false);
    const esc = (e: any) => e.key === 'Escape' && setAccountOpen(false);
    window.addEventListener('pointerdown', off); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', esc); };
  }, [accountOpen]);
  useEffect(() => {
    const on = (e: any) => accountRef.current?.[e.detail]?.();
    window.addEventListener('rxpos:account', on);
    return () => window.removeEventListener('rxpos:account', on);
  }, []);

  return (
    <div className={'shell nav-' + navStyle + (simpleMenu ? ' menu-simple' : '') + (drawer ? ' drawer-open' : '') + (rail ? ' rail' : '') + (here === '/' ? ' on-home' : '') + (sideW ? ' side-sized' : '')} style={sideW ? { '--side-w': sideW + 'px' } as any : undefined}>
      <div className="drawer-bg" onClick={() => setDrawer(false)} />
      <aside className="sidebar">
        {!rail && <div className="side-resize" role="separator" aria-orientation="vertical" aria-label="Drag to widen or narrow the menu (double-click: standard width)" title="Drag to widen or narrow the menu · double-click: standard width"
          tabIndex={0} aria-valuemin={200} aria-valuemax={360} aria-valuenow={sideW || 252} onPointerDown={dragSide} onKeyDown={sideKey} onDoubleClick={() => { setSideW(null); setDevice({ sideW: null }); }} />}
        <div className="brand"><BrandLogo src={pharmacyLogo(db)} size={34} /> <span className="wordmark">Rx<span className="brand-accent">POS</span></span>
          <button className="icon-btn rail-btn" onClick={toggleRail} aria-pressed={rail} aria-label={rail ? 'Expand the menu' : 'Collapse the menu to icons'} title={rail ? 'Expand the menu' : 'Collapse the menu to icons'}>{rail ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button></div>
        <div className="store-name">{db.settings.name}{branch?.name && <span className="store-branch">{branch.name}{/branch/i.test(branch.name) ? '' : ' branch'}</span>}</div>
        <nav>
          {/* pinned pages (G G, or the pin in the top bar) and the last pages used, on this device */}
          {(() => {
            const byTo = Object.fromEntries(pages.map((pg) => [pg.to, pg]));
            const pinned = nav.pins.map((t: any) => byTo[t]).filter(Boolean);
            // the owner's choice (2026-11-15): no Recent list; Pinned folds like every other group
            const shut = !rail && collapsed.Pinned;
            return pinned.length > 0 && (
              <div className={'nav-group nav-quick' + (shut ? ' collapsed' : ' open')}>
                <div className="nav-title-row"><button className="nav-title" aria-expanded={!shut} onClick={() => toggleGroup('Pinned')}><ChevronDown size={13} className="nav-chev" />Pinned</button></div>
                {pinned.map((pg: any, n: any) => <NavLink key={'pin' + pg.to} to={pg.to} end style={{ '--i': n }} hidden={shut && pg.to !== location.pathname} title={rail ? pg.label : undefined} className="nav-pin"><pg.Icon size={17} /><span className="grow">{pg.label}</span></NavLink>)}
              </div>
            );
          })()}
          {(() => { const cut = shortMenu(sideMenu, allPages ? null : everydayOf(user?.role), here); const fewer = !allPages && !!everydayOf(user?.role); return (<>
          {cut.menu.map((g: any, i: any) => { const add = QUICK_ADD[g.group] && can(QUICK_ADD[g.group][2]) ? QUICK_ADD[g.group] : null; const alerts = g.items.reduce((a: any, it: any) => a + (it[4] ? newCount(counts[it[4]], navSeen[it[4]]) : 0), 0); return (
            <div key={i} className={'nav-group' + (collapsed[g.group] && !simpleMenu ? ' collapsed' : ' open')}>
              {g.group && <div className="nav-title-row">
                <button className="nav-title" aria-expanded={!collapsed[g.group]} onClick={() => toggleGroup(g.group)}>
                  <ChevronDown size={13} className="nav-chev" /><span className="nav-name">{g.group}</span>
                  {collapsed[g.group] && alerts > 0 && <span className="count">{alerts}</span>}
                </button>
                {add && <button type="button" className="nav-add" title={add[0]} aria-label={add[0]} onClick={() => navigate(add[1], add[3] ? { state: add[3] } : undefined)}><Plus size={14} /></button>}
              </div>}
              {g.items.map(([to, label, Icon, , badge, , , , hub]: any, n: any) => { const key = keyOf('go:' + to) && showKey(keyOf('go:' + to)); const on = hub ? hub.includes(here) : to === here; return (
                <NavLink key={to} to={to} end style={{ '--i': n }} className={on ? 'active' : undefined} aria-current={on ? 'page' : undefined} title={label + (key ? ` (${key})` : '')} hidden={!rail && !simpleMenu && collapsed[g.group] && !g.items.some(([t, , , , , , , , h]: any) => t === here || h?.includes(here)) && !(badge && newCount(counts[badge], navSeen[badge]) > 0)}>
                  <Icon size={17} /><span className="grow" data-short={shortLabel(label)}>{label}</span>
                  {badge && newCount(counts[badge], navSeen[badge]) > 0 && <span className="count">{counts[badge]}</span>}
                  {key && <kbd>{key}</kbd>}
                </NavLink>
              ); })}
            </div>
          ); })}
          {(cut.hidden > 0 || !fewer) && everydayOf(user?.role) && (
            <button type="button" className="nav-title nav-all" aria-expanded={!fewer} onClick={() => showAllPages(fewer)} title={fewer ? 'Show every page in the menu' : 'Show only the pages you use every day'}>
              <ChevronDown size={13} className="nav-chev" />{fewer ? `All pages (${cut.hidden} more)` : 'Fewer pages'}
            </button>
          )}
          </>); })()}
        </nav>
        <SideStatus />
      </aside>
      <div className="main">
        <header className="topbar">
          {here === '/' ? <button className="icon-btn menu-btn" aria-label="Menu" onClick={() => setDrawer(true)}><Menu size={20} /></button> : <BackButton />}
          {/* RxPos Pro on phones: the page's name with the pharmacy under it (styles/pro.css) */}
          <span className="pro-title"><b>{pages.find((x) => x.to === here)?.label || 'Dashboard'}</b><small>{db.settings.name}{branch?.name ? ' · ' + branch.name : ''}</small></span>
          <button className="search-trigger" title="Search or ask AI (Ctrl K)" onClick={() => setPalette(true)}><Search size={16} /><span>Search or ask AI…</span><kbd>Ctrl K</kbd></button>
          {(() => {
            const g = groups.find((x) => x.items.some(([t]) => t === here));
            const pg = pages.find((x) => x.to === here);
            return pg ? (
              <nav className="crumbs" aria-label="You are here">
                {g?.group && <button type="button" className="link-btn muted crumb-group" title={`Every page under ${g.group}`} onClick={() => setMega(true)}>{g.group}</button>}{g?.group && <span className="muted" aria-hidden="true">›</span>}<strong>{pg.label}</strong>
              </nav>
            ) : null;
          })()}
          {navStyle === 'top' && <TopNav groups={menu} counts={counts} can={can} here={here} onAll={() => setMega(true)} />}
          <div className="spacer grow" />
          {db.branches.length > 1 && <NavLink to="/branches" className="pill branch-pill" title="Branch this device works as"><Building2 size={14} />{branch?.name}</NavLink>}
          <ClockPill />
          <NotificationBell />
          <ControlCentre dark={darkNow} onDark={setDark} rail={rail} onRail={toggleRail} onSync={() => syncNow()} onLibrary={() => setLibrary(true)} />
          <ThemePicker theme={theme} setTheme={setTheme} mode={themeMode} setMode={setThemeMode} />
          {/* the signed-in person: top right beside the theme, a drop-down (the owner's request, 17 Nov 2026) */}
          <div className="account-menu" ref={accountMenuRef}>
            <button className="account-btn" aria-haspopup="menu" aria-expanded={accountOpen} title="My account" onClick={() => setAccountOpen((o) => !o)}>
              <span className="avatar">{user.photo ? <img src={user.photo} alt="" /> : initials}</span><span className="account-who"><strong>{user.name}</strong><small>{user.role}</small></span><ChevronDown size={15} />
            </button>
            <div className="account-drop" role="menu" hidden={!accountOpen} onClick={() => setAccountOpen(false)}>
              <div className="account-drop-head"><span className="avatar">{user.photo ? <img src={user.photo} alt="" /> : initials}</span><div><strong>{user.name}</strong><small>{user.role}</small></div></div>
              <button className="menu-item" role="menuitem" title="Change my password" onClick={() => changePassword(false)}><KeyRound size={16} />Change my password</button>
              {isNative && <button className={'menu-item' + (pinSet ? ' text-ok' : '')} role="menuitem" title={pinSet ? 'Quick PIN is set for this device' : 'Set a quick PIN for this device'} onClick={manageDevicePin}><LockKeyhole size={16} />{pinSet ? 'Quick PIN is set for this device' : 'Set a quick PIN for this device'}</button>}{/* web: nothing is kept on the computer, so no device PIN */}
              {syncCfg?.key?.startsWith('u.') && <button className={'menu-item' + (me?.twoFactor ? ' text-ok' : '')} role="menuitem" title={me?.twoFactor ? 'Two-step sign-in is on' : 'Two-step sign-in'} onClick={() => setTwoStepOpen(true)}><ShieldCheck size={16} />{me?.twoFactor ? 'Two-step sign-in is on' : 'Two-step sign-in'}</button>}
              {here !== '/' && pages.some((x) => x.to === here) && <button className={'menu-item' + (nav.pins.includes(here) ? ' text-ok' : '')} role="menuitem" aria-pressed={nav.pins.includes(here)} title={`${nav.pins.includes(here) ? 'Unpin this page from' : 'Pin this page to'} the top of the menu (${showKey(keyOf('pin'))})`} onClick={() => togglePin(here)}><Pin size={16} />{nav.pins.includes(here) ? 'Unpin this page' : 'Pin this page'}</button>}
              <NavLink className="menu-item" role="menuitem" to="/device" title="This device and updates"><MonitorSmartphone size={16} />This device &amp; updates{counts.update > 0 && <span className="count">1</span>}</NavLink>
              <button className="menu-item" role="menuitem" title={`Keyboard and mouse (${showKey(keyOf('help'))})`} aria-label="Keyboard and mouse help" onClick={() => setHelp(true)}><Keyboard size={16} />Keyboard &amp; mouse</button>
              <button className="menu-item" role="menuitem" title="Sync now (F5)" onClick={() => syncNow()}><RefreshCw size={16} />Sync now</button>
              <button className="menu-item danger" role="menuitem" title="Log out" onClick={signOut}><LogOut size={16} />Log out</button>
            </div>
          </div>
          <WindowButtons />
        </header>
        <OfflineBanner />
        {pageMenu.node}
        {(() => {
          const content = (
            <main className="content" ref={contentRef} data-page={here} onContextMenu={openPageMenu}>
              <HubTabs groups={groups} here={here} />
              {!here.startsWith('/pos') && <PlanNotice />}
              {/* 2026-12 audit: an administrator can change everything, so two-step sign-in is suggested (once every 30 days) */}
              {here === '/' && user?.role === 'admin' && syncCfg?.key?.startsWith('u.') && me && !me.twoFactor && !tfLater && !navigator.webdriver && (
                <div className="notice info-notice row gap wrap" role="status"><span className="grow">Protect the pharmacy’s records: turn on two-step sign-in for your administrator account.</span>
                  <button type="button" className="btn sm primary" onClick={() => setTwoStepOpen(true)}>Turn it on</button>
                  <button type="button" className="btn sm ghost" onClick={() => { setTfLater(true); try { localStorage.setItem('rxpos-2fa-later', String(Date.now())); } catch { /* storage blocked */ } }}>Later</button></div>
              )}
              <LayoutSync />
              <ErrorBoundary page={here}><Suspense fallback={<PageSkeleton />}>
                <Routes>
                  {groups.flatMap((g) => g.items).map(([to, , , , , el]) => <Route key={to} path={to} element={el} />)}
                  <Route path="*" element={<NotForYou path={location.pathname} />} />
                </Routes>
                <PageShown key={here} to={here} />
              </Suspense></ErrorBoundary>
            </main>
          );
          return behaviour.tiling ? <div className="work-tiles">{content}<TilePane groups={groups} here={here} tile={behaviour.tile} /></div> : content;
        })()}
      </div>
      {/* phones: the bottom bar; computers: the floating Dock (This device → Extras), tucked away on the till and in Chat (its message box is at the bottom) until the mouse reaches the bottom edge */}
      <nav className={'bottom-nav' + (here.startsWith('/pos') || here === '/chat' ? ' dock-autohide' : '')} aria-label="Main" ref={dockRef}>
        {/* the pages this role may open (src/landing.ts) */}
        {tabs.left.map(([to, label]: any) => <NavLink key={to} to={to} end={to === '/'} onClick={() => markNav('tab')}>{(() => { const I = TAB_ICONS[to]; return <I size={20} />; })()}<span>{label}</span></NavLink>)}
        {tabs.sell && <NavLink to="/pos" className="fab" onClick={() => markNav('tab')}><span className="fab-icon"><ShoppingCart size={22} /></span><span>Sell</span></NavLink>}
        {tabs.right.map(([to, label]: any) => <NavLink key={to} to={to} onClick={() => markNav('tab')}>{(() => { const I = TAB_ICONS[to]; return <I size={20} />; })()}<span>{label}</span></NavLink>)}
        <button onClick={() => setMega(true)} aria-expanded={mega}><Menu size={20} /><span>More</span></button>
      </nav>
      <MegaMenu open={mega} onClose={() => setMega(false)} groups={menu} counts={counts} can={can} onFullMenu={() => setDrawer(true)} />
      <AiOmnibar open={palette} onClose={() => setPalette(false)} pages={pages} commands={[
        ...(can('pos.sell') ? [{ label: 'New sale', words: 'sell till pos', Icon: ShoppingCart, hint: showKey(keyOf('go:/pos')), go: () => navigate('/pos') }] : []),
        ...(can('stock.receive') ? [{ label: 'Receive stock', words: 'add stock delivery invoice purchase', Icon: PackagePlus, hint: showKey(keyOf('go:/add-stock')), go: () => navigate('/add-stock') }] : []),
        ...(can('customers') ? [{ label: 'Add a customer', words: 'new client patient', Icon: UserPlus, go: () => navigate('/customers', { state: { create: true } }) }] : []),
        ...(can('suppliers') ? [{ label: 'Add a supplier', words: 'new supplier', Icon: Truck, go: () => navigate('/suppliers', { state: { create: true } }) }] : []),
        ...(can('medicines.manage') ? [{ label: 'Add a medicine', words: 'new product drug', Icon: Pill, go: () => navigate('/medicines', { state: { create: true } }) }] : []),
        ...(can('finance') ? [{ label: 'Add an expense', words: 'new expense spend', Icon: Wallet, go: () => navigate('/expenses', { state: { create: true } }) }] : []),
        ...(features.notes !== false ? [{ label: 'New note page', words: 'note sop page notion write checklist', Icon: NotebookPen, go: () => navigate('/notes', { state: { create: true } }) }] : []),
        ...(features.notes !== false ? [{ label: 'New checklist from a template', words: 'template opening checklist sop handover', Icon: NotebookPen, go: () => navigate('/notes', { state: { template: 'opening' } }) }] : []),
        { label: nav.pins.includes(here) ? 'Unpin this page' : 'Pin this page', words: 'pin favourite menu', Icon: Pin, hint: showKey(keyOf('pin')), go: () => togglePin(here) },
        { label: 'Keyboard and mouse help', words: 'shortcuts keys help', Icon: Keyboard, hint: showKey(keyOf('help')), go: () => setHelp(true) },
        { label: 'Change keyboard shortcuts', words: 'keys remap keyboard settings', Icon: Keyboard, go: () => navigate('/device', { state: { tab: 'keyboard' } }) },
      ]} />
      {help && <KeysHelp onClose={() => setHelp(false)} pages={pages} />}
      <QuietParts>
        <Spotlight />
        <RefreshHost refresh={syncNow} />
        <HourlyReminder />
        <AlertWatcher />
        <MessageWatcher />
        {deskHere && <Suspense fallback={null}><DeskWatcher onCount={setDeskCount} /></Suspense>}
        <WeatherLogger />
        <PopupHost />
        <CallManager />
        <Suspense fallback={null}><WeeklyPopup /></Suspense>
        <AutoReorder />
        <EfrisQueue />
        <FirstDownload />
        <HistoryLoading />
        <UpdateHost />
        <WebOffline />
        <IdleCountdown />
        <DayNotes />
        <ProLookHost theme={theme} setTheme={setTheme} user={user} settings={db.settings} allowed={allowedThemes(db.license?.[0]?.branding)} />
      </QuietParts>
      {twoStepOpen && <Suspense fallback={null}><TwoStepModal onClose={() => setTwoStepOpen(false)} /></Suspense>}
      {library && <Suspense fallback={null}><AppLibrary groups={groups} counts={counts} pins={nav.pins} recent={nav.recent} onClose={() => setLibrary(false)} /></Suspense>}
    </div>
  );
}

// 1.18.0 Tiling: the pages that make sense beside another (lists and look-ups; never the till, which owns the keys)
const TILEABLE = ['/sales', '/inventory', '/expiry', '/medicines', '/stock-card', '/customers', '/prescriptions', '/chat', '/reminders', '/calendar', '/notes', '/drug-info', '/weekly', '/reports', '/purchases', '/debtors', '/cash-book'];

/** A second page tiled beside the one in use (wide screens; Control Centre → Tiling). Its links still open in the main tile. */
function TilePane({ groups, here, tile }: any) {
  const items = groups.flatMap((g: any) => g.items).filter(([to]: any) => TILEABLE.includes(to) && to !== here);
  const pick = items.find(([to]: any) => to === tile) || items[0];
  if (!pick) return null;
  const [to, label, Icon, , , el] = pick;
  return (
    <aside className="tile-pane" aria-label={`Tiled: ${label}`}>
      <div className="tile-head">
        <Icon size={16} aria-hidden="true" />
        <select aria-label="Page in this tile" value={to} onChange={(e) => saveBehaviour({ tile: e.target.value })}>
          {items.map(([t, l]: any) => <option key={t} value={t}>{l}</option>)}
        </select>
        <button type="button" className="icon-btn" aria-label="Close the tile" title="Close the tile" onClick={() => saveBehaviour({ tiling: false })}><X size={16} /></button>
      </div>
      <div className="tile-body content">
        <ErrorBoundary page={to}><Suspense fallback={<PageSkeleton />}>
          <Routes location={{ pathname: to, search: '', hash: '', state: null, key: 'tile' }}>
            <Route path={to} element={el} />
          </Routes>
        </Suspense></ErrorBoundary>
      </div>
    </aside>
  );
}

/** Web version (online only): without internet nothing can be saved, so the screen says so and waits for the
 * connection. Changes already made go up as soon as it's back. The Windows and Android apps keep working offline. */
function WebOffline() {
  const online = useOnline();
  // 1.34: a connection that drops for a moment (Wi-Fi switching, a phone changing masts) doesn't cover the screen:
  // it shows after 4 s without internet
  const [long, setLong] = useState(false);
  useEffect(() => { if (online) { setLong(false); return undefined; } const t = setTimeout(() => setLong(true), 4000); return () => clearTimeout(t); }, [online]);
  if (!isWeb || online || !long) return null;
  return (
    <div className="modal-bg web-offline" role="alertdialog" aria-modal="true" aria-labelledby="web-offline-title">
      <div className="modal dialog">
        <div className="dialog-icon danger"><WifiOff size={24} /></div>
        <h3 id="web-offline-title">No internet connection</h3>
        <p className="muted">The web version of RxPOS works online only and keeps nothing on this computer, so it waits here until the connection is back. Anything you already did goes up as soon as it reconnects.</p>
        <p className="muted small">To keep selling without internet, use the RxPOS Windows or Android app.</p>
        <div className="row gap justify-center"><span className="spinner sm" /><span className="small">Waiting for the connection…</span></div>
      </div>
    </div>
  );
}

/** Self-updates: start checking, show a small "update ready" pill, and say once that RxPOS was updated */
function UpdateHost() {
  const [u, setU] = useState({ status: 'current' });
  useEffect(() => { startUpdates(); if (justUpdated()) toast(`RxPOS updated (${LABEL})`, 'info'); return onUpdate(setU); }, []);
  if (u.status !== 'ready') return null;
  return <button className="update-pill" onClick={applyUpdate} title="It also switches by itself when nothing is in progress"><RefreshCw size={14} />New version ready · Update</button>;
}

/** The first sign-in on a device downloads the whole pharmacy: show progress instead of empty pages */
function FirstDownload() {
  const { db } = useStore();
  const { syncStatus } = useSyncState();
  // stage 2 of the faster sync: once the core (medicines, stock, clients, staff) is in, the app is ready to use
  if (!(syncStatus.first && syncStatus.state === 'syncing') || syncStatus.history || db.products.length > 50) return null;
  return (
    <div className="first-sync">
      <div className="spinner" />
      {/* 1.34: the web version opens the pharmacy live from the cloud each visit; the apps set it up once */}
      <h3>{isWeb ? 'Opening' : 'Setting up'} {db.settings.name !== 'My Pharmacy' ? db.settings.name : 'your pharmacy'}{isWeb ? ' live from the cloud…' : ' on this device…'}</h3>
      <p className="muted">{syncStatus.progress || (isWeb ? 'Medicines, stock and staff first: the till is ready in a moment.' : 'Downloading medicines, stock and staff. This happens only once.')}</p>
    </div>
  );
}

/** While a full download brings the older records (stage 2 of the faster sync): say that reports may still grow */
function HistoryLoading() {
  const { syncStatus } = useSyncState();
  // stage 4: a device keeping recent history waits for the cloud's brought-forward figures (needs the internet)
  if (syncStatus.balancesPending) return <div className="history-loading" role="status">Older balances are still coming from the cloud: stock, debts and cash shown may be incomplete until this device is online</div>;
  if (!(syncStatus.history && syncStatus.state === 'syncing')) return null;
  // 1.34: the web version is ready once the core is in and the rest arrives quietly: no "downloading" banner there
  // (the element stays, hidden, so checks can tell the app is ready)
  if (isWeb) return <div className="history-loading" hidden />;
  return <div className="history-loading" role="status">{syncStatus.progress || 'Downloading older records…'} · sales history and reports fill in as they arrive; selling and stock are ready</div>;
}

/** Fade out the splash screen (index.html) once RxPOS is ready, after its short intro animation. */
function useHideSplash() {
  useEffect(() => {
    const s = document.getElementById('splash');
    if (!s) return;
    const wait = Math.max(0, 900 - performance.now());
    const t = setTimeout(() => { s.classList.add('done'); setTimeout(() => s.remove(), 400); }, wait);
    return () => clearTimeout(t);
  }, []);
}

function Gate() {
  const { user } = useStore();
  const location = useLocation();
  // The owner console is web-only and works without signing in to a pharmacy (it has its own owner key)
  // tests/v85-look.mjs: the error page on purpose (only with this tab's test flag set)
  if (location.pathname === '/__crash' && sessionStorage.getItem('rxpos-test-crash') === '1') throw new Error('A test crash');
  if (location.pathname === '/owner' && isWeb) return <Suspense fallback={<PageSkeleton />}><OwnerConsole /></Suspense>;
  // the public front page of rxposug.com for someone not signed in (src/pages/Welcome.tsx); Sign in opens the sign-in.
  // Its home is the website (website/, served at rxposug.com/ since 3 Dec 2026): the app at rxposug.com/?app sends a
  // visitor on its home (#/) there; the other site pages (#/learn/…) stay here.
  if (!user && location.pathname === '/' && siteHomeIsWebsite()) { window.location.replace('/'); return null; }
  if (!user && (location.pathname === '/' || location.pathname.startsWith('/learn')) && showsWelcome()) return <Suspense fallback={null}><Welcome page={location.pathname.startsWith('/learn') ? location.pathname.slice(7) || 'features' : ''} onSignIn={() => { window.location.hash = '#/sign-in'; window.scrollTo(0, 0); }} /></Suspense>;
  return <>{user ? <Shell /> : <><WindowButtons corner /><Auth /></>}{canFullScreen && isMainWindow() && <Suspense fallback={null}><ExitScreen /></Suspense>}</>;
}

// The + beside a menu group: its most common "new …" (the sidebar groups from the owner's references, 2026-11-15)
const QUICK_ADD: Record<string, any> = {
  Sell: ['New sale', '/pos', 'pos.sell'],
  People: ['Add a customer', '/customers', 'customers', { create: true }],
  Stock: ['Receive stock', '/add-stock', 'stock.receive'],
  Money: ['Add an expense', '/expenses', 'finance', { create: true }],
};

/** Whose sign-in pass this is (the person it was issued to); '' for a pharmacy key */
export const passOwner = (key: any) => { try { return String(key || '').startsWith('u.') ? JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || '' : ''; } catch { return ''; } };

export default function App() {
  useHideSplash();
  return <HashRouter><Gate /></HashRouter>;
}
