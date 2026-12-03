// Date helpers, in this device's local time (Uganda is UTC+3, so UTC dates would roll over at 3 am).
// Pure and dependency-free so they can be unit-tested on their own (review Phase 1.8). Re-exported from store.jsx,
// so existing `import { daysUntil, today, ... } from './store.jsx'` keeps working.
const pad2 = (n: number): string => String(n).padStart(2, '0');
/** YYYY-MM-DD of a moment in this device's local time */
export const localDate = (d: Date | string | number = new Date()): string => { const x = new Date(d); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`; };
export const today = (): string => localDate();
/** The local day a record belongs to: plain dates ("2026-10-15") stay as they are, timestamps are converted */
export const dayOf = (v: unknown): string => { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : s ? localDate(s) : ''; };
export const monthOf = (v: unknown): string => dayOf(v).slice(0, 7);
// today's midnight, worked out once a minute at most (daysUntil runs for every medicine in long lists)
let midnight = { at: 0, ms: 0 };
const todayMs = (): number => { const n = Date.now(); if (n - midnight.at > 60000) midnight = { at: n, ms: new Date(today()).getTime() }; return midnight.ms; };
export const daysUntil = (date: Date | string | number): number => Math.ceil((new Date(date).getTime() - todayMs()) / 864e5);
export const daysSince = (date: Date | string | number): number => Math.floor((Date.now() - new Date(date).getTime()) / 864e5);
