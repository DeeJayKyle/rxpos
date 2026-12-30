// Settings and This device, laid out as the owner chose from the "app settings" references (2026-11-15): settings in
// labelled groups (an icon, a short name, one line on what it is for, › when it opens a section), a search box that
// finds any setting and takes you to it, quick switches for the common on / off settings, the rarely changed ones
// behind "Advanced", and a red Danger zone whose actions need a warning screen and a second confirmation.
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search, ChevronRight, AlertTriangle, X } from 'lucide-react';
import { ask } from '../feedback.tsx';

/** Every setting the search finds: [label, what it is for, page, section] */
export const SETTINGS_INDEX = [
  ['Pharmacy name', 'Shown on receipts', '/settings', 'general'], ['Phone', 'Pharmacy phone number', '/settings', 'general'], ['Address', 'Pharmacy address', '/settings', 'general'],
  ['NDA licence / registration no.', 'Licence number on receipts', '/settings', 'general'], ['TIN', 'Tax number', '/settings', 'general'], ['Currency', 'UGX, KES, $…', '/settings', 'general'],
  ['Decimal places', 'Rounding of amounts', '/settings', 'general'], ['Tax / VAT rate', 'Standard VAT rate; VAT category per medicine', '/settings', 'general'],
  ['Default retail markup', 'Suggested retail prices', '/settings', 'general'], ['Default wholesale markup', 'Suggested wholesale prices', '/settings', 'general'],
  ['Target margin', 'Lower margins are flagged', '/settings', 'general'], ['Round worked-out prices', 'Round prices up', '/settings', 'general'],
  ['Non-cash sales go to', 'Bank for mobile money and card sales', '/settings', 'general'], ['This device works as branch', 'Which branch this device sells for', '/settings', 'general'],
  ['Payment methods at the POS', 'Cash, mobile money, card, insurance', '/settings', 'payments'],
  ['Loyalty points', 'Points per shilling, what a point is worth', '/loyalty'], ['Vouchers', 'Issue, cancel, codes and expiry', '/loyalty'],
  ['Receipt printer paper', '80 mm, 58 mm or A4', '/settings', 'receipts'], ['Print the receipt automatically', 'After each sale', '/settings', 'receipts'],
  ['Blind cash-up', 'Count the cash before seeing the total', '/settings', 'receipts'], ['Receipt footer message', 'Text at the bottom of receipts', '/settings', 'receipts'],
  ['Add Stock receives medicines with packs in', 'Packs or single units', '/settings', 'receipts'], ['Retail till sells in', 'Units or packs', '/settings', 'receipts'],
  ['Wholesale till sells in', 'Packs or units', '/settings', 'receipts'], ['Warn about expiry', 'Days before expiry', '/settings', 'receipts'],
  ['Supplier lead time', 'Reordering', '/settings', 'receipts'], ['Reorder enough stock for', 'Reordering', '/settings', 'receipts'], ['Dead stock after no sales for', 'Slow movers', '/settings', 'receipts'],
  ['Suggest reorder levels', 'Every week from sales', '/settings', 'receipts'], ['Safety stock', 'Extra days of sales', '/settings', 'receipts'],
  ['Refill reminder', 'WhatsApp / SMS text', '/settings', 'messages'], ['Payment reminder', 'WhatsApp / SMS text', '/settings', 'messages'],
  ["Administrator's WhatsApp", 'Password recovery', '/settings', 'messages'], ['Client details at the POS', 'Off, optional or required', '/settings', 'messages'],
  ['Daily summary for the owner', 'Emailed every evening', '/settings', 'alerts'], ['Monthly report', 'Emailed on the 1st', '/settings', 'alerts'], ['Daily mini stock count', 'How many medicines a day', '/settings', 'receipts'], ['Most cash a drawer should hold', 'Reminder to move cash to the safe', '/settings', 'receipts'], ['Scheduled report emails', 'Reports by email', '/settings', 'alerts'],
  ['Show product promotions after the app is idle', 'Shop window', '/settings', 'alerts'], ['Hourly time reminder', "With today's to-dos", '/settings', 'alerts'],
  ['Daily greeting', 'Health tips to the team', '/settings', 'alerts'], ['Quiet from', 'No pop-ups at night', '/settings', 'alerts'],
  ['Weather location', 'Where the weather comes from', '/settings', 'alerts'], ['Storage limits', 'Fridge and room temperatures', '/settings', 'alerts'],
  ['Online sync', 'Cloud status', '/settings', 'online'], ['Mobile Money & SMS', 'Payments and messages', '/settings', 'online'],
  ['Backup', 'Download a copy of the pharmacy', '/settings', 'backup'], ['Daily stock sheet', 'Google Sheets', '/settings', 'backup'], ['App version', 'Updates', '/settings', 'backup'],
  ['Restore default settings', 'Data & backup', '/settings', 'danger'],
  ['Screen', 'Phone or desktop view, text size', '/appearance', 'Screen'], ['Text and button size', 'Zoom, text size (Ctrl + and Ctrl −)', '/appearance', 'Screen'], ['Rotation', 'Upright or sideways', '/appearance', 'Screen'],
  ['Navigation', 'Sidebar or top bar', '/appearance', 'Navigation'], ['Dates', 'Date format', '/appearance', 'Dates'], ['Top bar', 'Search in the middle or on the left', '/appearance', 'Navigation'], ['Speed', 'Slow connection, how fast pages open', '/device', 'Speed'], ['Names under the icons', 'Folded menu labels', '/appearance', 'Navigation'], ['Dashboard tiles', 'Colour or calm figure cards', '/appearance', 'Look'], ['Today and Yesterday in lists', 'Friendly dates, relative days', '/appearance', 'Dates'], ['Notification sounds', 'Tones and volume', '/device', 'Notification sounds'],
  ['When RxPOS is in the background', 'Desktop notifications, badges', '/device', 'When RxPOS is in the background'], ['Sync & storage', 'What is saved on this device', '/device', 'Sync & storage'],
  ['Keyboard', 'Shortcuts', '/device', 'Keyboard'], ['Device check-up', 'Find and fix sync or storage problems', '/device', 'Device check-up'],
  // 16 Dec 2026: what the list was missing, and the words people search with (theme, dark, contrast, printer…)
  ['Look', 'Style and colours: RxPos Pro or Clinic; theme, dark mode, high contrast (the palette button)', '/appearance', 'Look'],
  ['Amounts', 'Full or short amounts on the dashboard', '/appearance', 'Amounts'], ['Receipt printer', 'Which printer, test print, cash drawer', '/device', 'Receipt printer'],
  ['Compact', 'Shorter table rows, a tighter till', '/appearance', 'Look'], ['High contrast', 'Black on white, easiest to read', '/appearance', 'Look'], ['Phone bottom bar', 'The four pages at the bottom on a phone', '/appearance', 'Screen'], ['Full screen', 'Till full-screen mode on a Windows till (F11)', '/device', 'Quick switches'], ['Sounds', 'Alert and message sounds on or off', '/device', 'Quick switches'],
  ['Counts on the app icon', 'Badges for alerts and messages', '/device', 'Quick switches'], ['Repair updates', 'A till stuck on an old version: back to the installed one', '/device', 'App version'],
  ['Pharmacy logo', 'On receipts and the sign-in page', '/settings', 'general'], ['Side menu', 'Which pages the menu shows', '/settings', 'menu'],
  ['URA EFRIS fiscal receipts', 'Tax receipts, TIN, device number', '/settings', 'receipts'], ['Idle sign-out', 'Sign out after minutes without use, lock', '/settings', 'alerts'],
  ['Your data, as spreadsheets', 'Export medicines, sales, customers to Excel / CSV', '/settings', 'backup'],
];

