// Forms, UI batch 3 (D). The Flutter app has the same in rxpos_flutter/lib/core/presentation/form_kit.dart.
//   MoneyInput  D5: "UGX" in front and thousand commas while typing; the value stays a number
//   PhoneInput  D6: 0772 123 456 as it is typed, a tick when it can take WhatsApp / SMS (normalizePhone)
//   Help        D3: a small (?) beside a tricky field with a one-sentence popover
//   checkField  D1: the checks a field gets when it is left (and on typing after its first error)
import { slowNet } from './slownet.ts';
import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle, Check, CalendarDays, ChevronDown } from 'lucide-react';
import { normalizePhone } from './store.tsx';
import { safeFileUrl } from './safeurl.ts';
import { uploadAttachment } from './attach.tsx';
import { DateInput, useDateFormat } from './fields.tsx';
import { formatDate } from './dateformat.ts';
import { useKeepOnScreen } from './keeponscreen.ts';

/** 1234567.5 → "1,234,567.5" while typing (the decimals typed are kept as typed) */
export function groupDigits(text: any) {
  const s = String(text ?? '').replace(/[^\d.]/g, '');
  const [int, ...dec] = s.split('.');
  const g = (int || '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec.length ? `${g || '0'}.${dec.join('').slice(0, 2)}` : g;
}
export const moneyValue = (text: any) => { const n = Number(String(text ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };

/** D5: an amount: the currency in front, commas as it is typed, onChange gets a number (or '' when empty) */
export function MoneyInput({ value, onChange, currency = '', id, className = '', inputRef, onBlur, ...rest }: any) {
  const [text, setText] = useState(() => (value === '' || value == null ? '' : groupDigits(String(value))));
  const last = useRef(value);
  const [minus, setMinus] = useState(false); // 2026-12 audit: a minus sign was dropped without a word (−5,000 became 5,000)
  // a value changed from outside (a preset, a reset) shows as it is
  useEffect(() => { if (value !== last.current) { last.current = value; setText(value === '' || value == null ? '' : groupDigits(String(value))); } }, [value]);
  return (
    <span className={'money-input ' + className}>
      {currency && <span className="money-cur" aria-hidden="true">{currency}</span>}
      <input {...rest} ref={inputRef} id={id} type="text" inputMode="decimal" autoComplete="off" value={text}
        onBlur={(e) => { setMinus(false); onBlur?.(e); }}
        onChange={(e) => { if (/[-−]/.test(e.target.value)) setMinus(true); const t = groupDigits(e.target.value); setText(t); const v = t === '' ? '' : moneyValue(t); last.current = v; onChange(v); }} />
      {minus && <small className="minus-note" role="status">Amounts have no minus sign: this is saved as {text || 'a plain amount'}</small>}
    </span>
  );
}

/** "0772123456" → "0772 123 456"; "+256772123456" → "+256 772 123 456" */
export function formatPhone(text: any) {
  const s = String(text ?? '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  if (s.startsWith('+')) { const d = s.slice(1); return ('+' + [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9), d.slice(9)].filter(Boolean).join(' ')).trim(); }
  return [s.slice(0, 4), s.slice(4, 7), s.slice(7)].filter(Boolean).join(' ');
}
/** A phone that can take WhatsApp / SMS: normalizes to a full international number */
export const phoneOk = (text: any) => { const n = normalizePhone(text).replace(/\D/g, ''); return n.startsWith('256') ? n.length === 12 : n.length >= 11 && n.length <= 15; };

/** D6: a phone number formatted as it is typed, with a tick once it can take WhatsApp / SMS */
export function PhoneInput({ value, onChange, id, className = '', ...rest }: any) {
  const ok = !!value && phoneOk(value);
  return (
    <span className={'phone-input ' + className}>
      <input {...rest} id={id} type="tel" inputMode="tel" autoComplete="tel" value={formatPhone(value)} onChange={(e) => onChange(formatPhone(e.target.value))} />
      {ok && <span className="phone-ok" title="Can take WhatsApp and SMS" aria-label="Valid for WhatsApp and SMS"><Check size={14} /></span>}
    </span>
  );
}

/** D3: a (?) with a one-sentence explanation, shown on hover, focus or tap */
export function Help({ text }: any) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="help-tip" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" className="help-btn" aria-label="What is this?" aria-describedby={open ? id : undefined} aria-expanded={open}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}><HelpCircle size={14} /></button>
      {open && <span role="tooltip" id={id} className="help-pop">{text}</span>}
    </span>
  );
}

/** The help sentences of the tricky settings and fields (D3), one place for both apps' wording */
export const HELP = {
  reorder: 'When stock falls to this number, the medicine shows as low and goes on the reorder list.',
  fefo: 'First expiry, first out: the till sells the batch that expires soonest, so older stock goes before it expires.',
  blind: 'The cashier counts the cash without seeing what the till expects, so the count is honest; the difference shows after.',
  wholesale: 'The price for wholesale customers (clinics, other pharmacies); the wholesale till uses it instead of the retail price.',
  tax: 'The standard VAT rate (18% in Uganda), added at the till only to medicines and items in the standard-rate VAT category. Leave 0 if the pharmacy is not VAT-registered.',
  taxCategory: 'Most medicines are VAT-exempt in Uganda; sundries such as cosmetics, supplements and devices are standard-rated. Check with URA or your accountant when unsure.',
  defaultTax: 'The VAT category of medicines not yet given one in Medicines. Standard rate keeps sales as they were before per-item VAT.',
  credit: 'The most this client may owe. A sale on credit that would go over it needs a manager.',
  markup: 'Added to the cost to suggest a selling price when stock is received.',
  expiryWarn: 'How many days before expiry a batch shows as expiring soon.',
  refundApprove: 'Refunds above this amount need a manager’s PIN or password, unless a manager does the refund.',
};

/** D1: the message for a field's value, or '' when it is fine. f: { label, required, type, min, validate(value, rec) } */
export function checkField(f: any, value: any, rec: Record<string, any> = {}) {
  const empty = value === '' || value == null || (typeof value === 'string' && !value.trim());
  if (f.required && empty) return `${f.label} is needed`;
  if (empty) return '';
  if ((f.type === 'number' || f.type === 'money') && (!isFinite(Number(String(value).replace(/,/g, ''))) || Number(String(value).replace(/,/g, '')) < (f.min ?? 0))) return `${f.label} must be ${f.min ?? 0} or more`;
  if (f.type === 'phone' && !phoneOk(value)) return 'Not a full phone number (e.g. 0772 123 456)';
  if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value))) return 'Not an email address';
  return f.validate?.(value, rec) || '';
}

