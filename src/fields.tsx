// Inputs shared by the stock screens: a date box in the pharmacy's chosen format (This device → Dates) and a medicine
// picker you can type into (in-stock medicines first).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Plus, Search } from 'lucide-react';
import { deviceSettings, onDevice } from './device.ts';
import { formatDate, parseDate, parseExpiry, datePlaceholder } from './dateformat.ts';
import { searchProducts } from './search.ts';

/** The date format this device uses (re-renders when it changes) */
export function useDateFormat() {
  const [fmt, setFmt] = useState(deviceSettings().dateFormat || 'dmy');
  useEffect(() => onDevice((d: any) => setFmt(d.dateFormat || 'dmy')), []);
  return fmt;
}

/**
 * A date typed in the chosen format, or picked from the calendar. `value`/`onChange` are YYYY-MM-DD. `monthYear` lets
 * an expiry be typed as 06/2028 (the last day of June 2028).
 */
export function DateInput({ value, onChange, min, max, monthYear = false, ...rest }: any) {
  const fmt = useDateFormat();
  const [text, setText] = useState<any>(formatDate(value, fmt));
  const [bad, setBad] = useState(false);
  const pickerRef = useRef<any>(null);
  useEffect(() => { setText(formatDate(value, fmt)); setBad(false); }, [value, fmt]);
  // an expiry (monthYear) is read whatever its format: 06/2028, JUN 2028, 30/06/2028, 062028… (dateformat.js parseExpiry)
  const read = (t: any): any => (monthYear ? parseExpiry(t, fmt) : parseDate(t, fmt));
  const commit = () => {
    const iso = read(text);
    if (iso === null || (iso && ((min && iso < min) || (max && iso > max)))) { setBad(true); return; }
    setBad(false);
    if (iso !== (value || '')) onChange(iso); else setText(formatDate(value, fmt));
  };
  const why = bad ? (read(text) === null ? (monthYear ? 'Could not read this expiry: try 06/2028, JUN 2028 or 30/06/2028' : `Type the date as ${datePlaceholder(fmt, monthYear)}`) : min && read(text) < min ? 'This date is in the past' : 'This date is in the future') : '';
  return (
    <span className={'date-input' + (bad ? ' bad' : '')}>
      <input {...rest} type="text" inputMode="numeric" value={text} placeholder={datePlaceholder(fmt, monthYear)} title={why || datePlaceholder(fmt, monthYear)}
        onChange={(e) => {
          const t = e.target.value; setText(t); setBad(false);
          // a complete date (4-digit year, or YYYY-MM-DD) is kept at once; anything shorter waits for Enter or leaving the box
          // (an expiry typed as digits only, 30062028, waits too: 300620 could already be read as a date)
          const done = monthYear ? /[^0-9]\d{4}\s*$|^\d{4}-\d{1,2}(-\d{1,2})?$/.test(t.trim()) : /\d{4}\s*$|^\d{4}-\d{1,2}-\d{1,2}$/.test(t.trim());
          const iso = done ? read(t) : null;
          if (iso && ((min && iso < min) || (max && iso > max))) setBad(true); // complete but outside the allowed dates: red at once
          else if (iso && iso !== (value || '')) onChange(iso);
        }} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} aria-invalid={bad || undefined} />
      <button type="button" className="icon-btn sm" tabIndex={-1} disabled={rest.disabled} title="Pick from the calendar" aria-label="Pick from the calendar"
        onClick={() => { try { pickerRef.current?.showPicker(); } catch { pickerRef.current?.focus(); } }}><CalendarDays size={15} /></button>
      <input ref={pickerRef} type="date" className="date-native" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max} onChange={(e) => onChange(e.target.value)} />
      {bad && <small className="date-why text-danger">{why}</small>}
    </span>
  );
}

/**
 * Choose a medicine by typing: name, generic or barcode, every word; medicines in stock come first, with their stock.
 * `extra` adds rows above the results (e.g. "New medicine"). Calls onPick(id).
 */
const COLLATOR = new Intl.Collator();