/** Scroll to a setting named in location.state.find and flash it */
export function useFindSetting(ready = true) {
  const location = useLocation();
  const find = location.state?.find, section = location.state?.section; // section: where to look when the label is a button
  useEffect(() => {
    if (!find || !ready) return;
    const t = setTimeout(() => {
      const all = [...document.querySelectorAll<any>('.page h3, .page .field > span, .page .settings-row strong, .page .settings-group-label')];
      const el = all.find((x) => x.textContent.toLowerCase().includes(find.toLowerCase())) || (section && all.find((x) => x.textContent.toLowerCase().includes(String(section).toLowerCase())));
      const box = el?.closest('.field, .card, section') || el;
      if (!box) return;
      box.closest('details')?.setAttribute('open', '');
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      box.classList.add('flash');
      setTimeout(() => box.classList.remove('flash'), 2200);
    }, 250);
    return () => clearTimeout(t);
  }, [find, section, ready, location.key]);
}

/** Search box over every setting */
export function SettingsSearch({ can = () => true }: { can?: (perm: string) => any }) {
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const hits = useMemo(() => {
    const w = q.trim().toLowerCase();
    if (!w) return [];
    // every word typed must be there, in any order ("dark theme", "printer receipt")
    const words = w.split(/\s+/);
    return SETTINGS_INDEX.filter(([l, d, path]) => (path !== '/settings' || can('settings.manage')) && words.every((x) => (l + ' ' + d).toLowerCase().includes(x))).slice(0, 8);
  }, [q, can]);
  const go = ([label, , path, sec]: any) => { setQ(''); navigate(path, { state: { tab: path === '/settings' ? sec : undefined, find: sec === 'danger' ? 'Danger zone' : label, section: path !== '/settings' ? sec : undefined } }); };
  return (
    <div className="settings-search">
      <Search size={16} aria-hidden="true" />
      <input type="search" placeholder="Search settings" aria-label="Search settings" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) go(hits[0]); if (e.key === 'Escape') setQ(''); }} />
      {q && (
        <ul className="settings-hits" role="listbox">
          {hits.map((h) => <li key={h[0] + h[2]} role="option" aria-selected="false"><button type="button" onClick={() => go(h)}><strong>{h[0]}</strong><small>{h[1]} · {h[2] === '/device' ? 'This device' : h[2] === '/appearance' ? 'Appearance' : 'Settings'}</small></button></li>)}
          {!hits.length && <li className="muted small p-3">No setting matches “{q}”</li>}
        </ul>
      )}
    </div>
  );
}