/** A picture made small for a medicine (UI batch 3, A5): at most 256 px on its longer side, WebP (JPEG where the
 *  browser can't write WebP) */
export async function smallPicture(file: any, max = 256) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const blob: any = await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
  const type = blob?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const out = type === 'image/webp' ? blob : await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  return new File([out], 'medicine.' + (type === 'image/webp' ? 'webp' : 'jpg'), { type });
}

/** A5: a medicine's photo, or its first letter when it has none (till tiles, search results, the form) */
export function MedThumb({ p, base, size = 36 }: any) {
  const url = p?.photo && !slowNet() ? safeFileUrl(base, p.photo) : null; // slow connection: the letter (src/slownet.ts)
  const [broken, setBroken] = useState(false);
  if (url && !broken) return <img className="med-thumb" src={url} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} style={{ '--sz': size + 'px' }} />;
  // the letter is drawn by CSS (data-initial): it stays out of the tile's text and what screen readers say
  return <span className="med-thumb initial" aria-hidden="true" data-initial={String(p?.name || '?').trim().charAt(0).toUpperCase()} style={{ '--sz': size + 'px' }} />;
}

/** A5: the Photo field of the medicine form: take one with the camera or choose a file; kept small, stored with the
 *  pharmacy's files (as prescription scans are), the record holds only its address */
