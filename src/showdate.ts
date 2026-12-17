// Dates shown the way the pharmacy writes them (This device → Date format: DD/MM/YYYY by default), never in the
// computer's own locale order: a Windows PC set to US English used to show 2 November as 11/2/2026 (1.14.0).
import { deviceSettings } from './device.ts';
import { formatDate } from './dateformat.ts';
import { localDate, dayOf } from './dates.ts';

const fmt = () => deviceSettings().dateFormat || 'dmy';
/** The locale for dates written with a month name (19 Nov 2026 or Nov 19, 2026), in the chosen order */
export const dateLocale = () => (fmt() === 'mdy' ? 'en-US' : 'en-GB');
/** A date (YYYY-MM-DD, an ISO time or a Date) in the chosen format; '' when there is none */
export const showDate = (v: any) => {
  if (v == null || v === '') return '';
  if (typeof v === 'string') return formatDate(dayOf(v), fmt());
  const d = v instanceof Date ? v : new Date(v); // a Date or milliseconds
  return Number.isNaN(d.getTime()) ? '' : formatDate(localDate(d), fmt());
};
/** A date and its time (24-hour HH:MM) */
export const showDateTime = (v: string | number | Date | null) => {
  if (v == null || v === '') return '';
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${showDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Friendly dates in lists (1.46): "Today", "Yesterday" and "Tomorrow" instead of the date, with the full date in the
 * tooltip (This device → Look → Today and Yesterday in lists; on by default). Printouts, PDFs and downloads keep the
 * full date. An automated browser (the tests) sees full dates unless the device setting says otherwise.
 */
export const friendlyOn = () => {
  const v = deviceSettings().friendlyDates;
  if (typeof v === 'boolean') return v;
  return !(typeof navigator !== 'undefined' && navigator.webdriver);
};
const dayDiff = (d: Date, now = new Date()) => {
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((a - b) / 864e5);
};
const asDate = (v: any) => {
  if (v == null || v === '') return null;
  // a plain day (YYYY-MM-DD) is that day where the pharmacy is, not midnight UTC
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10))) : v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
/** "Today", "Yesterday", "Tomorrow", else the date in the chosen format */
export const friendlyDate = (v: any, now = new Date()) => {
  const d = asDate(v);
  if (!d) return '';
  if (friendlyOn()) { const n = dayDiff(d, now); if (n === 0) return 'Today'; if (n === -1) return 'Yesterday'; if (n === 1) return 'Tomorrow'; }
  return showDate(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d);
};
/** "Today 14:05", "Yesterday 09:12", else the date and time */
export const friendlyDateTime = (v: any, now = new Date()) => {
  const d = asDate(v);
  if (!d) return '';
  return `${friendlyDate(d, now)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** just the word ("Today", "Yesterday", "Tomorrow") when it applies and friendly dates are on, else '' */
export const friendlyWord = (v: any, now = new Date()) => {
  const d = asDate(v);
  if (!d || !friendlyOn()) return '';
  return ({ 0: 'Today', [-1]: 'Yesterday', 1: 'Tomorrow' } as Record<number, string>)[dayDiff(d, now)] || '';
};
