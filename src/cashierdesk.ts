// Cashier desk (25 Dec 2026, the owner's request): the dispenser rings up the medicines and sends the sale to the
// cashier with a token number; only someone who may "Accept payments" takes the money; the dispenser then sees it PAID
// and hands the medicine over. Off unless the RxPOS owner gives the pharmacy the feature AND the pharmacy switches it on
// for the branch (Settings → Cashier desk), so a pharmacy without a cashier sees no change.
//
// A token is a synced record in the `drafts` table (kind 'desk'), so it works offline and between tills like a held sale:
//   { id, kind: 'desk', status, branchId, mode, token, userId, userName, sentAt, expiresAt, total, count, data, … }
//   status: waiting → paid → handed   (or returned: the cashier sent it back)
// That a token is PAID is read from the sale itself (sale.desk.id), never from the token's own word. Pure, so the cloud
// and the app share it (tests/unit-cashier-desk.mjs).

import { deskOn, deskSince, soldBy } from './deskon.ts';
export { deskOn, deskSince, soldBy };

export const DESK_HOURS = 2;
/** A cashier who opened a token holds it this long; then another cashier may, or its dispenser may take it back */
export const TAKING_MS = 10 * 60000;
const DAY = 864e5;
const main = (b: any) => b || 'main';

export const deskHours = (settings: any) => { const h = Number(settings?.cashierDesk?.hours); return h > 0 && h <= 24 ? h : DESK_HOURS; };
/** The settings with the desk switched on or off at a branch */
export function withDesk(settings: any, branchId: any, on: boolean, at = new Date().toISOString()) {
  const branches = { ...(settings?.cashierDesk?.branches || {}) };
  if (on) branches[main(branchId)] ||= at; else delete branches[main(branchId)];
  return { ...settings, cashierDesk: { ...(settings?.cashierDesk || {}), branches } };
}

/** token id → the sale that paid it (a refunded one too) */
export function deskSales(sales: any[]) {
  const m = new Map<string, any>();
  for (const s of sales || []) if (s?.desk?.id && !s.returnOf) m.set(String(s.desk.id), s);
  return m;
}
const tokensOf = (db: any, branchId: any): any[] => (db.drafts || []).filter((d: any) => d?.kind === 'desk' && main(d.branchId) === main(branchId));
export const isExpired = (t: any, at = Date.now()) => !(Date.parse(t?.expiresAt) > at);
/** The cashier (not `user`) who has this token open now, or '' */
export const takenBy = (t: any, user: any, at = Date.now()) => (t?.taking?.byId && t.taking.byId !== user?.id && at - Date.parse(t.taking.at) < TAKING_MS ? String(t.taking.by || 'A cashier') : '');

/**
 * The desk at a branch: waiting (to pay, oldest first), expired, returned (sent back by the cashier) and paid (to hand
 * over: { token, sale }). `sales` maps token id → sale (deskSales).
 */
export function deskLists(db: any, branchId: any, sales: Map<string, any>, at = Date.now()) {
  const out: { waiting: any[]; expired: any[]; returned: any[]; paid: { token: any; sale: any }[] } = { waiting: [], expired: [], returned: [], paid: [] };
  const known = new Set<string>();
  for (const t of tokensOf(db, branchId)) {
    known.add(String(t.id));
    const sale = sales.get(String(t.id));
    if (t.status === 'handed') continue;
    if (sale) { if (sale.status !== 'refunded') out.paid.push({ token: t, sale }); } else if (t.status === 'returned') { if (!(at - Date.parse(t.expiresAt) >= 3 * DAY)) out.returned.push(t); }
    else if (isExpired(t, at)) { if (at - Date.parse(t.expiresAt) < 3 * DAY) out.expired.push(t); }
    else out.waiting.push(t);
  }
  // paid at an offline till while its dispenser took the token back: the customer has paid, so it is still to hand over
  for (const [id, sale] of sales) if (!known.has(id) && sale.status !== 'refunded' && main(sale.branchId) === main(branchId) && at - Date.parse(sale.date) < 3 * DAY)
    out.paid.push({ token: { id, token: sale.desk.token, userId: sale.desk.byId, userName: sale.desk.by, branchId: sale.branchId, sentAt: sale.desk.sentAt, count: sale.items?.length || 0, total: sale.total, gone: true }, sale });
  const old = (a: any, b: any) => String(a.sentAt).localeCompare(String(b.sentAt));
  out.waiting.sort(old); out.expired.sort(old); out.returned.sort(old);
  out.paid.sort((a, b) => String(a.sale.date).localeCompare(String(b.sale.date)));
  return out;
}

/** productId → units the waiting tokens have reserved (kits by their medicines), leaving out the token being paid */
export function reservedUnits(waiting: any[], except = '') {
  const m = new Map<string, number>();
  const add = (id: any, n: any) => m.set(String(id), (m.get(String(id)) || 0) + (Number(n) || 0));
  for (const t of waiting) {
    if (t.id === except) continue;
    for (const l of t.data?.cart || []) { if (l.kit) for (const c of l.kit.components || []) add(c.productId, c.qty * l.qty); else add(l.id, l.qty); }
  }
  return m;
}
/** A medicine's batches less what is reserved, taken from the batches in the order they would be sold */
export function lessReserved(batches: any[], reserved: number) {
  let left = reserved || 0;
  if (!(left > 0)) return batches;
  return batches.map((b) => { const n = Math.min(left, Math.max(0, Number(b.qty) || 0)); left -= n; return n ? { ...b, qty: b.qty - n } : b; });
}

