
import { figureLevel } from './pagecolour.ts';
import { useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState, useId, startTransition, useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { X, Search, Download, Inbox, Lightbulb, FileDown, Loader2, ChevronLeft, HelpCircle, ChevronDown } from 'lucide-react';

import { pagePdf, receiptPdf } from './pdf.ts';
import { useStore } from './store.tsx';


import { deviceSettings, setDevice } from './device.ts';
import { useSheetDrag } from './sheet.ts';
import { unsavedGuard } from './screenfit.ts';
import { ask, toast } from './feedback.tsx';
import { useKeepOnScreen } from './keeponscreen.ts';
import { useFocusTrap } from './focustrap.ts';

import { useTabOrder } from './tablekit.tsx';
import { MoneyInput, PhoneInput, checkField, PhotoField } from './forms.tsx';
import { lastChangeOf, ago } from './auditText.ts';
import { DateInput } from './fields.tsx';
export { compact, BarChart, AreaChart } from './components/Charts.tsx';
export { CrudPage } from './components/CrudPage.tsx';

/** D7: in a pop-up's form, Enter moves to the next field (the last one sends the form) and Ctrl+Enter sends it at once;
 *  a text area keeps Enter for new lines */
export function enterNext(e: any) {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
  const t = e.target, form = t.form || t.closest?.('form');
  // 1.46: a pop-up's fields without a <form> move on with Enter too (the last field stays put)
  // (only labelled form fields: a search, scan or pick box keeps Enter for itself)
  const scope = form || (t.closest?.('.field') && !t.matches('[type=search], .search, [role=combobox], [data-enter]') ? t.closest('.modal') : null);
  if (!scope || !t.matches?.('input, select, textarea')) return;
  if (e.ctrlKey || e.metaKey) { if (form) { e.preventDefault(); form.requestSubmit?.(); } return; }
  if (t.matches('textarea, [data-enter], input[type=checkbox], input[type=radio], input[type=submit], input[type=button]') || e.shiftKey || e.altKey) return;
  const fields = [...scope.querySelectorAll('input, select, textarea')].filter((x) => !x.disabled && !x.readOnly && x.type !== 'hidden' && x.offsetParent !== null && !x.closest('[data-enter-skip]'));
  const next = fields[fields.indexOf(t) + 1];
  if (!next) return; // the last field: Enter sends the form (or, without a form, is left to the field)
  if (!form && (t.closest('[data-enter-skip]') || next.matches('input[type=checkbox], input[type=radio]'))) return;
  e.preventDefault();
  next.focus(); next.select?.();
}

/** A pop-up. size: sm 420 · md 640 · lg 960 px (UI batch 3, D9; `wide` is lg). On phones it rises as a sheet with its
 *  main button fixed at the bottom (D8); it opens with the cursor in its first field (D7). */
export function Modal({ title, onClose, children, wide, size, keepUnsaved }: any) {
  // focus kept inside, Escape closes only the top dialog, focus goes back on close (src/focustrap.ts)
  const ref = useRef<any>(null);
  const titleId = useId();
  // 1.46: a form's typed changes are not lost by a stray Escape, ×, tap outside or drag down: "Leave without saving?"
  // (only labelled form fields count; search and scan boxes don't; Save closes it the usual way, without asking)
  const dirty = useRef(false);
  const asking = useRef(false);
  const markDirty = (e: any) => { const t = e.target; if (t?.matches?.('input, select, textarea') && t.closest('.field, form') && !t.matches('[type=search], .search, [role=combobox], [data-enter], [data-no-unsaved]')) dirty.current = true; };
  const tryClose = async () => {
    if (!dirty.current || keepUnsaved === false || !onClose || !unsavedGuard()) { onClose?.(); return; }
    if (asking.current) return;
    asking.current = true;
    const leave = await ask({ title: 'Leave without saving?', message: 'What you typed here is not saved yet.', confirmText: 'Leave without saving', cancelText: 'Keep editing', danger: true });
    asking.current = false;
    if (leave) onClose();
  };
  useFocusTrap(ref, tryClose);
  useSheetDrag(ref, tryClose); // 1.18.0: with sheets on, drag it down to close
  // D7: the cursor in the first field, not on the close button (an autoFocus field keeps it)
  useEffect(() => {
    const t = setTimeout(() => {
      const el = ref.current, at: any = document.activeElement;
      if (!el || (el.contains(at) && at.matches('input, select, textarea'))) return;
      const first = [...el.querySelectorAll('input:not([type=hidden]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])')].find((x) => x.offsetParent !== null && !x.closest('[data-no-autofocus]'));
      first?.focus();
    }, 30);
    return () => clearTimeout(t);
  }, []);
  const sz = size || (wide ? 'lg' : 'md');
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && tryClose()}>
      <div ref={ref} tabIndex={-1} className={'modal size-' + sz + (sz === 'lg' ? ' wide' : '')} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={enterNext} onInput={markDirty} onChange={markDirty}>
        <div className="sheet-grab" aria-hidden="true" />
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          <button className="icon-btn" onClick={tryClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ f, value, onChange, error, onBlur }: any) {
  // A unique id per field instance (1.10): f.key alone collides when two forms on a page share a key, which breaks
  // the label-to-input link and aria wiring.
  const id = useId(), errId = useId();
  const store = useStore();
  const db = store?.db;
  const aria = error ? { 'aria-invalid': true, 'aria-describedby': errId } : {};
  const common = { id, required: f.required, value: value ?? '', onChange: (e: any) => onChange(e.target.value), placeholder: f.placeholder, autoFocus: f.autoFocus, onBlur, ...aria };
  let input;
  if (f.type === 'checkbox')
    input = <input id={id} type="checkbox" autoFocus={f.autoFocus} checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
  else if (f.type === 'select')
    input = (
      <select {...common}>
        <option value="">—</option>
        {f.options.map((o: any) => (typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
    );
  else if (f.type === 'textarea') input = <textarea rows={3} {...common} />;
  // D5 / D6: amounts with the currency and commas; phone numbers formatted with a tick when they can take WhatsApp
  else if (f.type === 'money') input = <MoneyInput {...aria} id={id} required={f.required} autoFocus={f.autoFocus} placeholder={f.placeholder} onBlur={onBlur} currency={db?.settings?.currency || ''} value={value ?? ''} onChange={onChange} />;
  // A5: a medicine's photo (camera or file, made small, stored with the pharmacy's files)
  else if (f.type === 'photo') input = <PhotoField value={value || ''} onChange={onChange} cfg={store?.syncCfg} name={f.name} />;
  else if (f.type === 'phone') input = <PhoneInput {...aria} id={id} required={f.required} autoFocus={f.autoFocus} placeholder={f.placeholder || '0772 123 456'} onBlur={onBlur} value={value ?? ''} onChange={onChange} />;
  // 1.14.0: dates typed and shown in the chosen format (This device → Date format), not the browser's locale
  else if (f.type === 'date') input = <DateInput {...aria} id={id} required={f.required} autoFocus={f.autoFocus} onBlur={onBlur} value={value ?? ''} onChange={onChange} />;
  else input = <input type={f.type || 'text'} step={f.type === 'number' ? 'any' : undefined} min={f.type === 'number' ? f.min ?? 0 : undefined} {...common} />;
  return (
    <label className={'field' + (f.type === 'checkbox' ? ' check' : '') + (f.full ? ' full' : '') + (error ? ' has-error' : '')} htmlFor={id}>
      <span>{f.label}{f.required && <b className="text-danger"> *</b>}</span>
      {input}
      {/* 1.16.0 (the owner's clean-up): a field's help always in the same place, under it (no hover needed) */}
      {f.help && !error && <small className="field-help muted">{f.help}</small>}
      {error && <small className="field-error" id={errId} role="alert">{error}</small>}
    </label>
  );
}

export function RecordForm({ fields, initial, onSave, onCancel, saveLabel = 'Save' }: any) {
  const [rec, setRec] = useState(initial);
  // D1: each field is checked when it is left, and again as it is typed once it has shown an error
  const [errors, setErrors] = useState<any>({});
  const shownFields = fields.filter((f: any) => !f.hidden?.(rec));
  const check = (f: any, r = rec) => setErrors((e: any) => ({ ...e, [f.key]: checkField(f, r[f.key], r) }));
  const submit = async (e: any) => {
    e.preventDefault();
    const all = Object.fromEntries(shownFields.map((f: any) => [f.key, checkField(f, rec[f.key], rec)]));
    setErrors(all);
    const bad = shownFields.find((f: any) => all[f.key]);
    if (bad) { e.currentTarget.querySelector(`[aria-invalid=true], label.has-error input, label.has-error select`)?.focus(); setTimeout(() => e.target.querySelector?.('[aria-invalid=true]')?.focus(), 0); return; }
    const out = { ...rec };
    fields.forEach((f: any) => { if (f.type === 'number' || f.type === 'money') out[f.key] = Number(String(out[f.key] ?? '').replace(/,/g, '') || 0); });
    // 2026-12 audit: a field's `look(value, record)` says what is unusual about it; the person decides (src/entrychecks.ts)
    const odd = shownFields.map((f: any) => f.look?.(out[f.key], out)).filter(Boolean);
    if (odd.length && !(await ask({ title: 'Is this right?', message: odd.join('\n'), confirmText: 'Yes, save it', focusCancel: true }))) return;
    onSave(out);
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="form-grid">
        {shownFields.map((f: any, i: any) => (
          <Field key={f.key} f={i === 0 ? { ...f, autoFocus: true } : f.type === 'photo' ? { ...f, name: rec.name } : f} value={rec[f.key]} error={errors[f.key]}
            onBlur={() => check(f)}
            onChange={(v: any) => { const r = { ...rec, [f.key]: v }; setRec(r); if (errors[f.key]) check(f, r); }} />
        ))}
      </div>
      <div className="form-actions">
        <button data-act="plain" type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
        <button data-act="page" className="btn primary">{saveLabel}</button>
      </div>
    </form>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…', big, inputRef, hint }: any) {
  return (
    <div className="search-wrap">
      <Search size={16} />
      <input ref={inputRef} className={'search' + (big ? ' big' : '')} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} aria-label={placeholder.replace(/…$/, '')} title={hint} />
    </div>
  );
}

/** F5 (UI batch 3): "Edited by Amina · 2 h ago" under a record's title, from the audit log, opening its entries */
export function WhoChanged({ keyText, by, at }: any) {
  const { db } = useStore();
  const navigate = useNavigate();
  const last = by ? { user: by, date: at } : lastChangeOf(db.audit, keyText);
  if (!last?.user) return null;
  return (
    <small className="who-changed" data-testid="who-changed">Edited by {last.user}{last.date ? ` · ${ago(last.date)}` : ''} ·{' '}
      <a href="#/audit" onClick={(e) => { e.preventDefault(); navigate('/audit', { state: { q: keyText } }); }}>history</a></small>
  );
}

/** An empty page or table: what belongs here and, when given, the one thing to do next */
export function Empty({ children = 'Nothing here yet', colSpan, action, icon: Icon = Inbox }: any) {
  const navigate = useNavigate();
  const body = (
    <div className="cart-empty">
      <span className="empty-art" aria-hidden="true"><i /><i /><Icon size={30} /></span><span>{children}</span>
      {action && <button data-act="page" type="button" className="btn sm primary" onClick={() => (action.to ? navigate(action.to) : action.onClick?.())}>{action.label}</button>}
    </div>
  );
  return colSpan ? <tr><td colSpan={colSpan} className="empty">{body}</td></tr> : body;
}

/** Numbers on the dashboard roll up to their value when they first appear, and glide to a new value when the data
 * changes (text stays as given; the last frame is always the exact value; off with reduced motion) */
// 1.16.0 (the owner's clean-up, less motion): numbers roll up the first time a page shows them in a session, not on
// every visit; a change after that still glides
let rolledOnce = false;
/** A money figure with its currency small and grey before it (RxPos Pro: UGX 11,300); [roll] rolls to new values */
export function Money({ value, roll = true, ms = 320 }: any) {
  const str = String(value ?? '');
  const m = str.match(/^(-?)([A-Za-z]{2,4}\.?)\s?(.*)$/);
  if (!m) return roll ? <CountUp value={str} ms={ms} /> : <>{str}</>;
  return <><span className="money-cur">{m[2]}</span>{' '}{m[1]}{roll ? <CountUp value={m[3]} ms={ms} /> : m[3]}</>;
}

export function CountUp({ value, ms = 700 }: any) {
  const str = String(value ?? '');
  const m = str.match(/-?[\d,]*\.?\d+/);
  const target = m ? Number(m[0].replace(/,/g, '')) : NaN;
  const still = () => rolledOnce || matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => { const t = setTimeout(() => { rolledOnce = true; }, ms + 200); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [shown, setShown] = useState(() => (isFinite(target) && !still() ? 0 : target));
  const from = useRef(isFinite(target) && !still() ? 0 : target);
  useEffect(() => {
    if (!isFinite(target)) return;
    const start = isFinite(from.current) ? from.current : target;
    if (start === target || still()) { from.current = target; setShown(target); return; }
    const dur = from.current === 0 ? ms : Math.min(ms, 450);
    let raf: any, t0;
    const step = (t: any) => {
      t0 ??= t; const k = Math.min(1, (t - t0) / dur);
      const v = k < 1 ? start + (target - start) * (1 - (1 - k) ** 3) : target;
      from.current = v; setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m || !isFinite(target) || /^-?0\d/.test(m[0]) || /[:/]\d/.test(str)) return str; // times, dates and codes stay as they are
  const dec = (m[0].split('.')[1] || '').length;
  const txt = shown.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return str.replace(m[0], m[0].includes(',') ? txt : txt.replace(/,/g, ''));
}

/** A page's shape while it loads (2026-11-18: skeletons, not a spinner or a blank page) */
export function PageSkeleton({ label = 'Loading' }) {
  return (
    <div className="page page-skeleton" role="status" aria-label={label}>
      <div className="pro-busy" role="presentation" />
      <div className="sk sk-title" /><div className="sk sk-sub" />
      <div className="sk-row">{[0, 1, 2, 3].map((i) => <div key={i} className="sk sk-card" />)}</div>
      <div className="sk sk-table">{Array.from({ length: 7 }, (_, i) => <div key={i} className="sk-line" />)}</div>
    </div>
  );
}

/** A tiny 7-day trend line for a figure card (2026-11-18); the last point is today */
export function Spark({ data }: any) {
  if (!data?.length || data.every((v: any) => !v)) return null;
  const max = Math.max(...data), min = Math.min(...data), span = max - min || 1, w = 84, h = 26;
  const pts = data.map((v: any, i: any) => [(i / (data.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)]);
  const line = pts.map(([x, y]: any) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      <polygon points={`0,${h} ${line} ${w},${h}`} />
      <polyline points={line} />
      <circle cx={pts.at(-1)[0]} cy={pts.at(-1)[1]} r="2.6" />
    </svg>
  );
}

/** A figure card. full: the whole amount when value is said short (UGX 1.2M, UI batch 3 B6): it is the card's tooltip
 *  and what screen readers say. The change and the "vs yesterday" line stay on one line (B2), the rest in the tooltip. */
export function Stat({ label, value, full, sub, tone, icon: Icon, delta, to, state, goodDown, spark, hint, more, card }: any) {
  const navigate = useNavigate();
  const go = to ? () => navigate(to, state ? { state } : undefined) : undefined;
  const short = full && full !== value;
  const d = delta != null && isFinite(delta) ? `${delta >= 0 ? '▲ +' : '▼ −'}${Math.abs(Math.round(delta))}%` : '';
  return (
    <div className={'card stat ' + (tone || '') + (to ? ' link' : '') + (/\balert\b/.test(tone || '') && Number(value) > 0 ? ' flagged' : '')} data-more={more} data-card={card} data-level={figureLevel(value, tone)} onClick={go} role={to ? 'link' : undefined} tabIndex={to ? 0 : undefined} onKeyDown={to ? (e) => e.key === 'Enter' && go!() : undefined} title={hint}>
      {Icon && <span className="stat-icon"><Icon size={20} /></span>}
      <small>{label}</small>
      <strong title={short ? full : undefined} aria-label={short ? full : undefined} data-full={short ? full : undefined}>{short ? value : <Money value={value} ms={700} />}</strong>
      {spark && <Spark data={spark} />}
      {(d || sub) && <span className="muted small stat-sub" title={typeof sub === 'string' ? (d ? d + ' ' : '') + sub : undefined}>
        {d && <span className={'delta ' + (delta >= 0 ? 'up' : 'down') + (goodDown ? ' inverse' : '')}>{d} </span>}
        {sub}
      </span>}
    </div>
  );
}

/** A page's side view (held sales, drafts, supplier prices): a button to open it, and "‹ back" while it is open
 *  (the owner's choice, 2026-11-15: a button instead of a tab) */
export function SubViews({ value, main, mainLabel, views, onChange }: any) {
  const cur = views.find(([k]: any) => k === value);
  if (value !== main && cur) return (
    <div className="subview-bar">
      <button data-act="plain" type="button" className="btn ghost sm" onClick={() => onChange(main)}><ChevronLeft size={16} />{mainLabel}</button>
      <h2>{cur[1]}</h2>
    </div>
  );
  return (
    <div className="list-filters end">
      {views.map(([k, label, n, Icon]: any) => <button data-act="plain" key={k} type="button" className={'btn sm ghost subview-btn' + (n > 0 ? ' has-count' : '')} onClick={() => onChange(k)}>{Icon && <Icon size={15} />}{label}{n > 0 && <span className="badge-count">{n}</span>}</button>)}
    </div>
  );
}

/** A small filter beside a page's search box (the owner's choice, 2026-11-15: filters, not a strip of tabs) */
export function FilterChips({ options, value, onChange, label = 'Show' }: any) {
  return (
    <div className="seg filter-chips" role="radiogroup" aria-label={label}>
      {options.map(([k, text, n]: any) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
          {text}{n != null && <span className="chip-count">{n.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, id }: any) {
  // each set of tabs moves and hides like columns (useTabOrder); named by its page and its tabs unless given an id
  const { pathname } = useLocation();
  const keys = tabs.map(([k]: any) => k);
  const order = useTabOrder(id || pathname.split('/')[1] + ':' + keys.join(','), keys, value);
  const byKey = Object.fromEntries(tabs);
  // phones show the tabs as one sideways-scrolling strip: keep the chosen one in view
  const ref = useRef<any>(null);
  useEffect(() => {
    const box = ref.current, on = box?.querySelector('.tab.active');
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    const l = on.offsetLeft - box.offsetLeft, r = l + on.offsetWidth;
    if (l < box.scrollLeft || r > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.max(0, l - 24);
  }, [value]);
  return (
    <div className="tabs" role="tablist" ref={ref}>
      {order.keys.map((k) => { const p = order.props(k, typeof byKey[k] === 'string' ? byKey[k] : 'this tab'); return <button key={k} type="button" role="tab" aria-selected={value === k} {...p} className={['tab', value === k ? 'active' : '', p.className].filter(Boolean).join(' ')} onClick={() => onChange(k)}>{byKey[k]}</button>; })}
      {order.menu}
    </div>
  );
}

/** "PDF" button: exports what is on screen inside `target` (a ref), or the rows given in `data` */
export function PdfButton({ target, title, subtitle, file, data, label = 'PDF', className = 'btn ghost tool-btn' }: any) {
  const { db, branch } = useStore();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const name = await pagePdf(target?.current || null, { title, subtitle, file, db, branchName: db.branches?.length > 1 ? branch?.name : '', data: typeof data === 'function' ? data() : data }); toast(`Saved ${name}`); }
    catch (e: any) { toast(e.message || 'The PDF could not be made', 'error'); }
    finally { setBusy(false); }
  };
  return <button type="button" className={className} onClick={go} disabled={busy} title="Download as PDF">{busy ? <Loader2 size={16} className="spin" /> : <FileDown size={16} />}<span className="tool-label">{label}</span></button>;
}

/** Download a receipt / proforma as a PDF */
export function ReceiptPdfButton({ sale, className = 'btn ghost', label = 'PDF' }: any) {
  const { db, fmt } = useStore();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const name = await receiptPdf(sale, { db, fmt }); toast(`Saved ${name}`); }
    catch (e: any) { toast(e.message || 'The PDF could not be made', 'error'); }
    finally { setBusy(false); }
  };
  return <button type="button" className={className} onClick={go} disabled={busy} title="Download the receipt as a PDF">{busy ? <Loader2 size={16} className="spin" /> : <FileDown size={16} />}{label}</button>;
}

/** 1.16.0 (the owner's clean-up, P): in tables the currency goes in the column heading ("Total (UGX)"); in each cell it
 *  stays in the text (read out, copied, printed) but out of sight, so the numbers stand alone and line up */
export const isMoney = (v: any, cur: any) => typeof v === 'string' && !!cur && v.startsWith(cur + ' ');
export function moneyCell(v: any, cur: any) {
  return isMoney(v, cur) ? <><span className="cur">{cur} </span>{v.slice(cur.length + 1)}</> : v;
}

/** 1.16.0 (the owner's clean-up): a page's CSV, PDF and other downloads behind one "Export" button. The choices stay in
 *  the page (hidden until opened), so a key or a script can still reach them. */
export function ExportMenu({ children, label = 'Download' }: any) {
  const [open, setOpen] = useState(false);
  const box = useRef<any>(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e: any) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e: any) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="export-menu" ref={box}>
      <button data-act="file" type="button" className="btn ghost export-btn tool-btn" title="Download: PDF, spreadsheet and more" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Download size={16} /><span className="tool-label">{label}</span><ChevronDown size={14} aria-hidden="true" /></button>
      <div className="export-drop" role="menu" hidden={!open} onClick={() => setOpen(false)}>{children}</div>
    </div>
  );
}

/** Where a table's tools go (29 Dec 2026, approved: one row of tools beside the title): a place in the page's own title row,
 *  and the Download menu already there, if any. head: null while looking, false when the page has no title row. */
export function useTitleRow(on = true, name = '') {
  const spot = useRef<any>(null);
  const [at, setAt] = useState<any>({ head: null, drop: null });
  useLayoutEffect(() => {
    const head = on && spot.current?.closest('.page')?.querySelector('.page-head');
    if (!head) { setAt({ head: false, drop: null }); return undefined; }
    const el = document.createElement('div');
    el.className = 'head-tools no-print'; el.dataset.for = name; head.append(el);
    setAt({ head: el, drop: head.querySelector('.export-drop') });
    return () => el.remove();
  }, [on, name]);
  return { spot, ...at };
}
/** Downloads offered from inside a page: they join the Download menu in its title row (or make one) */
export function HeadDownload({ children }: any) {
  const { spot, head, drop } = useTitleRow();
  const closeMenu = () => document.dispatchEvent(new MouseEvent('mousedown'));
  return <><span ref={spot} hidden />{drop ? createPortal(<span className="dl-more" onClick={closeMenu}>{children}</span>, drop) : head ? createPortal(<ExportMenu>{children}</ExportMenu>, head) : head === false ? <ExportMenu>{children}</ExportMenu> : null}</>;
}
/** A card that opens when its title is pressed. What is inside stays in the page, so settings search can find and open it. */
export function FoldCard({ title, icon: Icon, className = '', open = false, id, children }: any) {
  return (
    <details className={('card fold ' + className).trim()} id={id} open={open}>
      <summary><h3>{Icon && <Icon size={18} />}{title}</h3><ChevronDown size={18} className="fold-chev" aria-hidden="true" /></summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

/** A page's tip behind a small "?" (1.16.0, the owner's clean-up): nothing shows on its own; the "?" is always there,
 *  and opens the tip under it until it is closed */
export function PageTip({ id, title, children }: any) {
  const [open, setOpen] = useState(false);
  // 1.44 walk-through: the "?" sits beside the page's title instead of taking a line of its own (where the page has one)
  const spot = useRef<any>(null), tipBox = useRef<any>(null);
  useKeepOnScreen(tipBox, open);
  const [beside, setBeside] = useState<any>(null);
  useEffect(() => { setBeside(spot.current?.closest('.page')?.querySelector(':scope > .page-head h1') || null); }, []);
  const tip = (
    <span className="page-help" data-tip={id}>
      <button type="button" className="help-q" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Help: ${title}`} title={`Help: ${title}`}><HelpCircle size={16} /></button>
      {open && (
        <div className="page-tip" role="note" ref={tipBox}>
          <Lightbulb size={18} />
          <div className="grow"><strong>{title}</strong><div className="small">{children}</div></div>
          <button data-act="plain" type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </span>
  );
  return beside ? createPortal(tip, beside) : <span ref={spot} className="page-help-spot">{tip}</span>;
}

/** What kind of payment a method name is (for its colour): cash, momo, card, credit or '' (other) */
export function payKind(name: any, methods: any[] = []) {
  const m = methods.find((x) => x.name === name);
  const t = m?.type || '';
  if (t === 'cash' || t === 'momo' || t === 'credit') return t;
  if (/card|visa|master/i.test(name || '') || m?.id === 'card') return 'card';
  if (/momo|mobile money|airtel|mtn/i.test(name || '')) return 'momo';
  return /^cash$/i.test(name || '') ? 'cash' : '';
}
/** A payment method as a labelled colour chip (the label always shows: colour is never the only cue) */
export function PayChip({ name }: any) {
  const { db } = useStore();
  return <span className={'pay-chip ' + payKind(name, db.settings.paymentMethods || [])}>{name || '—'}</span>;
}

/** Page through a long list: "Show N per page" and page buttons. Returns the rows of the current page. */
export function usePages(rows: any, initial = 25) {
  const [size, setSize] = useState(initial);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(page, pages);
  return { rows: rows.slice((at - 1) * size, at * size), page: at, pages, size, setSize: (n: any) => { setSize(n); setPage(1); }, setPage, total: rows.length };
}
export function Pager({ p, sizes = [25, 50, 100] }: any) {
  if (p.total <= sizes[0]) return null;
  const nums = [...new Set<any>([1, p.page - 1, p.page, p.page + 1, p.pages])].filter((n) => n >= 1 && n <= p.pages).sort((a, b) => a - b);
  return (
    <div className="pager no-print">
      <label className="muted small">Show <select value={p.size} onChange={(e) => p.setSize(Number(e.target.value))}>{sizes.map((n: any) => <option key={n}>{n}</option>)}</select> per page · {((p.page - 1) * p.size + 1).toLocaleString()}–{Math.min(p.page * p.size, p.total).toLocaleString()} of {p.total.toLocaleString()}</label>
      <span className="pager-btns">
        <button data-act="plain" className="btn sm ghost" disabled={p.page === 1} onClick={() => p.setPage(p.page - 1)} aria-label="Previous page">‹</button>
        {nums.map((n, i) => <span key={n}>{i && n - nums[i - 1] > 1 ? <span className="muted"> … </span> : null}<button data-act="page" className={'btn sm ' + (n === p.page ? 'primary' : 'ghost')} aria-current={n === p.page ? 'page' : undefined} onClick={() => p.setPage(n)}>{n}</button></span>)}
        <button data-act="plain" className="btn sm ghost" disabled={p.page === p.pages} onClick={() => p.setPage(p.page + 1)} aria-label="Next page">›</button>
      </span>
    </div>
  );
}

/** Click-to-sort column headers: const s = useSort(rows, { date: (r) => r.date }, 'date'); <SortTh s={s} k="date">Date</SortTh>
 *  saveKey: the sort is kept on this device for that list (the shared table, 2026-11-26) */
const SORT_TEXT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const sortCompare = (x: any, y: any) => {
  if (x == null || x === '') return y == null || y === '' ? 0 : 1; // blanks last either way round
  if (y == null || y === '') return -1;
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  return SORT_TEXT.compare(String(x), String(y));
};
export function useSort(rows: any, keys: any, initial: any, dir = -1, saveKey: any) {
  const kept = saveKey ? deviceSettings().sorts?.[saveKey] : null;
  const [by, setBy] = useState(kept && (keys[kept.by] || kept.by === null) ? kept.by : initial);
  const [d, setD] = useState(kept?.dir === 1 || kept?.dir === -1 ? kept.dir : dir);
  const keep = (b: any, x: any) => { if (saveKey) setDevice({ sorts: { ...(deviceSettings().sorts || {}), [saveKey]: { by: b, dir: x } } }); };
  const get = keys[by];
  const sorted = useMemo(() => (get ? [...rows].sort((a, b) => {
    const x = get(a), y = get(b);
    if ((x == null || x === '') !== (y == null || y === '')) return sortCompare(x, y); // blanks stay last
    return sortCompare(x, y) * d;
  }) : rows), [rows, get, d]);
  return { rows: sorted, by, dir: d, sort: (k: any) => { if (k === by) { setD(-d); keep(by, -d); } else { const nd = k === initial ? dir : 1; setBy(k); setD(nd); keep(k, nd); } } };
}
export function SortTh({ s, k, children, className = '' }: any) {
  const on = s.by === k;
  return <th className={className + ' sortable'} aria-sort={on ? (s.dir > 0 ? 'ascending' : 'descending') : 'none'}><button type="button" className="th-sort" onClick={() => s.sort(k)}>{children}<span aria-hidden="true">{on ? (s.dir > 0 ? ' ▲' : ' ▼') : ' ↕'}</span></button></th>;
}

/**
 * Long lists draw their first rows at once and the rest a moment later, as a low-priority update that gives way to
 * taps and typing: a page with hundreds of rows opens as fast as a short one. Returns how many rows to draw now.
 */
export function useProgressive(total: any, first = 60, step = 80) {
  const [n, setN] = useState(first);
  useEffect(() => {
    if (total <= n) return;
    // a few rows at a time: drawing hundreds of rows at once is one long freeze the browser can't interrupt
    const go = () => startTransition(() => setN((x) => Math.min(total, x + step)));
    // @ts-expect-error: older browsers lack requestIdleCallback, so the check is real
    if (window.requestIdleCallback) { const id = requestIdleCallback(go, { timeout: 300 }); return () => cancelIdleCallback(id); }
    const id = setTimeout(go, 50); return () => clearTimeout(id);
  }, [total, n, step]);
  return Math.min(n, total);
}

/** A status in words, an icon and a colour (never colour alone): purchase orders and other records with a stage */
const STATUS_LOOK: Record<string, any> = {
  Requested: ['info', '?'], Draft: ['warn', '✎'], Sent: ['info', '➤'], Received: ['ok', '✓'], Pending: ['warn', '•'], Paid: ['ok', '✓'], Owing: ['warn', '!'], Refunded: ['muted', '↺'], Cancelled: ['muted', '×'],
};
export function StatusPill({ status }: any) {
  const [tone, mark] = STATUS_LOOK[status] || ['muted', '•'];
  return <span className={'status-pill ' + tone} data-status={status}><span aria-hidden="true">{mark}</span> {status}</span>;
}
