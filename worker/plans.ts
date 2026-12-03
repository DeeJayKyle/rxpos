// Plans and renewals (29 Nov 2026, from the UgaPOS / POSCream review): the owner keeps each pharmacy's plan and
// paid-until date in the owner console (tenants.plan); the pharmacy sees it in its licence record; and every evening the
// cloud reminds the pharmacies whose renewal is near or past (src/plan.ts says which days), by email and SMS, and sends
// the owner one list of them. Reminders never lock, stop or hide anything. The support details (owner_config 'support')
// are what the reminders and the app's Get help sheet show.

import { cleanPlan, reminderDue, reminderText, planState } from '../src/plan.ts';
import { sendAlert, alertRecipient } from './email.ts';
import { eatDay } from './summary.ts';

const text = (v: any, max: number | undefined) => String(v ?? '').trim().slice(0, max);

/** The support details as kept: a phone (also WhatsApp), an email, opening hours, and whether to offer AnyDesk */
export function cleanSupport(s: Record<string, any> = {}) {
  return {
    phone: text(s.phone, 20).replace(/[^\d+ ]/g, ''),
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text(s.email, 120)) ? text(s.email, 120) : '',
    hours: text(s.hours, 80),
    remote: s.remote !== false,
  };
}

export async function readSupport(db: any) {
  const row = await db.prepare("SELECT v FROM owner_config WHERE k = 'support'").first().catch(() => null);
  try { return cleanSupport(row ? JSON.parse(row.v) : {}); } catch { return cleanSupport({}); }
}
export async function saveSupport(db: any, s: any) {
  const clean = cleanSupport(s);
  await db.prepare("INSERT INTO owner_config (k, v) VALUES ('support', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(JSON.stringify(clean)).run();
  return clean;
}

export const planOf = (t: any) => { try { return t?.plan ? cleanPlan(JSON.parse(t.plan)) : null; } catch { return null; } };

/**
 * Tonight's renewal reminders. sms(phone, message) → { sent, error } sends with the owner's own SMS keys.
 * dry: work out who would be reminded and what they would read, send nothing.
 */
export async function planReminders(env: any, { now = new Date(), dry = false, sms = null }: Record<string, any> = {}) {
  const db = env.DB;
  const { day } = eatDay(now);
  const support = await readSupport(db);
  const tenants = (await db.prepare("SELECT id, name, status, plan FROM tenants WHERE (status IS NULL OR status = 'active') AND plan IS NOT NULL").all()).results;
  const out = [];
  for (const t of tenants) {
    try {
      const plan = planOf(t);
      if (!plan || !reminderDue(plan, day)) continue;
      const message = reminderText(t.name, plan, day, support);
      let emailed = false, texted = 0, error = '';
      if (!dry) {
        if (plan.contactEmail) emailed = await sendAlert(env, plan.contactEmail, `${t.name}: RxPOS renewal ${plan.paidUntil}`, message);
        if (plan.contactPhone && sms) { const r = await sms(plan.contactPhone, message).catch((e: any) => ({ sent: 0, error: e.message })); texted = r.sent || 0; error = r.error || ''; }
      }
      out.push({ tenant: t.id, name: t.name, ...planState(plan, day), paidUntil: plan.paidUntil, emailed, texted, error, message });
    } catch (e: any) { out.push({ tenant: t.id, error: e.message }); }
  }
  // the owner's own list, so no renewal is missed even when a pharmacy has no contact details
  if (!dry && out.length) {
    const to = await alertRecipient(env);
    const lines = out.filter((r: any) => r.paidUntil).map((r: any) => `• ${r.name}: paid until ${r.paidUntil} (${r.daysLeft >= 0 ? `${r.daysLeft} days left` : `${-r.daysLeft} days overdue`})${r.emailed || r.texted ? ' · reminded' : ' · no contact details: please call them'}`);
    if (to && lines.length) await sendAlert(env, to, `RxPOS renewals: ${lines.length} pharmacy${lines.length === 1 ? '' : ' pharmacies'} to follow up`, ['Renewals due or overdue today:', '', ...lines].join('\n'));
  }
  return out;
}