// Token numbers: a letter for each till and a number that starts at 1 each day (A12), so two tills working offline don't
// give the same one. No I or O to misread.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const localDay = (iso: any) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
/** The next token for this till: `last` is the { day, token } it gave last (kept on the device: a deleted token's number isn't reused) */
export function nextToken(db: any, { branchId, till, last, at = new Date().toISOString() }: any): string {
  const today = localDay(at);
  const used = [...tokensOf(db, branchId).map((t) => ({ token: t.token, till: t.till, at: t.sentAt })),
    ...(db.sales || []).filter((s: any) => s?.desk?.token && main(s.branchId) === main(branchId)).map((s: any) => ({ token: s.desk.token, till: s.desk.till, at: s.desk.sentAt }))]
    .filter((x) => x.token && localDay(x.at) === today);
  if (last?.day === today && last.token) used.push({ token: last.token, till, at });
  const mine = used.filter((x) => x.till === till).map((x) => String(x.token));
  let letter = mine.length ? mine[mine.length - 1][0] : '';
  if (!letter) {
    const taken = new Set(used.map((x) => String(x.token)[0]));
    let h = 0; for (const c of String(till || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    for (let i = 0; i < LETTERS.length && !letter; i++) { const l = LETTERS[(h + i) % LETTERS.length]; if (!taken.has(l)) letter = l; }
    letter ||= LETTERS[h % LETTERS.length];
  }
  const top = Math.max(0, ...used.filter((x) => String(x.token)[0] === letter).map((x) => Number(String(x.token).slice(1)) || 0));
  return letter + (top + 1);
}
export const lastToken = (token: string, at = new Date().toISOString()) => ({ day: localDay(at), token });
/** What was typed on the desk page as a token ("a 12" → A12), or '' */
export const asToken = (q: any) => { const m = String(q || '').toUpperCase().replace(/[\s-]+/g, '').match(/^([A-HJ-NP-Z])0*(\d{1,4})$/); return m ? m[1] + m[2] : ''; };

/** The till's sale (its snapshot) as a token waiting for the cashier */
export function deskRecord(snap: any, { user, branchId, mode, token, till, total, customerName, hours, at = new Date().toISOString() }: any) {
  return { id: snap.id, kind: 'desk', status: 'waiting', branchId: main(branchId), mode, token, till, userId: user.id, userName: user.name,
    sentAt: at, startedAt: at, expiresAt: new Date(Date.parse(at) + hours * 36e5).toISOString(), total, count: snap.cart.length, customerName: customerName || '', data: snap };
}
/** Tokens done with: handed over a week ago, or not paid for 31 days (kept that long for the desk's report, src/deskreport.ts) */
export const oldTokens = (db: any, at = Date.now()) => (db.drafts || []).filter((d: any) => d?.kind === 'desk'
  && ((d.status === 'handed' && at - Date.parse(d.handedAt || d.sentAt) > 7 * DAY) || (['waiting', 'returned'].includes(d.status) && at - Date.parse(d.expiresAt) > 31 * DAY)));

// ---- the cloud's side (worker/syncpush.ts) ----
/** May a staff device store this token? A new one only in the person's own name; later its sale and sender never change */
export function tokenChangeOk(old: any, rec: any, uid: any) {
  if (rec?.kind !== 'desk' && old?.kind !== 'desk') return true;
  if (!old) return rec.status === 'waiting' ? String(rec.userId) === String(uid) : true; // a paid or handed token whose first copy never arrived
  return rec.kind === 'desk' && ['id', 'userId', 'token', 'branchId'].every((k) => (old[k] ?? '') === (rec[k] ?? '')) && JSON.stringify(old.data) === JSON.stringify(rec.data);
}
const lineKey = (l: any) => `${l.id}|${Number(l.qty)}|${Math.round(Number(l.price) * 100)}`;
/** Is the sale what the dispenser sent: the same medicines, quantities, prices and discount? */
export function matchesToken(sale: any, token: any) {
  const a = (sale?.items || []).map(lineKey).sort(), b = (token?.data?.cart || []).map(lineKey).sort();
  return a.length === b.length && a.every((x: string, i: number) => x === b[i]) && Math.abs((Number(sale.discount) || 0) - (Number(token.data?.discount) || 0)) < 1;
}
/**
 * What the owner should look at in a new sale at a branch with the desk on. `mayPay`: the person who took the money may
 * accept payments; `approved`: a real approver's name is on it; `token`: the token as the cloud had it (null: none).
 */
export function deskFindings(sale: any, { since, mayPay, approved, token }: any) {
  const out: { kind: string; detail: string; amount: number }[] = [];
  if (!since || !sale || sale.returnOf || String(sale.date) < since) return out;
  const amount = Math.round(Number(sale.total) || 0);
  if (!mayPay && !approved) out.push({ kind: 'desk', detail: `Payment taken by ${sale.cashier || 'someone'}, who may not accept payments, without the cashier or a manager's approval`, amount });
  if (sale.desk?.id && token) {
    if (['paid', 'handed'].includes(token.status) && token.saleId && token.saleId !== sale.id) out.push({ kind: 'desk', detail: `Token ${sale.desk.token} was already paid (${token.saleNumber || 'another sale'}): refund one of the two`, amount });
    if (!matchesToken(sale, token)) out.push({ kind: 'desk', detail: `The sale is not what ${token.userName || 'the dispenser'} sent as token ${sale.desk.token}`, amount });
  }
  return out;
}
