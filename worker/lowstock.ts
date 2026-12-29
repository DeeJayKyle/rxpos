// "Text me when it runs low" (1.56): an SMS as soon as a medicine the pharmacy chose falls to its alert level at a branch,
// instead of only in the evening summary. settings.lowSms = { on, ids: [product id], phones }. Sent between 7:00 and
// 21:00 Uganda time, once per medicine and branch until it is back above its level. State is kept in nightly_runs:
//   job 'low-sent'  k tenant|branch|product: texted, still low       job 'low-seen'  k tenant: how far the changes were read
// Cheap: nothing is added up unless one of the chosen medicines, or the choice itself, changed since the last look.
import { reorderAt } from '../src/branchrules.ts';
import { summaryPhones } from './summary.ts';

export const MAX_WATCHED = 50;
const DAY = '-';
export const lowSmsOf = (settings: any) => { const l = settings?.lowSms || {}; return { on: l.on === true, ids: [...new Set<string>((Array.isArray(l.ids) ? l.ids : []).map(String))].slice(0, MAX_WATCHED), phones: summaryPhones({ summaryPhones: l.phones || settings?.summaryPhones }) }; };
export const inDaytime = (now: Date) => { const h = (now.getUTCHours() + 3) % 24; return h >= 7 && h < 21; };

/** stock rows [{ p, b, q }] → what is at or below its level: [{ k, id, branchId, name, left, level }]. A branch that never had it is left out */
export function lowOf(rows: any[], products: Map<string, any>) {
  return rows.filter((r) => products.has(String(r.p))).map((r) => { const p = products.get(String(r.p)); return { k: `${r.b}|${r.p}`, id: String(r.p), branchId: String(r.b), name: p.name, left: Math.round((Number(r.q) || 0) * 100) / 100, level: reorderAt(p, r.b) }; })
    .filter((x) => x.left <= x.level);
}
/** One text for all of them, in at most two SMS parts */
export function lowText(name: string, list: any[], branchName: (id: string) => string) {
  const one = (x: any) => `${x.name}: ${x.left <= 0 ? 'none left' : `${x.left} left`}${branchName(x.branchId) ? ` (${branchName(x.branchId)})` : ''}`;
  let n = list.length, text: string;
  do { text = `${name}: running low. ${list.slice(0, n).map(one).join('; ')}${n < list.length ? `; and ${list.length - n} more` : ''}. RxPOS`; n--; } while (text.length > 306 && n > 0);
  return text.slice(0, 306);
}

/** Every pharmacy that asked for it. sms(tenantRow, phones, text) → { sent, error } (worker/index.ts summarySmsSender) */
export async function lowStockTexts(env: any, { now = new Date(), sms }: any) {
  if (!inDaytime(now)) return [];
  const db = env.DB, out: any[] = [];
  const { results } = await db.prepare("SELECT t.id, t.name, t.secrets, r.rec FROM tenants t JOIN records r ON r.tenant = t.id AND r.k = 'settings|settings' AND r.deleted = 0 WHERE (t.status IS NULL OR t.status = 'active') AND json_extract(r.rec, '$.lowSms.on') = 1").all();
  for (const t of results || []) {
    try {
      const settings = JSON.parse(t.rec || '{}'), cfg = lowSmsOf(settings);
      if (!cfg.on || !cfg.ids.length || !cfg.phones.length) continue;
      const ids = JSON.stringify(cfg.ids), mark = JSON.stringify([cfg.ids, cfg.phones]);
      const top = Number((await db.prepare('SELECT MAX(seq) s FROM records WHERE tenant = ?1').bind(t.id).first())?.s) || 0;
      const seen = await db.prepare("SELECT at, error FROM nightly_runs WHERE job = 'low-seen' AND day = ?2 AND k = ?1").bind(t.id, DAY).first();
      if (seen && seen.error === mark) {
        if (Number(seen.at) >= top) continue;
        const moved = await db.prepare("SELECT 1 x FROM records WHERE tenant = ?1 AND seq > ?2 AND ((t = 'movements' AND (deleted = 1 OR json_extract(rec, '$.productId') IN (SELECT value FROM json_each(?3)))) OR (t = 'products' AND id IN (SELECT value FROM json_each(?3)))) LIMIT 1").bind(t.id, Number(seen.at), ids).first();
        if (!moved) { await db.prepare("UPDATE nightly_runs SET at = ?3 WHERE job = 'low-seen' AND day = ?2 AND k = ?1").bind(t.id, DAY, top).run(); continue; }
      }
      const [stock, prods, branches, sent] = await Promise.all([
        db.prepare("SELECT json_extract(rec, '$.productId') p, COALESCE(json_extract(rec, '$.branchId'), 'main') b, SUM(json_extract(rec, '$.qty')) q FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.productId') IN (SELECT value FROM json_each(?2)) GROUP BY p, b").bind(t.id, ids).all(),
        db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(t.id, ids).all(),
        db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'branches' AND deleted = 0").bind(t.id).all(),
        db.prepare("SELECT k FROM nightly_runs WHERE job = 'low-sent' AND day = ?2 AND k >= ?1 AND k < ?3").bind(t.id + '|', DAY, t.id + '}').all(),
      ]);
      const names = new Map<string, any>((branches.results || []).map((b: any) => [String(b.id), JSON.parse(b.rec || '{}').name]));
      const low = lowOf(stock.results || [], new Map((prods.results || []).map((p: any) => [String(p.id), JSON.parse(p.rec || '{}')]))).filter((x) => !names.size || names.has(x.branchId));
      const lowKeys = new Set(low.map((x) => `${t.id}|${x.k}`)), told = new Set((sent.results || []).map((r: any) => String(r.k)));
      const back = [...told].filter((k) => !lowKeys.has(k as string)); // back above its level: told again next time
      if (back.length) await db.prepare("DELETE FROM nightly_runs WHERE job = 'low-sent' AND day = ?1 AND k IN (SELECT value FROM json_each(?2))").bind(DAY, JSON.stringify(back)).run();
      const fresh = low.filter((x) => !told.has(`${t.id}|${x.k}`));
      if (fresh.length) {
        const text = lowText(settings.name || t.name, fresh, (id) => (names.size > 1 ? names.get(id) || '' : ''));
        const r = await sms(t, cfg.phones, text).catch((e: any) => ({ sent: 0, error: e.message }));
        out.push({ tenant: t.id, sent: r.sent, error: r.error, text });
        if (!(r.sent > 0)) continue; // nothing reached anyone: looked at again on the next run
        for (const x of fresh) await db.prepare("INSERT OR REPLACE INTO nightly_runs (job, day, k, tries, ok, at) VALUES ('low-sent', ?1, ?2, 1, 1, ?3)").bind(DAY, `${t.id}|${x.k}`, now.getTime()).run();
      }
      await db.prepare("INSERT OR REPLACE INTO nightly_runs (job, day, k, tries, ok, error, at) VALUES ('low-seen', ?1, ?2, 1, 1, ?3, ?4)").bind(DAY, t.id, mark, top).run();
    } catch (e: any) { out.push({ tenant: t.id, sent: 0, error: e.message }); }
  }
  return out;
}
