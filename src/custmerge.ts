// One person saved twice (1.56): their records are joined by a link, never by rewriting history. The record that goes
// away keeps `mergedInto: <the kept one's id>`; every screen then reads its sales, payments, points, prescriptions and
// vouchers as the kept client's. Old records stay as they were made, also those only the cloud still holds (a device keeps
// only recent history), so nothing is missed and a wrong merge is undone by removing the link. Pure: the app (src/store.tsx,
// src/history.ts) and the cloud (worker/syncpush.ts, the credit limit) use the same rule.

const NONE = new Map<string, string>();
/** Which field names the client, in every table that has one */
export const CLIENT_FIELD: Record<string, string> = { sales: 'customerId', payments: 'partyId', prescriptions: 'customerId', vouchers: 'customerId', proformas: 'customerId', homeDeliveries: 'customerId' };

/** merged client's id → the id of the client kept (followed to the end; a link to nobody, or a circle, counts as none) */
export function clientAliases(customers: any[] = []): Map<string, string> {
  const link = new Map<string, string>(), ids = new Set<string>();
  for (const c of customers) { if (!c?.id || c.deleted) continue; ids.add(String(c.id)); if (c.mergedInto) link.set(String(c.id), String(c.mergedInto)); }
  if (!link.size) return NONE;
  const out = new Map<string, string>();
  for (const id of link.keys()) {
    let to = id; const seen = new Set<string>();
    while (link.has(to) && !seen.has(to)) { seen.add(to); to = link.get(to) as string; }
    if (!seen.has(to) && ids.has(to)) out.set(id, to);
  }
  return out;
}
const isClientRec = (t: string, r: any) => t !== 'payments' || r.kind === 'customer';
/** These records with a merged client's id read as the kept client's (the same list when there is nothing to change) */
export function asKept(t: string, list: any[], alias: Map<string, string>): any[] {
  const f = CLIENT_FIELD[t];
  if (!alias.size || !f || !list) return list;
  let any = false;
  const out = list.map((r) => { const to = r && isClientRec(t, r) ? alias.get(String(r[f] ?? '')) : undefined; if (!to) return r; any = true; return { ...r, [f]: to }; });
  return any ? out : list;
}
/** Brought-forward figures by client, added together under the kept client */
export function foldFigures(figures: any, alias: Map<string, string>) {
  if (!alias.size || !figures) return figures;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(figures)) { const id = alias.get(k) || k; out[id] = (Number(out[id]) || 0) + (Number(v) || 0); }
  return out;
}
/** A record a screen read as the kept client's goes back with the id it was made with: a refund or a used voucher must
 *  change nothing else (the cloud refuses a refund that also changes the client) */
export function ownClient(t: string, stored: any, rec: any, customers: any[]) {
  const f = CLIENT_FIELD[t];
  if (!f || !stored || !isClientRec(t, stored) || stored[f] === rec[f] || !stored[f]) return rec;
  return clientAliases(customers).get(String(stored[f])) === rec[f] ? { ...rec, [f]: stored[f] } : rec;
}

// ---- finding them ----
const plain = (v: any) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
const digits = (v: any) => { const d = String(v || '').replace(/\D/g, '').slice(-9); return d.length === 9 ? d : ''; };
/** Clients that may be one person: [{ why: 'phone' | 'name', items }]. A phone match first; a family can share a phone and
 *  two people a name, so a person always decides. */
export function duplicateClients(customers: any[] = []) {
  const by = (key: (c: any) => string[]) => {
    const m = new Map<string, any[]>();
    for (const c of customers) if (c.id !== 'walk-in' && !c.mergedInto) for (const k of new Set(key(c).filter(Boolean))) (m.get(k) || m.set(k, []).get(k)!).push(c);
    return [...m.values()].filter((l) => l.length > 1);
  };
  const out: { why: 'phone' | 'name'; items: any[] }[] = [], seen = new Set<string>();
  const add = (why: 'phone' | 'name', items: any[]) => { const k = items.map((c) => c.id).sort().join('|'); if (!seen.has(k)) { seen.add(k); out.push({ why, items }); } };
  by((c) => [digits(c.phone), digits(c.whatsapp)]).forEach((l) => add('phone', l));
  by((c) => [plain(c.name)]).forEach((l) => add('name', l));
  return out;
}
/** What says these may be two people after all */
export function mergeDoubts(items: any[]): string[] {
  const differ = (f: (c: any) => string) => new Set(items.map(f).filter(Boolean)).size > 1;
  return [differ((c) => plain(c.name)) && 'Their names are different', differ((c) => digits(c.phone)) && 'Their phone numbers are different',
    differ((c) => String(c.dob || '')) && 'Their dates of birth are different', differ((c) => String(c.insuranceNo || '').trim()) && 'Their policy numbers are different'].filter(Boolean) as string[];
}
const lines = (list: any[]) => { const seen = new Set<string>(); return list.map((x) => String(x || '').trim()).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).join('\n'); };
/** The kept client: blanks filled from the others, every allergy and note kept, "does not want offers" always respected */
export function keptClient(keep: any, gone: any[]) {
  const out = { ...keep };
  for (const k of ['phone', 'whatsapp', 'email', 'address', 'dob', 'type', 'insurance', 'insuranceNo', 'creditLimit', 'offers']) if (!out[k]) { const v = gone.map((g) => g[k]).find(Boolean); if (v) out[k] = v; }
  for (const k of ['allergies', 'notes']) { const v = lines([keep[k], ...gone.map((g) => g[k])]); if (v) out[k] = v; }
  if (gone.some((g) => g.offers === 'Does not want them')) out.offers = 'Does not want them';
  return out;
}
/** May this change be saved? Joining or separating clients moves a debt, so the cloud asks for "Approve with my PIN".
 *  A copy from an older app that simply lacks the field changes nothing (fields merge, src/fieldmerge.ts). */
export const linkChanged = (old: any, rec: any) => !!rec && Object.hasOwn(rec, 'mergedInto') && String(old?.mergedInto || '') !== String(rec.mergedInto || '');