export function PhotoField({ value, onChange, cfg, name }: any) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = async (file: any) => {
    if (!file) return;
    setBusy(true); setErr('');
    try { const small = await smallPicture(file); const up = await uploadAttachment(cfg, small, small.name); onChange(up.path); }
    catch (e: any) { setErr(e.message || 'The photo could not be saved'); }
    finally { setBusy(false); }
  };
  return (
    <span className="photo-field">
      <MedThumb p={{ name, photo: value }} base={cfg?.url} size={56} />
      <label data-act="file" className="btn sm ghost">{busy ? 'Saving…' : value ? 'Change photo' : 'Add a photo'}
        <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => pick(e.target.files?.[0])} aria-label="Photo of the medicine" /></label>
      {value && !busy && <button data-act="stop" type="button" className="btn sm ghost" onClick={() => onChange('')}>Remove</button>}
      {err && <small className="field-error" role="alert">{err}</small>}
    </span>
  );
}

const ymd = (d: any) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** E5: the date presets, worked out for today: [id, label, from, to] */
export function rangePresets(now = new Date()) {
  const day = (n: any) => { const d = new Date(now); d.setDate(d.getDate() + n); return ymd(d); };
  const first = new Date(now.getFullYear(), now.getMonth(), 1), lastStart = new Date(now.getFullYear(), now.getMonth() - 1, 1), lastEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  return [['today', 'Today', day(0), day(0)], ['yesterday', 'Yesterday', day(-1), day(-1)], ['7d', '7 days', day(-6), day(0)],
    ['month', 'This month', ymd(first), day(0)], ['last', 'Last month', ymd(lastStart), ymd(lastEnd)]];
}

/** E5: one date-range control everywhere; 1.16.0 (the owner's clean-up): one button that says the dates ("This month",
 *  "1 Nov – 19 Nov 2026") and opens the choices: All, Today, Yesterday, 7 days, This month, Last month, and the two
 *  dates of a custom range. value { from, to } ('' = open); onChange({ from, to }) */
export function DateRange({ from = '', to = '', onChange, allowAll = true, label = 'Dates' }: any) {
  const presets = rangePresets();
  const hit = presets.find(([, , f, t]) => f === from && t === to);
  const cur = hit ? hit[0] : !from && !to && allowAll ? 'all' : 'custom';
  const fmt = useDateFormat();
  const [open, setOpen] = useState(false);
  const box = useRef<any>(null), pop = useRef<any>(null);
  useKeepOnScreen(pop, open);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e: any) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e: any) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const shown = hit ? hit[1] : cur === 'all' ? 'All dates' : `${from ? formatDate(from, fmt) : '…'} – ${to ? formatDate(to, fmt) : '…'}`;
  const pick = (k: any) => {
    if (k === 'all') onChange({ from: '', to: '' });
    else { const p = presets.find(([x]) => x === k); onChange({ from: p![2], to: p![3] }); }
    setOpen(false);
  };
  return (
    <div className="date-range" role="group" aria-label={label} ref={box}>
      <button data-act="view" type="button" className="btn range-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={label}>
        <CalendarDays size={16} aria-hidden="true" /><span>{shown}</span><ChevronDown size={15} aria-hidden="true" />
      </button>
      <div className="range-pop" ref={pop} hidden={!open} role="dialog" aria-label={label}>
        <div className="range-presets" role="listbox" aria-label={label + ': quick choice'}>
          {allowAll && <button type="button" role="option" aria-selected={cur === 'all'} className={cur === 'all' ? 'on' : ''} data-range="all" onClick={() => pick('all')}>All dates</button>}
          {presets.map(([k, l]) => <button key={k} type="button" role="option" aria-selected={cur === k} className={cur === k ? 'on' : ''} data-range={k} onClick={() => pick(k)}>{l}</button>)}
        </div>
        {/* Custom: the two dates, to type or pick */}
        <div className="range-custom">
          <span className="muted small">Custom</span>
          <DateInput aria-label="From" title="From" value={from} max={to || undefined} onChange={(v: any) => onChange({ from: v, to })} />
          <span className="muted" aria-hidden="true">–</span>
          <DateInput aria-label="To" title="To" value={to} min={from || undefined} onChange={(v: any) => onChange({ from, to: v })} />
        </div>
      </div>
    </div>
  );
}
