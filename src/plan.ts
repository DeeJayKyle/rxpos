// A pharmacy's RxPOS plan and renewal (29 Nov 2026, from the UgaPOS / POSCream review). The owner sets it in the owner
// console; it reaches the pharmacy in its licence record. It only ever reminds: a plan that is due or overdue never
// locks anyone out, never stops a sale and never hides data. Pure, so the cloud and the app share it and the tests run it.

import { formatDate } from './dateformat.ts';

export const PLAN_PERIODS = [['year', 'a year'], ['quarter', 'a quarter'], ['month', 'a month']];
/** Days before and after the paid-until date when a reminder goes out (after it: every 7 days, for 90 days) */
export const REMIND_BEFORE = [30, 14, 7, 3, 1, 0];
export const GRACE_DAYS = 14;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: any, max: number | undefined) => String(v ?? '').trim().slice(0, max);

/** The plan as it is kept: only known fields, each checked */
export function cleanPlan(p: Record<string, any> = {}) {
  const price = Math.max(0, Math.round(Number(p.price) || 0));
  return {
    name: text(p.name, 40),
    price,
    currency: /^[A-Z]{3}$/.test(String(p.currency || '').toUpperCase()) ? String(p.currency).toUpperCase() : 'UGX',
    period: PLAN_PERIODS.some(([k]) => k === p.period) ? p.period : 'year',
    paidUntil: DAY.test(String(p.paidUntil || '')) ? String(p.paidUntil) : '',
    contactPhone: text(p.contactPhone, 20).replace(/[^\d+ ]/g, ''),
    contactEmail: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text(p.contactEmail, 120)) ? text(p.contactEmail, 120) : '',
    reminders: p.reminders !== false,
  };
}

/** Whole days from [today] to [day] (both YYYY-MM-DD) */
export const daysBetween = (today: string, day: string) => Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 864e5);

/**
 * The paid-until date after one more period is paid: from the date it had, or from today when that has passed
 * (nobody pays for days already gone). A month from 31 January is the last day of February.
 */
export function nextPaidUntil(paidUntil: string, period: string, today: string) {
  const from = DAY.test(String(paidUntil || '')) && paidUntil > today ? paidUntil : today;
  const [y, m, d] = from.split('-').map(Number);
  const months = m - 1 + (period === 'month' ? 1 : period === 'quarter' ? 3 : 12);
  const last = new Date(Date.UTC(y, months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, months, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Where a plan stands on [today]: none (no date set), ok, due (within 30 days), grace (up to 14 days overdue),
 * overdue (later than that). daysLeft is negative once the date has passed.
 */
export function planState(plan: any, today: any) {
  if (!plan?.paidUntil || !DAY.test(plan.paidUntil)) return { state: 'none', daysLeft: null };
  const daysLeft: any = daysBetween(today, plan.paidUntil);
  const state = daysLeft > 30 ? 'ok' : daysLeft >= 0 ? 'due' : daysLeft >= -GRACE_DAYS ? 'grace' : 'overdue';
  return { state, daysLeft };
}

/** Is [today] a day to remind this pharmacy? */
export function reminderDue(plan: any, today: any) {
  if (!plan || plan.reminders === false) return false;
  const { state, daysLeft } = planState(plan, today);
  if (state === 'none') return false;
  if (daysLeft >= 0) return REMIND_BEFORE.includes(daysLeft);
  return -daysLeft <= 90 && -daysLeft % 7 === 0;
}

const money = (plan: any) => (plan.price ? `${plan.currency} ${plan.price.toLocaleString('en-US')}` : '');
const when = (daysLeft: any) => (daysLeft === 0 ? 'today' : daysLeft === 1 ? 'tomorrow' : daysLeft > 0 ? `in ${daysLeft} days` : `${-daysLeft} day${daysLeft === -1 ? '' : 's'} ago`);

/** One line for the app's banner and the owner console */
export function planLine(plan: any, today: any) {
  const { state, daysLeft } = planState(plan, today);
  if (state === 'none') return '';
  if (plan.name === 'Free trial') return daysLeft >= 0
    ? `Your RxPOS free trial ends ${when(daysLeft)}, on ${formatDate(plan.paidUntil)}.`
    : `Your RxPOS free trial ended ${when(daysLeft)}, on ${formatDate(plan.paidUntil)}. Everything keeps working; please choose a plan to keep updates and support.`;
  const what = plan.name ? `Your RxPOS plan (${plan.name})` : 'Your RxPOS plan';
  if (daysLeft >= 0) return `${what} is paid until ${formatDate(plan.paidUntil)}: renewal is due ${when(daysLeft)}${plan.price ? ` (${money(plan)})` : ''}.`;
  return `${what} was due for renewal ${when(daysLeft)}, on ${formatDate(plan.paidUntil)}${plan.price ? ` (${money(plan)})` : ''}. Everything keeps working; please renew to keep updates and support.`;
}

/** The reminder message (email and SMS) */
export function reminderText(pharmacy: any, plan: any, today: any, support: Record<string, any> = {}) {
  const contact = [support.phone && `call or WhatsApp ${support.phone}`, support.email && `email ${support.email}`].filter(Boolean).join(', or ');
  return [`${pharmacy}: ${planLine(plan, today)}`, contact ? `To renew, ${contact}.` : 'To renew, contact your RxPOS provider.', 'Nothing stops working while you renew. RxPOS'].join(' ');
}