export function MedicinePicker({ products, value, onPick, placeholder = 'Search medicine…', onNew, newLabel }: any) {
  const current = value ? products.find((p: any) => p.id === value) : null;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<any>(null);
  const box = useRef<any>(null);
  // A–Z once per medicine list (and only once the list is opened): sorting thousands of names with localeCompare on
  // every opening made Add Stock slow to open; one Collator is many times faster and gives the same order
  const az = useMemo(() => (open ? products.slice().sort((x: any, y: any) => COLLATOR.compare(x.name, y.name)) : null), [open && products]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => {
    if (!open) return [];
    const typed = q.trim();
    const found = typed ? searchProducts(products, q) : az || products;
    // in stock first, then the rest; each group keeps the search ranking (or A–Z when nothing is typed)
    const inStock: any[] = [], rest: any[] = [];
    for (const p of found) ((p.stock > 0 || p.totalStock > 0) ? inStock : rest).push(p);
    return [...inStock, ...rest].slice(0, 60);
  }, [open, q, products, az]);
  const rows: any[] = [...list.map((p) => ({ p })), ...(onNew ? [{ add: true }] : [])];
  useEffect(() => setHi(0), [q]);
  // drops down from the line's own box; where there's more room above (a line near the bottom of a phone's screen),
  // it opens upwards instead, and it is never wider or taller than the screen
  const place = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth, vh = window.visualViewport?.height || window.innerHeight;
    const width = Math.min(Math.max(r.width, 420), vw - 16), left = Math.max(8, Math.min(r.left, vw - width - 8));
    const below = vh - r.bottom - 8, above = r.top - 8, up = below < 220 && above > below;
    setPos({ left, width, ...(up ? { bottom: vh - r.top + 2, maxHeight: Math.min(320, above) } : { top: r.bottom + 2, maxHeight: Math.min(320, Math.max(140, below)) }) });
  };
  useEffect(() => {
    if (!open) return undefined;
    place();
    const close = (e: any) => { if (!box.current?.contains(e.target) && !e.target.closest?.('.med-pick-list')) setOpen(false); };
    window.addEventListener('scroll', place, true); window.addEventListener('resize', place); document.addEventListener('mousedown', close);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); document.removeEventListener('mousedown', close); };
  }, [open]);
  const choose = (row: any) => { if (!row) return; setOpen(false); setQ(''); if (row.add) onNew(q.trim()); else onPick(row.p.id); };
  const key = (e: any) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(rows.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { if (open && rows.length) { e.preventDefault(); choose(rows[hi]); } }
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="med-pick" ref={box}>
      <Search size={14} className="med-pick-icon" aria-hidden="true" />
      <input role="combobox" aria-expanded={open} aria-autocomplete="list" aria-label="Medicine" placeholder={current ? current.name : placeholder}
        value={open ? q : current ? current.name : ''} onFocus={() => { setOpen(true); setQ(''); }} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={key} />
      {/* the list is drawn on the page itself (a portal), placed at the line's box: inside a card with a glass blur
          (backdrop-filter) or a scrolling table, a fixed list was placed against the card and cut off, so typing on a
          line seemed to show nothing */}
      {open && pos && createPortal(
        <div className="med-pick-list" role="listbox" style={{ position: 'fixed', ...pos }}>
          {rows.map((r, i) => r.add ? (
            <button type="button" key="add" role="option" aria-selected={i === hi} className={'med-pick-row add' + (i === hi ? ' hi' : '')} onMouseDown={(e) => { e.preventDefault(); choose(r); }}>
              <Plus size={14} /> {newLabel ? newLabel(q.trim()) : `New medicine${q.trim() ? `: “${q.trim()}”` : ''}`}
            </button>
          ) : (
            <button type="button" key={r.p.id} role="option" aria-selected={i === hi} className={'med-pick-row' + (i === hi ? ' hi' : '') + (r.p.id === value ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); choose(r); }}>
              <span>{r.p.name}{r.p.generic ? <small className="muted"> · {r.p.generic}</small> : null}</span>
              <small className={r.p.stock > 0 ? 'stock-in' : 'muted'}>{r.p.stock > 0 ? `${r.p.stock} in stock` : 'none in stock'}</small>
            </button>
          ))}
          {!list.length && <div className="med-pick-empty muted small">No medicine matches “{q}”.</div>}
        </div>,
        document.body,
      )}
    </div>
  );
}