/** One group of rows: a small label above a rounded container */
export function SettingsGroup({ label, children }: any) {
  return (
    <div className="settings-group">
      {label && <div className="settings-group-label">{label}</div>}
      <div className="settings-group-box">{children}</div>
    </div>
  );
}

/** A row that opens a section: icon, name, one line, › (a tab, so the keyboard and screen readers know it) */
export function SettingsRow({ icon: Icon, label, desc, active, onClick, tab = true }: any) {
  return (
    <button type="button" aria-current={active ? 'page' : undefined} className={'settings-row' + (tab ? ' tab' : '') + (active ? ' active' : '')} onClick={onClick}>
      {Icon && <span className="settings-icon"><Icon size={17} /></span>}
      <span className="settings-text"><strong>{label}</strong>{desc && <small>{desc}</small>}</span>
      <ChevronRight size={16} className="settings-chevron" aria-hidden="true" />
    </button>
  );
}

/** A switch row that saves at once */
export function ToggleRow({ icon: Icon, label, desc, checked, onChange, disabled }: any) {
  return (
    <label className="settings-row toggle">
      {Icon && <span className="settings-icon"><Icon size={17} /></span>}
      <span className="settings-text"><strong>{label}</strong>{desc && <small>{desc}</small>}</span>
      <input type="checkbox" className="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Danger zone: actions that are hard to undo. Each opens a warning screen, then asks once more. */
export function DangerZone({ actions }: any) {
  const [open, setOpen] = useState<any>(null);
  const list = actions.filter(Boolean);
  if (!list.length) return null;
  return (
    <section className="danger-zone-box" aria-label="Danger zone">
      <div className="settings-group-label danger">Danger zone</div>
      <div className="settings-group-box">
        {list.map((a: any) => (
          <button key={a.label} type="button" className="settings-row danger" onClick={() => setOpen(a)}>
            <span className="settings-icon"><a.icon size={17} /></span>
            <span className="settings-text"><strong>{a.label}</strong><small>{a.desc}</small></span>
            <ChevronRight size={16} className="settings-chevron" aria-hidden="true" />
          </button>
        ))}
      </div>
      {open && <DangerSheet a={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function DangerSheet({ a, onClose }: any) {
  useEffect(() => { const k = (e: any) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const go = async () => {
    onClose(); // the warning screen gives way to the last question
    if (!(await ask({ title: `${a.confirm}?`, message: a.final || 'This can’t be undone.', confirmText: a.confirm, danger: true }))) return;
    await a.run();
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal danger-sheet" role="alertdialog" aria-modal="true" aria-labelledby="danger-title">
        <button type="button" className="icon-btn danger-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <span className="danger-art" aria-hidden="true"><AlertTriangle size={54} /></span>
        <h3 id="danger-title">{a.title}</h3>
        <p className="muted">{a.text}</p>
        <button data-act="stop" type="button" className="btn danger-outline" onClick={go}>Yes, {a.confirm.toLowerCase()}</button>
        <button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        {a.note && <small className="muted">{a.note}</small>}
      </div>
    </div>
  );
}

/** One choice of a few, as a row of buttons: options are [value, text, icon] */
export const Choice = ({ value, onChange, options, label }: any) => (
  <div className="seg" role="radiogroup" aria-label={label}>
    {options.map(([v, text, Icon]: any) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{Icon && <Icon size={15} />}{text}</button>
    ))}
  </div>
);
