// The calendar link other calendars subscribe to (split out of worker/index.ts, 2026-12; code unchanged)
import { hmacKey, te, b64url, tenantById, cors } from './index.ts';
import CATALOG from '../src/data/catalog.json' with { type: 'json' };


// ---------- calendar feed (subscribe in Google Calendar, Outlook or the phone's calendar) ----------
export async function calendarSig(env: any, tenant: string) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), te.encode('calendar:' + tenant));
  return b64url(sig).slice(0, 24);
}

const icsText = (s: string) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

const icsDate = (d: string) => d.replace(/-/g, '');

const addDays = (date: string | number | Date, n: number) => new Date(new Date(date).getTime() + n * 864e5).toISOString().slice(0, 10);


export async function calendarFeed(env: any, tenant: string) {
  const db = env.DB;
  const t = await tenantById(env, tenant);
  const rows = async (table: string) => (await db.prepare('SELECT rec FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0').bind(tenant, table).all()).results.map((r: any) => JSON.parse(r.rec)).filter(Boolean);
  const today = new Date().toISOString().slice(0, 10);
  const horizon = addDays(today, 365);
  const ev = [];
  for (const e of await rows('events')) if (e.date) ev.push({ uid: 'ev-' + e.id, date: e.date, time: e.time, end: e.endTime, title: e.title, notes: e.notes, repeat: ['daily', 'weekly', 'monthly', 'yearly'].includes(e.repeat) ? e.repeat : '' });
  const customers = new Map<any, any>((await rows('customers')).map((c: any) => [c.id, c.name]));
  // 2026-11 audit: a pharmacy can choose initials and no medicines in the feed (it lives in phones' calendars)
  const privateFeed = JSON.parse(t?.secrets || '{}').calendarPrivate !== false; // 2026-12 audit: initials only unless the pharmacy chose names
  const initials = (n: unknown) => String(n || '').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + '.').join(' ') || 'patient';
  for (const p of await rows('prescriptions')) {
    if (!p.refillDays || p.status !== 'Dispensed') continue;
    const due = addDays(p.dispensedOn || p.date, Number(p.refillDays));
    const who = customers.get(p.customerId);
    if (due >= addDays(today, -30) && due <= horizon) ev.push({ uid: 'rx-' + p.id + '-' + due, date: due, title: `Refill due: ${privateFeed ? initials(who) : who || 'patient'}`, notes: privateFeed ? '' : p.medications });
  }
  // Expiring stock (only batches that still have stock)
  const { results: stock } = await db.prepare("SELECT json_extract(rec, '$.batchId') b, SUM(json_extract(rec, '$.qty')) q FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 GROUP BY b HAVING q > 0").bind(tenant).all();
  const inStock = new Map<any, any>(stock.map((s: any) => [s.b, s.q]));
  const batches = (await rows('batches')).filter((b: any) => b.expiry && b.expiry <= addDays(today, 180) && b.expiry >= addDays(today, -7) && inStock.get(b.id) > 0);
  if (batches.length) {
    const ids = [...new Set<any>(batches.map((b: any) => b.productId))];
    const names = new Map<any, any>();
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const { results } = await db.prepare(`SELECT id, json_extract(rec, '$.name') name FROM records WHERE tenant = ?1 AND t = 'products' AND id IN (${chunk.map((_, j) => '?' + (j + 2)).join(',')})`).bind(tenant, ...chunk).all();
      for (const r of results) names.set(r.id, r.name);
    }
    for (const id of ids) if (!names.has(id) && /^cat-\d+$/.test(id)) names.set(id, CATALOG.rows[Number(id.slice(4)) - 1]?.[0]); // built-in catalog
    for (const b of batches) ev.push({ uid: 'exp-' + b.id, date: b.expiry, title: `Expires: ${names.get(b.productId) || 'medicine'} (batch ${b.batch}, ${inStock.get(b.id)} left)` });
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RxPOS//Pharmacy calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText((t?.name || 'Pharmacy') + ' · RxPOS')}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const e of ev) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@rxpos`, `DTSTAMP:${stamp}`);
    if (e.time && !/^\d{2}:\d{2}$/.test(e.time)) e.time = ''; // only a clock time goes into DTSTART (2026-11 audit)
    if (e.end && !/^\d{2}:\d{2}$/.test(e.end)) e.end = '';
    if (e.time) {
      const start = icsDate(e.date) + 'T' + e.time.replace(':', '') + '00';
      const endT = e.end && e.end > e.time ? e.end : `${String(Math.min(23, Number(e.time.slice(0, 2)) + 1)).padStart(2, '0')}${e.time.slice(2)}`;
      lines.push(`DTSTART:${start}`, `DTEND:${icsDate(e.date)}T${endT.replace(':', '')}00`);
    } else lines.push(`DTSTART;VALUE=DATE:${icsDate(e.date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(e.date, 1))}`);
    if (e.repeat) lines.push(`RRULE:FREQ=${e.repeat.toUpperCase()}`);
    lines.push(`SUMMARY:${icsText(e.title)}`);
    if (e.notes) lines.push(`DESCRIPTION:${icsText(e.notes)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return new Response(lines.join('\r\n'), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'max-age=900', ...cors } });
}
