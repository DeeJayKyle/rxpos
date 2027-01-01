import { miniSize } from '../minicount.ts';
import { branchesFor } from '../branchrights.ts';
import { RoleMenu } from '../components/RoleMenu.tsx';
import { LowStockSms } from '../components/LowStockSms.tsx';
import { deskSince, withDesk } from '../cashierdesk.ts';
import { LARGE_CASH } from '../entrychecks.ts';
import { extra } from '../extra.tsx';
import { CLEARANCE_DEFAULT } from '../clearance.ts';
import { LOSS_LIMIT, LOSS_DAY_LIMIT, DELIVERY_GAP_DAYS } from '../stockcontrol.ts';
import refreshScript from '../sheets/rxpos-refresh.gs?raw';
import { useEffect, useState, useRef } from 'react';
import { Store, Printer, MessageSquareText, Cloud, DatabaseBackup, Sheet, Copy, CheckCircle2, XCircle, Smartphone, CreditCard, Plus, Trash2, RotateCcw, BellRing, LogOut, MapPin, Search, Thermometer, RefreshCw, ReceiptText } from 'lucide-react';
import { useStore, useSyncState, uid, audit, downloadFile, toCSV, today, defaultSettings, DEFAULT_PAYMENT_METHODS } from '../store.tsx';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, Banknote, Bike, Printer as PrinterIcon, ScanBarcode, Repeat, Clock, MonitorSmartphone, Palette, UserCog, Gift, PanelLeft } from 'lucide-react';
import { SettingsSearch, SettingsGroup, SettingsRow, ToggleRow, DangerZone, useFindSetting } from '../components/SettingsKit.tsx';
import { ask, toast } from '../feedback.tsx';
import { Help, HELP, smallPicture } from '../forms.tsx';
import { categoryOf, categoryOptions } from '../tax.ts';
import { pharmacyLogo } from '../logo.tsx';
import { uploadAttachment } from '../attach.tsx';
import { cloudConfig, daySummary, monthReport, dailyStockLink, efrisStatus, efrisTest } from '../cloud.ts';
import { searchPlaces, DEFAULT_PLACE, storageLimits } from '../weather.ts';
import { isWeb, platformName } from '../platform.ts';
import { pharmacyDefaults, validatePharmacyDefaults } from '../pharmacy-settings.ts';
import { Updates } from './Device.tsx';
import ReportEmails from './ReportEmails.tsx';
import { showDateTime } from '../showdate.ts';
import { IDLE_SIGNOUT_CHOICES, idleSignOutMinutes } from '../idlesignout.ts';
import { MENU_PAGES, ALWAYS_IN_MENU } from '../menupages.ts';

const PlanCard = extra(() => import('../components/PlanCard.tsx'));

export default function Settings() {
  const { syncStatus } = useSyncState();
  const { db, update, saveSettings, user, syncCfg, syncNow, branchId, setBranchId, can, features, sharedSettings, pharmacyOverrides, resetPharmacyOverrides } = useStore();
  const location: any = useLocation();
  const navigate = useNavigate();
  const wide = () => typeof innerWidth === 'number' && innerWidth >= 900;
  // phones open on the list of settings; a PC shows the list beside the first section
  const [tab, setTabRaw] = useState(() => (location.state?.tab === 'danger' ? 'backup' : location.state?.tab) || (wide() ? 'general' : null));
  const setTab = (t: any) => { setTabRaw(t); if (!wide()) scrollTo(0, 0); };
  useEffect(() => { if (location.state?.tab) setTabRaw(location.state.tab === 'danger' ? 'backup' : location.state.tab); }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useFindSetting(true);
  const [s, setS] = useState(db.settings);
  const settingsBaseline = useRef(db.settings);
  useEffect(() => {
    const old = settingsBaseline.current;
    setS((draft: any) => ({ ...db.settings, ...Object.fromEntries(Object.entries(draft).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(old[k]))) }));
    settingsBaseline.current = db.settings;
  }, [db.settings]);
  const [cfg, setCfg] = useState<any>(null);
  const [placeQ, setPlaceQ] = useState('');
  const [places, setPlaces] = useState<any>(null);

  useEffect(() => { if (syncCfg.url && syncCfg.key) cloudConfig(syncCfg).then(setCfg).catch((e) => setCfg({ error: e.message })); }, [syncCfg.url, syncCfg.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const submitSettings = async (e: any) => {
    e?.preventDefault();
    const num = (k: any, d = 0) => (s[k] === '' || s[k] == null ? d : Number(s[k]) || 0);
    const next = { ...s, taxRate: num('taxRate'), decimals: num('decimals'), retailMarkup: num('retailMarkup', 50), wholesaleMarkup: num('wholesaleMarkup', 25), priceRound: num('priceRound'), minMargin: num('minMargin', 20),
      expiryWarnDays: num('expiryWarnDays', 90), paperWidth: num('paperWidth', 80), leadDays: num('leadDays', 7), coverDays: num('coverDays', 30), deadDays: num('deadDays', 90),
      idleMinutes: num('idleMinutes', 0), quietFrom: num('quietFrom', 21), quietTo: num('quietTo', 7),
      ...(s.idleSignOut != null && s.idleSignOut !== '' ? { idleSignOut: Number(s.idleSignOut) } : {}) };
    try {
      await saveSettings(tab === 'general' ? { ...db.settings, ...validatePharmacyDefaults(next) } : next);
      if (tab !== 'general') await update((d: any) => audit(d, user, 'Settings changed', tab, branchId));
      toast(tab === 'general' ? 'Saved on this device only.' : 'Settings saved. Shared preferences sync to other devices.');
    } catch (e: any) { toast(e.message, 'error'); }
  };

  // D3: a (?) beside the tricky ones, with one sentence on what it does
  const HELP_OF: Record<string, any> = { taxRate: HELP.tax, wholesaleMarkup: HELP.wholesale, retailMarkup: HELP.markup, expiryWarnDays: HELP.expiryWarn };
  const field = (k: any, label: any, type = 'text', extra: Record<string, any> = {}) => (
    <label className="field"><span>{label}{HELP_OF[k] && <Help text={HELP_OF[k]} />}</span><input type={type} step="any" value={s[k] ?? ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} {...extra} /></label>
  );
  const Status = ({ ok, children }: any) => <div className={'status-line ' + (ok ? 'ok' : 'off')}>{ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}{children}</div>;
  const findPlace = async (e: any) => { e.preventDefault(); if (!placeQ.trim()) return; try { setPlaces(await searchPlaces(placeQ.trim())); } catch { toast('Could not search places. Check the internet.', 'error'); } };
  const lim = storageLimits(s);

  // a quick switch saves at once, for every device (like Save on its section)
  const quick = async (k: any, v: any) => {
    try {
      await saveSettings({ ...db.settings, [k]: v }); setS((x: any) => ({ ...x, [k]: v }));
      await update((d: any) => audit(d, user, 'Settings changed', `${k}: ${v ? 'on' : 'off'}`, branchId));
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const setDesk = async (b: any, on: boolean) => {
    if (!(await ask(on ? { title: `Switch the cashier desk on at ${b.name}?`, message: 'Only roles with "Accept payments" (Users & Roles) can then charge a sale there: cashiers, managers and administrators to begin with. Everyone else sends the sale to the cashier with a token.', confirmText: 'Switch on' }
      : { title: `Switch the cashier desk off at ${b.name}?`, message: 'Everyone who sells takes payments again. Tokens still waiting to be paid can no longer be opened.', confirmText: 'Switch off' }))) return;
    const next = withDesk(db.settings, b.id, on);
    try {
      await saveSettings(next); setS((x: any) => ({ ...x, cashierDesk: next.cashierDesk }));
      await update((d: any) => audit(d, user, 'Settings changed', `Cashier desk at ${b.name}: ${on ? 'on' : 'off'}`, b.id));
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const restoreDefaults = async () => {
    const keep = Object.fromEntries([...Object.keys(pharmacyDefaults()), 'adminWhatsApp', 'weatherPlace', 'cashierDesk'].map((k) => [k, db.settings[k]]));
    const next = { ...defaultSettings(), ...keep };
    await saveSettings(next); setS(next);
    await update((d: any) => audit(d, user, 'Settings restored to defaults', '', branchId));
    toast('Default settings restored');
  };
  // three headings (29 Dec 2026, approved); a row with a path opens that page
  const groups: any[] = [
    ['Pharmacy', [['general', 'Pharmacy', 'Name, contacts, tax and markups', Store], ['payments', 'Payment methods', 'Cash, mobile money, card and insurance at the till', CreditCard],
      ['receipts', 'Receipts & stock', 'Printing, packs, expiry warnings and reordering', PrinterIcon], ['messages', 'Messages & recovery', 'Reminder texts, password recovery, client details', MessageSquareText],
      ['alerts', 'Alerts & storage', 'Daily summary, report emails, reminders, weather, storage limits', BellRing], ['/loyalty', 'Loyalty & vouchers', 'Points clients earn and spend, vouchers', Gift]]],
    ['Staff and devices', [...(can('users.manage') ? [['/users', 'Users & roles', 'Staff accounts and permissions', UserCog]] : []), ['menu', 'Menu', 'Which pages the side menu shows', PanelLeft],
      ['/appearance', 'Appearance', 'Colours, text size, menus, dates', Palette], ['/device', 'This device', 'Sounds, printer, keyboard, updates', MonitorSmartphone]]],
    ['Data and online', [['online', 'Online & Mobile Money', 'Cloud sync, Mobile Money and SMS', Cloud], ['backup', 'Data & backup', 'Updates, backups and the daily stock sheet', DatabaseBackup]]],
  ];
  const section = groups.flatMap(([, rows]) => rows).find(([k]) => k === tab);
  const SecIcon = section?.[3];
  return (
    <div className={'page settings-page' + (tab ? ' has-section' : '')}>
      <div className="page-head"><div><h1>Settings</h1><div className="sub">{db.settings.name} · shared by every device (per-device options are in This device)</div></div></div>
      <div className="settings-layout">
        <aside className="settings-side" aria-label="Settings sections">
          <SettingsSearch can={can} />
          <SettingsGroup label="Quick switches">
            <ToggleRow icon={Printer} label="Print receipts automatically" desc="After each sale" checked={!!db.settings.autoPrint} onChange={(v: any) => quick('autoPrint', v)} />
            <ToggleRow icon={ScanBarcode} label="Blind cash-up" desc="Count the cash before seeing the total" checked={!!db.settings.blindCashUp} onChange={(v: any) => quick('blindCashUp', v)} />
            <ToggleRow icon={Repeat} label="Suggest reorder levels" desc="Checked every week; you approve the changes" checked={db.settings.autoReorder !== false} onChange={(v: any) => quick('autoReorder', v)} />
            {features.cashierDesk && can('settings.manage') && db.branches.map((b: any) => <ToggleRow key={b.id} icon={Banknote} label={db.branches.length > 1 ? `Cashier desk: ${b.name}` : 'Cashier desk'} desc="Dispensers send sales to the cashier, who takes the payment" checked={!!deskSince(db.settings, b.id)} onChange={(v: any) => setDesk(b, v)} />)}
            {can('settings.manage') && <ToggleRow icon={Bike} label="Home deliveries" desc="Address, rider, fee and what is still to be paid" checked={db.settings.homeDeliveries === true} onChange={(v: any) => quick('homeDeliveries', v)} />}
            {features.hourly !== false && <ToggleRow icon={Clock} label="Hourly reminder" desc="Time and today's to-dos" checked={db.settings.hourlyChime !== false} onChange={(v: any) => quick('hourlyChime', v)} />}
          </SettingsGroup>
          {groups.map(([label, rows]) => (
            <SettingsGroup key={label} label={label}>
              {rows.map(([k, name, desc, Icon]: any) => k[0] === '/' ? <SettingsRow key={k} tab={false} icon={Icon} label={name} desc={desc} onClick={() => navigate(k)} /> : <SettingsRow key={k} icon={Icon} label={name} desc={desc} active={tab === k} onClick={() => setTab(k)} />)}
            </SettingsGroup>
          ))}
        </aside>
        <div className="settings-main">
          {section && <button data-act="plain" type="button" className="btn ghost sm settings-back" onClick={() => setTab(null)}><ChevronLeft size={16} />All settings</button>}
          {section && <div className="settings-section-head"><span className="settings-icon big"><SecIcon size={20} /></span><div><h2>{section[1]}</h2><small className="muted">{section[2]}</small></div></div>}

      {tab === 'general' && can('settings.manage') && (
        // E6: the pharmacy's own logo, for every device: the menu, sign-in, receipts, invoices, the customer display
        <div className="card logo-card">
          <h3><Store size={18} />Pharmacy logo</h3>
          <div className="row gap wrap">
            {pharmacyLogo(db) ? <img className="logo-preview" src={pharmacyLogo(db)} alt="The pharmacy's logo" /> : <span className="logo-preview none muted small">No logo yet</span>}
            <label data-act="file" className="btn ghost">{db.settings.logo ? 'Change logo' : 'Upload a logo'}
              <input type="file" accept="image/*" hidden aria-label="Pharmacy logo" onChange={async (e) => {
                const f = e.target.files?.[0]; if (!f) return;
                try { const small = await smallPicture(f, 512); const up = await uploadAttachment(syncCfg, small, 'logo.' + small.name.split('.').pop()); await quick('logo', up.path); toast('Logo saved for every device', 'success', { sync: true }); }
                catch (err: any) { toast(err.message || 'The logo could not be saved', 'error'); }
              }} /></label>
            {db.settings.logo && <button data-act="stop" type="button" className="btn ghost" onClick={() => quick('logo', '')}>Remove</button>}
          </div>
          <small className="muted">Shown on the sign-in page, at the top of the menu, on receipts and invoices and on the customer display. {db.license?.[0]?.branding?.logo ? 'Your RxPOS provider has set a logo too: theirs is shown.' : ''}</small>
        </div>
      )}
      {tab === 'general' && (
        <form className="card" onSubmit={submitSettings}>
          <h3><Store size={18} />Pharmacy details · this device</h3>
          <p className="muted small">Owner sets the shared defaults for every device. Edits here override them only on this device until you reset them. {isWeb && 'In the web version, overrides last for this browser tab’s session.'}</p>
          <p className="muted small">{Object.keys(pharmacyOverrides).length} local override(s) · Owner pharmacy name: {sharedSettings.name}</p>
          <div className="form-grid">
            {field('name', 'Pharmacy name (shown on receipts)')}
            {field('phone', 'Phone')}
            {field('address', 'Address')}
            {field('license', 'NDA licence / registration no.')}
            {field('tin', 'TIN')}
            {field('currency', 'Currency (e.g. UGX, KES, $)')}
            {field('decimals', 'Decimal places', 'number')}
            {field('taxRate', 'VAT standard rate (%)', 'number')}
            <label className="field"><span>VAT category of medicines not yet classified<Help text={HELP.defaultTax} /></span>
              <select value={categoryOf(null, s)} onChange={(e) => setS({ ...s, defaultTaxCategory: e.target.value })}>
                {categoryOptions(s.taxRate).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select></label>
            {field('retailMarkup', 'Default retail markup (%)', 'number')}
            {field('wholesaleMarkup', 'Default wholesale markup (%)', 'number')}
            {field('minMargin', 'Target margin (%): lower margins are flagged', 'number')}
            <label className="field"><span>Round worked-out prices</span>
              <select value={String(s.priceRound || 0)} onChange={(e) => setS({ ...s, priceRound: Number(e.target.value) })}>
                <option value="0">To the nearest unit</option>
                {[10, 50, 100, 500].map((n) => <option key={n} value={n}>Up to the next {n}</option>)}
              </select>
            </label>
            <label className="field check"><input type="checkbox" disabled={!(Number(s.priceRound) > 1)} checked={!!s.roundTyped && Number(s.priceRound) > 1} onChange={(e) => setS({ ...s, roundTyped: e.target.checked })} /><span>Also round the prices people type, to the nearest {Number(s.priceRound) > 1 ? s.priceRound : '50 or 100'}{Number(s.priceRound) > 1 ? '' : ' (choose a rounding first)'}</span></label>
            <label className="field"><span>Non-cash sales go to</span>
              <select value={s.nonCashBankId || 'cash-drawer'} onChange={(e) => setS({ ...s, nonCashBankId: e.target.value })}>{db.banks.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            </label>
            {db.branches.length > 1 && features.branches !== false && (
              <label className="field"><span>This device works as branch</span>
                <select value={branchId} onChange={(e) => { setBranchId(e.target.value); toast('Branch changed for this device'); }}>{branchesFor(db.users.find((u: any) => u.id === user.id), db.branches).map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              </label>
            )}
          </div>
          <p className="muted small">Branches, features and administrator accounts are managed by your RxPOS provider.</p>
          <div className="form-actions"><button data-act="go" type="button" className="btn ghost" onClick={() => { try { resetPharmacyOverrides(); setS({ ...db.settings, ...pharmacyDefaults(sharedSettings) }); toast('Owner defaults restored on this device.'); } catch (e: any) { toast(e.message, 'error'); } }} disabled={!Object.keys(pharmacyOverrides).length}><RotateCcw size={16} />Use Owner defaults</button><button data-act="go" className="btn primary">Save for this device</button></div>
        </form>
      )}

      {tab === 'receipts' && (
        <form className="card" onSubmit={submitSettings}>
          <h3><Printer size={18} />Receipts, expiry & reordering</h3>
          <div className="form-grid">
            {/* 1.22.0: the Brand colour theme (the theme menu in the top bar) takes this colour on every device */}
            <label className="field"><span>Brand colour (the Brand colour theme)</span><input type="color" value={/^#[0-9a-f]{6}$/i.test(s.brandColor || '') ? s.brandColor : '#16a34a'} onChange={(e) => setS({ ...s, brandColor: e.target.value })} /></label>
            <label className="field"><span>Receipt printer paper</span>
              <select value={s.paperWidth || 80} onChange={(e) => setS({ ...s, paperWidth: Number(e.target.value) })}><option value={80}>80 mm thermal</option><option value={58}>58 mm thermal</option><option value={210}>A4 / normal printer</option></select>
            </label>
            <label className="field check"><input type="checkbox" checked={!!s.autoPrint} onChange={(e) => setS({ ...s, autoPrint: e.target.checked })} /><span>Print the receipt automatically after each sale</span></label>
            <label className="field check"><input type="checkbox" checked={!!s.blindCashUp} onChange={(e) => setS({ ...s, blindCashUp: e.target.checked })} /><span>Blind cash-up: staff count the cash before they see what the drawer should hold<Help text={HELP.blind} /></span></label>
            <label className="field"><span>Refunds above this need a manager (0 = never)<Help text={HELP.refundApprove} /></span>
              <input type="number" min="0" step="1000" value={s.refundApproveAbove ?? 100000} onChange={(e) => setS({ ...s, refundApproveAbove: Math.max(0, Number(e.target.value) || 0) })} /></label>
            {/* 2026-12 audit (src/entrychecks.ts) */}
            <label className="field"><span>Ask before a cash sale of this much or more (0 = never)</span>
              <input type="number" min="0" step="100000" value={s.cashConfirmAbove ?? LARGE_CASH} onChange={(e) => setS({ ...s, cashConfirmAbove: Math.max(0, Number(e.target.value) || 0) })} /></label>
            <label className="field"><span>Most cash a drawer should hold; above it, a reminder to move some to the safe (0 = never)</span>
              <input type="number" min="0" step="50000" value={s.drawerLimit ?? 0} onChange={(e) => setS({ ...s, drawerLimit: Math.max(0, Number(e.target.value) || 0) })} /></label>
            <label className="field check"><input type="checkbox" checked={!!s.cashRequired} onChange={(e) => setS({ ...s, cashRequired: e.target.checked })} /><span>Cash sales: the amount the customer gave must be typed</span></label>
            {/* stock review (27 Nov 2026, src/stockcontrol.ts) */}
            <h4 className="full">Stock controls</h4>
            <label className="field"><span>One stock change losing more than this needs a manager, and the owner is told (0 = never)</span>
              <input type="number" min="0" step="1000" value={s.stockLossLimit ?? LOSS_LIMIT} onChange={(e) => setS({ ...s, stockLossLimit: Math.max(0, Number(e.target.value) || 0) })} /></label>
            <label className="field"><span>Tell the owner when a day's stock losses by hand pass (0 = never)</span>
              <input type="number" min="0" step="10000" value={s.stockLossDayLimit ?? LOSS_DAY_LIMIT} onChange={(e) => setS({ ...s, stockLossDayLimit: Math.max(0, Number(e.target.value) || 0) })} /></label>
            <label className="field"><span>Medicines in the daily mini stock count (0 = off)</span>
              <input type="number" min="0" max="50" value={s.miniCount ?? miniSize(s)} onChange={(e) => setS({ ...s, miniCount: e.target.value })} /></label>
            {/* 23 Dec 2026 (src/clearance.ts): the till suggests a discount on short-dated stock; it never changes a price by itself */}
            <label className="field check full"><input type="checkbox" checked={!!s.clearance?.on} onChange={(e) => setS({ ...s, clearance: { ...CLEARANCE_DEFAULT, ...s.clearance, on: e.target.checked } })} /><span>Suggest a discount at the till on stock that expires soon. The cashier taps the offer to give it; no price changes by itself</span></label>
            {s.clearance?.on && <>
              <label className="field"><span>Offer it when the stock expires within (days)</span>
                <input type="number" min="1" max="365" value={s.clearance.days ?? CLEARANCE_DEFAULT.days} onChange={(e) => setS({ ...s, clearance: { ...s.clearance, days: e.target.value === '' ? '' : Number(e.target.value) } })} /></label>
              <label className="field"><span>Discount to suggest, % (never below cost)</span>
                <input type="number" min="1" max="90" value={s.clearance.pct ?? CLEARANCE_DEFAULT.pct} onChange={(e) => setS({ ...s, clearance: { ...s.clearance, pct: e.target.value === '' ? '' : Number(e.target.value) } })} /></label>
              <label className="field check full"><input type="checkbox" checked={!!s.clearance.cashiers} onChange={(e) => setS({ ...s, clearance: { ...s.clearance, cashiers: e.target.checked } })} /><span>Every cashier may give this offer (otherwise a manager's PIN is asked from anyone who may not change prices)</span></label>
            </>}
            <label className="field"><span>Remind when no delivery is recorded for this many days (0 = never)</span>
              <input type="number" min="0" step="1" value={s.deliveryGapDays ?? DELIVERY_GAP_DAYS} onChange={(e) => setS({ ...s, deliveryGapDays: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></label>
            <label className="field"><span>Staff commission on their sales, % (0 = none; Reports → By staff)</span>
              <input type="number" min="0" max="50" step="0.5" value={s.commissionPct ?? 0} onChange={(e) => setS({ ...s, commissionPct: Math.min(50, Math.max(0, Number(e.target.value) || 0)) })} /></label>
            <label className="field"><span>Weekly order day (a reminder on the dashboard to draft the orders)</span>
              <select value={s.orderDay ?? ''} onChange={(e) => setS({ ...s, orderDay: e.target.value === '' ? '' : Number(e.target.value) })}>
                <option value="">No weekly reminder</option>
                {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select></label>
            {field('receiptFooter', 'Receipt footer message')}
            <label className="field"><span>Receipt style (the receipt on screen and printed from the browser)</span>
              <select value={s.receiptStyle || 'classic'} onChange={(e) => setS({ ...s, receiptStyle: e.target.value })}><option value="classic">Classic (typewriter letters)</option><option value="modern">Modern (as RxPos Pro: clean letters, bold total)</option><option value="compact">Compact (smaller, saves paper)</option></select>
            </label>
            <label className="field"><span>Add Stock receives medicines with packs in</span>
              <select value={s.receiveUnit || 'pack'} onChange={(e) => setS({ ...s, receiveUnit: e.target.value })}><option value="pack">Packs (the largest pack, e.g. boxes)</option><option value="unit">Single units</option></select>
            </label>
            <label className="field"><span>Retail till sells in</span>
              <select value={s.sellUnitRetail || 'unit'} onChange={(e) => setS({ ...s, sellUnitRetail: e.target.value })}><option value="unit">Single units (tablets, bottles…)</option><option value="pack">Packs</option></select>
            </label>
            <label className="field"><span>Wholesale till sells in</span>
              <select value={s.sellUnitWholesale || 'pack'} onChange={(e) => setS({ ...s, sellUnitWholesale: e.target.value })}><option value="pack">Packs (the largest pack)</option><option value="unit">Single units</option></select>
            </label>
            <p className="muted small full">Stock is always counted in single units. A medicine's packs are set in Medicine List → Packs; each line in Add Stock or at the till can still be switched between packs and units.</p>
            {field('expiryWarnDays', 'Warn about expiry (days before)', 'number')}
            <label className="field check"><input type="checkbox" checked={s.autoReorder !== false} onChange={(e) => setS({ ...s, autoReorder: e.target.checked })} /><span>Suggest new reorder levels every week from sales (someone approves them on the Reorder page)</span></label>
          </div>
          <details className="advanced">
            <summary>Advanced reordering</summary>
            <div className="form-grid">
              {field('leadDays', 'Supplier lead time (days)', 'number')}
              {field('coverDays', 'Reorder enough stock for (days)', 'number')}
              {field('deadDays', 'Dead stock after no sales for (days)', 'number')}
              {field('autoReorderDays', 'Use sales from the last (days)', 'number', { placeholder: '30' })}
              {field('safetyDays', 'Safety stock (extra days of sales)', 'number', { placeholder: '7' })}
            </div>
          </details>
          <p className="muted small">Tip: in the print dialog choose your thermal printer, set margins to “None” and scale to 100%. For silent printing on the desktop app, set the thermal printer as the Windows default printer.</p>
          <div className="form-actions"><button data-act="go" className="btn primary">Save</button></div>
        </form>
      )}

      {tab === 'messages' && (
        <form className="card" onSubmit={submitSettings}>
          <h3><MessageSquareText size={18} />Reminder messages (WhatsApp & SMS)</h3>
          <p className="muted small">Placeholders: {'{name} {pharmacy} {medicine} {date} {amount}'}. Keep SMS under 160 characters to pay for one message.</p>
          <label className="field full"><span>Refill reminder</span><textarea rows={3} value={s.smsRefill || ''} onChange={(e) => setS({ ...s, smsRefill: e.target.value })} /><small className="muted">{(s.smsRefill || '').length} characters</small></label>
          <label className="field full"><span>Payment reminder</span><textarea rows={3} value={s.smsDebt || ''} onChange={(e) => setS({ ...s, smsDebt: e.target.value })} /><small className="muted">{(s.smsDebt || '').length} characters</small></label>
          <h3 className="mt-4">Password recovery & client details</h3>
          <div className="form-grid">
            <label className="field"><span>Administrator's WhatsApp (staff who forget their password message this number)</span><input inputMode="tel" placeholder="07XX XXX XXX" value={s.adminWhatsApp || ''} onChange={(e) => setS({ ...s, adminWhatsApp: e.target.value })} /></label>
            <label className="field"><span>Client details at the POS</span>
              <select value={s.clientCapture || 'optional'} onChange={(e) => setS({ ...s, clientCapture: e.target.value })}>
                <option value="off">Off: walk-in sales only</option>
                <option value="optional">Optional: cashier may add/choose a client</option>
                <option value="required">Required: every sale needs a client</option>
              </select></label>
          </div>
          <div className="form-actions"><button data-act="go" className="btn primary">Save</button></div>
        </form>
      )}

      {tab === 'alerts' && (
        <form className="card" onSubmit={submitSettings} data-setting="idle-signout">
          <h3><LogOut size={18} />Idle sign-out</h3>
          <div className="form-grid">
            <label className="field"><span>Sign the person out when nobody uses the till</span>
              <select value={String(idleSignOutMinutes(s))} onChange={(e) => setS({ ...s, idleSignOut: Number(e.target.value) })}>
                {IDLE_SIGNOUT_CHOICES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
              </select>
            </label>
          </div>
          <p className="muted small">For every device of the pharmacy, so a shared till does not stay signed in as the last person. It never signs out during a sale or while a window is open; it waits until that is done. The next person signs in with their own password or quick PIN. Shifts stay open and held sales stay saved. Off: nobody is signed out by themselves.</p>
          <div className="form-actions"><button data-act="go" className="btn primary">Save</button></div>
        </form>
      )}
      {tab === 'menu' && <MenuSettings s={s} setS={setS} onSave={submitSettings} features={features} />}
      {tab === 'alerts' && <DailySummary s={s} setS={setS} onSave={submitSettings} />}
      {tab === 'alerts' && <LowStockSms onSaved={(lowSms: any) => setS((x: any) => ({ ...x, lowSms }))} />}
      {tab === 'alerts' && <ReportEmails />}
      {tab === 'alerts' && (
        <form className="card" onSubmit={submitSettings}>
          <h3><BellRing size={18} />Idle promotions & reminders</h3>
          <div className="form-grid">
            {features.promos !== false && <label className="field"><span>Show product promotions after the app is idle for (minutes, 0 = never)</span><input type="number" min="0" step="0.5" value={s.idleMinutes ?? 0} onChange={(e) => setS({ ...s, idleMinutes: e.target.value })} /></label>}
            {features.hourly !== false && <>
              <label className="field check"><input type="checkbox" checked={s.hourlyChime !== false} onChange={(e) => setS({ ...s, hourlyChime: e.target.checked })} /><span>Hourly time reminder with today's to-dos</span></label>
              <label className="field check"><input type="checkbox" checked={s.hourlySound !== false} onChange={(e) => setS({ ...s, hourlySound: e.target.checked })} /><span>Play a soft chime</span></label>
              <label className="field check"><input type="checkbox" checked={s.dailyGreetings !== false} onChange={(e) => setS({ ...s, dailyGreetings: e.target.checked })} /><span>Daily greeting, health tip and WHO health alerts to the team at 8 am, 2 pm and 4 pm (you can share it with clients on WhatsApp)</span></label>
              <label className="field"><span>How the client greeting starts</span><input maxLength={160} value={s.greetingHello ?? ''} placeholder={`Good morning from ${s.name || 'your pharmacy'}.`} onChange={(e) => setS({ ...s, greetingHello: e.target.value })} /></label>
              <label className="field"><span>How the client greeting ends</span><input maxLength={160} value={s.greetingBye ?? ''} placeholder="e.g. Sarah and the team" onChange={(e) => setS({ ...s, greetingBye: e.target.value })} /></label>
              <label className="field"><span>Quiet from (hour, 0-23)</span><input type="number" min="0" max="23" value={s.quietFrom ?? 21} onChange={(e) => setS({ ...s, quietFrom: e.target.value })} /></label>
              <label className="field"><span>Quiet until (hour, 0-23)</span><input type="number" min="0" max="23" value={s.quietTo ?? 7} onChange={(e) => setS({ ...s, quietTo: e.target.value })} /></label>
            </>}
          </div>
          <p className="muted small">Pop-ups with a sound appear for short-expiry and low stock, slow movers, hot weather (from {s.hotAlert || 30}°C), rain forecasts and new messages. Turn sounds off on a device from the bell menu.</p>
          {'Notification' in window && (
            <p className="muted small">Desktop notifications when RxPOS is in the background: <strong>{Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'blocked in this browser' : 'off'}</strong>
              {Notification.permission === 'default' && <> · <button type="button" className="link-btn" onClick={() => Notification.requestPermission().then(() => setS({ ...s }))}>Turn on</button></>}</p>
          )}
          {features.weather !== false && <>
            <h3 className="mt-4"><MapPin size={18} />Weather location</h3>
            <label className="field"><span>Weather location</span>
              <select value={s.weatherMode || 'device'} onChange={(e) => setS({ ...s, weatherMode: e.target.value })}>
                <option value="device">Where each device is (GPS, or its internet connection)</option>
                <option value="fixed">A fixed town (choose below)</option>
              </select></label>
            {s.weatherMode === 'fixed' && <p className="muted small">Town: <strong>{(s.weatherPlace || DEFAULT_PLACE).name}</strong>. Weather from Open-Meteo (free, no account).</p>}
            {s.weatherMode === 'fixed' && <div className="picker"><div className="row gap">
              <input placeholder="Search your town, e.g. Mbarara" value={placeQ} onChange={(e) => setPlaceQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && findPlace(e)} />
              <button data-act="view" type="button" className="btn ghost" onClick={findPlace}><Search size={16} />Find</button>
            </div>
            {places && <div className="picker-list">{places.map((p: any) => <button type="button" key={p.name + p.lat} onClick={() => { setS({ ...s, weatherPlace: p }); setPlaces(null); setPlaceQ(''); }}>{p.name}</button>)}{!places.length && <span className="muted small">No place found</span>}</div>}</div>}
            <h3 className="mt-4"><Thermometer size={18} />Storage limits</h3>
            <div className="form-grid">
              <label className="field"><span>Room: lowest (°C)</span><input type="number" value={s.roomMin ?? lim.roomMin} onChange={(e) => setS({ ...s, roomMin: e.target.value })} /></label>
              <label className="field"><span>Room: highest (°C)</span><input type="number" value={s.roomMax ?? lim.roomMax} onChange={(e) => setS({ ...s, roomMax: e.target.value })} /></label>
              <label className="field"><span>Fridge: lowest (°C)</span><input type="number" value={s.fridgeMin ?? lim.fridgeMin} onChange={(e) => setS({ ...s, fridgeMin: e.target.value })} /></label>
              <label className="field"><span>Fridge: highest (°C)</span><input type="number" value={s.fridgeMax ?? lim.fridgeMax} onChange={(e) => setS({ ...s, fridgeMax: e.target.value })} /></label>
              <label className="field"><span>Hot-weather alert from (°C)</span><input type="number" value={s.hotAlert ?? lim.hotAlert} onChange={(e) => setS({ ...s, hotAlert: e.target.value })} /></label>
              <label className="field"><span>Humidity: highest (%)</span><input type="number" value={s.humidityMax ?? lim.humidityMax} onChange={(e) => setS({ ...s, humidityMax: e.target.value })} /></label>
            </div>
          </>}
          <div className="form-actions"><button data-act="go" className="btn primary">Save</button></div>
        </form>
      )}

      {tab === 'payments' && (() => {
        const methods = s.paymentMethods?.length ? s.paymentMethods : DEFAULT_PAYMENT_METHODS;
        const setMethods = (m: any) => setS({ ...s, paymentMethods: m });
        return (
          <form className="card" onSubmit={submitSettings}>
            <h3><CreditCard size={18} />Payment methods at the POS</h3>
            <p className="muted small">Add or remove ways customers can pay. The type decides how RxPOS treats it: <b>Cash</b> asks for the amount tendered and gives change; <b>Mobile Money</b> can send a payment request to the customer's phone; <b>Credit</b> puts the balance on the customer's account; <b>Other</b> just records it.</p>
            <table className="lines">
              <thead><tr><th>Name shown on the POS & receipt</th><th>Type</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {methods.map((m: any, i: any) => (
                  <tr key={m.id}>
                    <td><input value={m.name} onChange={(e) => setMethods(methods.map((x: any, j: any) => (j === i ? { ...x, name: e.target.value } : x)))} required /></td>
                    <td><select value={m.type} onChange={(e) => setMethods(methods.map((x: any, j: any) => (j === i ? { ...x, type: e.target.value } : x)))}>
                      <option value="cash">Cash</option><option value="momo">Mobile Money</option><option value="credit">Credit (pay later)</option><option value="other">Other (card, bank, insurance…)</option>
                    </select></td>
                    <td><button type="button" className="icon-btn" title="Delete" disabled={methods.length <= 1} onClick={() => setMethods(methods.filter((_: any, j: any) => j !== i))}><Trash2 size={16} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row gap mt-3">
              <button data-act="money" type="button" className="btn sm ghost" onClick={() => setMethods([...methods, { id: uid(), name: '', type: 'other' }])}><Plus size={14} />Add payment method</button>
              <button data-act="change" type="button" className="btn sm ghost" onClick={() => setMethods(DEFAULT_PAYMENT_METHODS)}><RotateCcw size={14} />Defaults</button>
            </div>
            <div className="form-actions"><button data-act="go" className="btn primary">Save</button></div>
          </form>
        );
      })()}

      {tab === 'online' && (
        <>
          {syncCfg?.url && syncCfg?.key && can('settings.manage') && <PlanCard />}
          <div className="card">
            <h3><Cloud size={18} />Online sync</h3>
            <p className="muted">RxPOS works offline on this device and syncs automatically: your changes go up within seconds, and other devices' changes come down every 10 seconds while the app is open.</p>
            <div className="sync-info">
              <span>Pharmacy: <strong>{syncCfg.pharmacy || db.settings.name}</strong>{syncCfg.slug && isWeb && <> · web address <strong>{location.origin}/{syncCfg.slug}</strong></>}</span>
              <span>Signed in as {syncCfg.account || user.email} · {platformName}</span>
              <span>Status: <strong className={syncStatus.state === 'error' ? 'text-danger' : syncStatus.state === 'ok' ? 'text-ok' : ''}>{syncStatus.state}</strong>{syncCfg.lastSync && <> · last sync {showDateTime(syncCfg.lastSync)}</>}</span>
              {syncStatus.error && <span className="text-danger">{syncStatus.error}</span>}
            </div>
            <div className="form-actions"><button data-act="change" type="button" className="btn primary" onClick={syncNow}>Sync now</button></div>
          </div>
          <div className="card">
            <h3><Smartphone size={18} />Mobile Money & SMS</h3>
            {cfg?.error ? <p className="text-danger">{cfg.error}</p> : !cfg ? <p className="muted">Checking…</p> : (
              <div className="stack">
                <Status ok={cfg.mtn}>MTN MoMo {cfg.mtn ? `connected (${cfg.mtnEnv})` : '– not set up'}</Status>
                <Status ok={cfg.airtel}>Airtel Money {cfg.airtel ? `connected (${cfg.airtelEnv})` : '– not set up'}</Status>
                <Status ok={cfg.sms}>SMS (Africa’s Talking) {cfg.sms ? 'connected' : '– not set up'}</Status>
              </div>
            )}
            <p className="muted small">Merchant keys are added by your RxPOS provider. Until then, the POS can still record Mobile Money payments with the transaction ID, and reminders go out by WhatsApp.</p>
          </div>
        </>
      )}

      {tab === 'receipts' && can('settings.manage') && <EfrisSettings />}
      {tab === 'backup' && <Updates open />}
      {tab === 'backup' && (
        <div className="card">
          <h3><DatabaseBackup size={18} />Backup</h3>
          <p className="muted">All data is kept on this device and in the RxPOS cloud. You can also download a copy to keep on a USB stick or Google Drive.</p>
          <div className="row gap">
            <button data-act="file" className="btn primary" onClick={() => downloadFile(`rxpos-backup-${today()}.json`, JSON.stringify({ ...db, settings: sharedSettings }), 'application/json')}>Download a backup</button>
          </div>
          {can('settings.manage') && syncCfg?.url && <DailyStockSheet syncCfg={syncCfg} />}
        </div>
      )}
      {tab === 'backup' && <DangerZone actions={[can('data.reset') && { icon: RotateCcw, label: 'Restore default settings', desc: 'Every setting except the pharmacy details', title: 'Restore every setting to its default?', text: 'Receipt, stock, message, alert and payment-method settings go back to factory defaults on every device. Pharmacy name, address, phone, TIN and licence are kept. Sales, stock and records are not touched.', confirm: 'Restore defaults', final: 'All settings except your pharmacy details go back to factory defaults on every device.', note: 'To erase or restore a pharmacy\'s data, contact your RxPOS provider.', run: restoreDefaults }]} />}
      {tab === 'backup' && can('reports') && <YourData />}
        </div>
      </div>
    </div>
  );
}

/** Which build this device runs, and its self-update (src/update.ts) */
/** Daily owner summary: emailed every evening at 21:00 to the addresses here; preview, send now or share on WhatsApp */
/** 12 Dec 2026 (the owner's request): the side menu is one simple list; an administrator hides pages from it for every
 *  device of the pharmacy and can bring back the group headings. Hiding only tidies the menu: who may open a page is
 *  still set by their role, and Ctrl K and links still open it. */
function MenuSettings({ s, setS, onSave, features }: any) {
  const hidden = new Set<string>(Array.isArray(s.hiddenMenu) ? s.hiddenMenu : []);
  const flip = (to: string) => { const n = new Set(hidden); n.has(to) ? n.delete(to) : n.add(to); setS({ ...s, hiddenMenu: [...n] }); };
  const groups = MENU_PAGES.map((g) => ({ ...g, items: g.items.filter(([to, , , feat]) => !ALWAYS_IN_MENU.includes(to) && (!feat || features[feat] !== false)) })).filter((g) => g.items.length);
  return (
    <form className="card" onSubmit={onSave} data-setting="menu">
      <h3><PanelLeft size={18} />Side menu</h3>
      <label className="field check"><input type="checkbox" checked={!!s.menuGroups} onChange={(e) => setS({ ...s, menuGroups: e.target.checked })} /><span>Fold the menu: only one heading open at a time</span></label>
      <p className="muted small">Untick a page to hide it from the menu on every device. Staff still see only the pages their role allows; a hidden page still opens from search (Ctrl K) and links. {hidden.size ? `${hidden.size} hidden.` : 'Nothing hidden.'}</p>
      <div className="menu-pick">
        {groups.map((g) => (
          <fieldset key={g.group} className="menu-pick-group">
            <legend>{g.group}</legend>
            {g.items.map(([to, label]) => <label key={to} className="check small"><input type="checkbox" checked={!hidden.has(to)} onChange={() => flip(to)} /><span>{label}</span></label>)}
          </fieldset>
        ))}
      </div>
      <RoleMenu s={s} setS={setS} features={features} />
      <div className="form-actions">{hidden.size > 0 && <button data-act="view" type="button" className="btn ghost" onClick={() => setS({ ...s, hiddenMenu: [] })}>Show every page</button>}<button data-act="go" className="btn primary">Save</button></div>
    </form>
  );
}

function DailySummary({ s, setS, onSave }: any) {
  const { syncCfg, can } = useStore();
  const [preview, setPreview] = useState<any>(null);
  const [smsPreview, setSmsPreview] = useState('');
  const [busy, setBusy] = useState('');
  const month = async () => {
    setBusy('month');
    try { const r = await monthReport(syncCfg); setPreview(r.text); setSmsPreview(''); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(''); }
  };
  const run = async (send: any) => {
    setBusy(send ? 'send' : 'preview');
    try {
      const r = await daySummary(syncCfg, send);
      setPreview(r.text);
      setSmsPreview(r.smsText || '');
      if (send) {
        const done = [r.sent && `emailed to ${r.sent} address${r.sent > 1 ? 'es' : ''}`, r.smsSent && `sent by SMS to ${r.smsSent} phone${r.smsSent > 1 ? 's' : ''}`].filter(Boolean);
        const why = [r.error, r.smsError].filter(Boolean).join('; ');
        toast(done.length ? `Summary ${done.join(' and ')}${why ? ` (${why})` : ''}` : why || 'Add an email address or a phone number first, then save', done.length ? 'success' : 'warn');
      }
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };
  if (!can('reports')) return null;
  return (
    <form className="card" onSubmit={onSave}>
      <h3><MessageSquareText size={18} />Daily summary for the owner</h3>
      <p className="muted small">Every evening at 9 pm: the day's sales and how they were paid, profit, expenses, refunds, each branch, best sellers, and stock expiring or running low. By email in full, and by SMS in short if you add phones. WhatsApp: preview it and tap Share on WhatsApp.</p>
      <div className="form-grid">
        <label className="field full"><span>Email it to (up to 5 addresses, separated by commas)</span><input type="text" inputMode="email" value={s.summaryEmails || ''} onChange={(e) => setS({ ...s, summaryEmails: e.target.value })} placeholder="owner@example.com" /></label>
        <label className="field full"><span>And send it by SMS to (up to 3 phones, separated by commas; uses this pharmacy&apos;s SMS account)</span><input type="text" inputMode="tel" value={s.summaryPhones || ''} onChange={(e) => setS({ ...s, summaryPhones: e.target.value })} placeholder="0772 123 456" /></label>
        <label className="field check full"><input type="checkbox" checked={!!s.morningLowStock} onChange={(e) => setS({ ...s, morningLowStock: e.target.checked })} /><span>Also email the list of what to order every morning at 7 (medicines at or below their reorder level, and stock expiring within 30 days; nothing is sent on a day with nothing to order)</span></label>
        <label className="field check full"><input type="checkbox" checked={!!s.monthlyReport} onChange={(e) => setS({ ...s, monthlyReport: e.target.checked })} /><span>Also email last month's report on the 1st, at 7 in the morning: sales, profit, expenses, debts and stock value</span></label>
      </div>
      <div className="row gap">
        <button data-act="go" className="btn primary">Save</button>
        <button data-act="view" type="button" className="btn ghost" disabled={!!busy} onClick={() => run(false)}>{busy === 'preview' ? 'Loading…' : "Preview today's summary"}</button>
        <button data-act="send" type="button" className="btn ghost" disabled={!!busy} onClick={() => run(true)}>{busy === 'send' ? 'Sending…' : 'Send it now'}</button>
        <button data-act="view" type="button" className="btn ghost" disabled={!!busy} onClick={month}>{busy === 'month' ? 'Loading…' : "Preview last month's report"}</button>
        {preview && <a data-act="send" className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(preview)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>}
      </div>
      {preview && <pre className="summary-preview">{preview}</pre>}
      {smsPreview && <p className="muted small">The SMS reads: <q>{smsPreview}</q> ({smsPreview.length} characters)</p>}
    </form>
  );
}

/** Settings → Data & backup: the private link a Google Sheet reads every day's stock figures from (worker/dailystock.ts) */
function DailyStockSheet({ syncCfg }: any) {
  const [link, setLink] = useState<any>(undefined); // undefined: loading · null: none yet · string
  const [busy, setBusy] = useState(false);
  useEffect(() => { dailyStockLink(syncCfg).then((r) => setLink(r.url || null)).catch(() => setLink(null)); }, [syncCfg?.tenant]); // eslint-disable-line react-hooks/exhaustive-deps
  const formula = link ? `=IMPORTDATA("${link}")` : '';
  const copy = async (text: any, what: any) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied`, 'success'); } catch { toast('Select the text and copy it', 'warn'); } };
  const renew = async () => {
    if (link && !(await ask({ title: 'Make a new link?', message: 'The old link stops working at once: paste the new formula into your sheet.', confirmText: 'Make a new link' }))) return;
    setBusy(true);
    try { setLink((await dailyStockLink(syncCfg, true)).url); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="card mt-4">
      <h3><Sheet size={18} />Daily stock sheet (Google Sheets)</h3>
      <p className="muted small">Every day&apos;s sales, opening and closing stock value, purchases (stock added at cost), cost of stock sold, profit and expenses, worked out by the cloud from all your devices. Paste the formula into an empty tab of your Google Sheet: it refreshes by itself, and a day corrects itself if a till sends its sales late. Anyone who can open the sheet can read these daily totals (nothing else).</p>
      {link === undefined ? <p className="muted small">Loading…</p> : link ? (
        <>
          <code className="small break-all">{formula}</code>
          <div className="row gap">
            <button data-act="change" type="button" className="btn primary" onClick={() => copy(formula, 'Formula')}><Copy size={16} />Copy formula</button>
            <button data-act="go" type="button" className="btn ghost" disabled={busy} onClick={renew}><RefreshCw size={16} />Make a new link</button>
          </div>
          <p className="muted small">Want it fresher than once an hour? Name the tab <b>RxPos</b>, paste the formula into A1, then in the sheet open Extensions → Apps Script, paste the refresh script, Save and run <b>installRefresh</b> once. It refreshes every 15 minutes, adds an RxPOS → Refresh now menu, and shows Last updated beside the figures.</p>
          <div className="row gap">
            <button data-act="change" type="button" className="btn ghost" onClick={() => copy(refreshScript, 'Refresh script')}><Copy size={16} />Copy the refresh script</button>
          </div>
        </>
      ) : <button data-act="go" type="button" className="btn primary" disabled={busy} onClick={renew}><Sheet size={16} />Create the link</button>}
    </div>
  );
}

/**
 * Settings → Receipts: URA EFRIS fiscal receipts (src/efris.ts, worker/efris.ts). The TIN, device number and key are
 * kept in the cloud only (Owner console); here the pharmacy switches it on and tests the connection.
 */
function EfrisSettings() {
  const { db, saveSettings, update, user, branchId, syncCfg } = useStore();
  const [st, setSt] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (syncCfg?.url) efrisStatus(syncCfg).then(setSt).catch((e) => setSt({ error: e.message })); }, [syncCfg?.url, syncCfg?.tenant]); // eslint-disable-line react-hooks/exhaustive-deps
  const on = !!db.settings.efrisOn;
  const toggle = async () => {
    if (!on && !(await ask({ title: 'Issue URA EFRIS fiscal receipts?', message: `From now on every sale is sent to URA${st?.env === 'production' ? '' : ' (TEST environment)'} and gets a fiscal document number, verification code and QR code on its receipt. Refunds become credit notes, which URA approves.`, confirmText: 'Switch on' }))) return;
    setBusy(true);
    try {
      await saveSettings({ ...db.settings, efrisOn: !on, ...(!on ? { efrisFrom: new Date().toISOString() } : {}) });
      await update((d: any) => audit(d, user, 'Settings changed', `URA EFRIS ${on ? 'switched off' : 'switched on'}`, branchId));
      toast(on ? 'URA EFRIS is off: new receipts are not fiscalised.' : 'URA EFRIS is on.');
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try { const r = await efrisTest(syncCfg); toast(`EFRIS answered (${r.env}): the TIN, device number and key work. URA time ${r.serverTime}.`, 'success'); }
    catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3><ReceiptText size={18} />URA EFRIS fiscal receipts</h3>
      <p className="muted small">VAT-registered pharmacies must issue EFRIS e-receipts. With this on, the cloud sends each sale to URA and the receipt carries its fiscal document number (FDN), verification code and QR code. A sale made offline is fiscalised once the till is back online (reprint it from Sales). A refund becomes a credit note application to URA.</p>
      {!syncCfg?.url ? <p className="notice small">Connect this device to the RxPOS cloud first (Online sync).</p>
        : st?.error ? <p className="notice warn small">{st.error}</p>
        : st && !st.ready ? <p className="notice small">Not set up yet: your RxPOS provider adds the pharmacy&apos;s TIN, EFRIS device number and private key in the Owner console (Payments &amp; keys).</p>
        : st ? <p className="small">Keys are set ({st.env === 'production' ? 'live URA EFRIS' : st.env === 'custom' ? 'offline enabler / custom address' : 'URA TEST environment'}).</p> : <p className="muted small">Checking…</p>}
      <div className="row gap">
        <button data-act="page" type="button" className={'btn ' + (on ? 'ghost' : 'primary')} disabled={busy || (!on && !st?.ready)} onClick={toggle}>{on ? 'Switch off' : 'Switch on'}</button>
        <button data-act="plain" type="button" className="btn ghost" disabled={busy || !st?.ready} onClick={test}>Test the connection</button>
      </div>
      {on && <p className="small">On since {showDateTime(db.settings.efrisFrom)}.</p>}
    </div>
  );
}

/** Your data (27 Nov 2026, from the SmarterPOS review): every main list as a spreadsheet (CSV opens in Excel), any time.
 *  Reads what this device holds; changes nothing. */
const DATA_LISTS = [['products', 'Medicines'], ['batches', 'Batches'], ['movements', 'Stock movements'], ['sales', 'Sales'], ['purchases', 'Deliveries'],
  ['customers', 'Customers'], ['suppliers', 'Suppliers'], ['prescriptions', 'Prescriptions'], ['expenses', 'Expenses'], ['transfers', 'Transfers'], ['missedSales', 'Asked for, none in stock'], ['vouchers', 'Vouchers']];
export const flatRow = (r: any) => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, v && typeof v === 'object' ? JSON.stringify(v) : v]));
function YourData() {
  const { db, products } = useStore();
  const stockOf = new Map<any, any>(products.map((p: any) => [p.id, p.stock]));
  const rowsOf = (t: any) => (db[t] || []).map((r: any) => flatRow(t === 'products' ? { ...r, stockHere: stockOf.get(r.id) ?? '' } : r));
  return (
    <div className="card your-data">
      <h3><Sheet size={18} />Your data, as spreadsheets</h3>
      <p className="muted">Your pharmacy's records belong to you. Download any list as a CSV file that opens in Excel, as often as you like. The backup above keeps everything in one file.</p>
      <div className="row gap wrap">
        {DATA_LISTS.map(([t, label]) => (
          <button data-act="plain" key={t} type="button" className="btn sm ghost" disabled={!(db[t] || []).length} onClick={() => downloadFile(`rxpos-${t}-${today()}.csv`, toCSV(rowsOf(t)), 'text/csv')}>{label} ({(db[t] || []).length})</button>
        ))}
      </div>
    </div>
  );
}
