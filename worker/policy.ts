// Server-side write policy (review 1.1, workplan step 2).
//
// Before this, the cloud checked permissions only for users, roles, settings and payroll: any signed-in staff token
// could create, change or delete any other record through /api/sync (a cashier could change a price or delete a sale).
// `decide()` says whether one change from a staff device may be applied. It is pure: the caller passes the stored
// record (`old`, null when there is none) and `can(perm)`, which answers for the person's role. The pharmacy key
// (owner console / enrolment) bypasses it in worker/index.ts, and an administrator's `can` is always true.
//
// The permission lists mirror what each screen of BOTH apps (src/pages, rxpos_flutter/lib/features) already requires
// before it writes the table, so nothing the apps do legitimately is refused. Tables not listed here (chat, calendar,
// drafts, notes, audit…) carry no money or stock and stay open to any staff member, as before; audit, movements and
// controlled stay append-only (worker/index.ts INSERT_ONLY). The temperature log, the document counters and the old
// controlled register have their own rules below (1 Dec 2026 audit).

import { DOC_KINDS } from '../src/docnumbers.ts';
import { COST_PERMS } from '../src/access.ts';
import { linkChanged } from '../src/custmerge.ts';
import { isUseOnly, voucherView, type Voucher } from '../src/loyalty.ts';

const SELL = ['pos.sell', 'pos.wholesale'];

/** table → permissions for creating/updating (`write`) and deleting (`delete`); any one of the list is enough */
export const TABLE_RULES: Record<string, any> = {
  // roles review (30 Nov 2026): a change to a medicine's cost or selling prices is checked again by priceChangeNeed
  products: { write: ['medicines.manage', 'prices.edit', 'costs.edit', 'stock.receive', 'inventory.edit', 'purchases.edit'], delete: ['medicines.manage'] },
  formulations: { write: ['medicines.manage'], delete: ['medicines.manage'] },
  catalogHidden: { write: ['medicines.manage'], delete: ['medicines.manage'] },
  batches: { write: ['stock.receive', 'purchases.edit', 'inventory.edit', 'medicines.manage', 'stock.adjust', 'costs.edit'], delete: ['inventory.edit', 'purchases.edit'] },
  purchaseOrders: { write: ['stock.receive', 'purchases.edit'], delete: ['stock.receive'] },
  supplierReturns: { write: ['stock.receive', 'stock.adjust'], delete: ['stock.adjust'] },
  stockCounts: { write: ['stock.count', 'stock.adjust'], delete: ['stock.adjust'] },
  countItems: { write: ['stock.count', 'stock.adjust'], delete: ['stock.count', 'stock.adjust'] },
  transfers: { write: ['transfers'], delete: ['transfers'] },
  customers: { write: ['customers', 'reminders'], delete: ['customers'] },
  insurers: { write: ['customers', 'finance'], delete: ['finance'] }, // step 22: insurers and their schemes
  suppliers: { write: ['suppliers', 'stock.receive'], delete: ['suppliers'] },
  prescriptions: { write: ['prescriptions'], delete: ['prescriptions'] },
  proformas: { write: ['proformas', ...SELL], delete: ['proformas'] }, // the till marks a proforma "Converted"
  shifts: { write: ['shifts', 'shifts.all', ...SELL], delete: ['shifts.all'] }, // 16 Dec 2026: no sale outside a shift, so whoever sells may start one
  expenses: { write: ['finance', 'payroll'], delete: ['finance'] }, // a payroll run books the salaries as expenses
  expenseCategories: { write: ['finance', 'payroll'], delete: ['finance'] },
  banks: { write: ['finance'], delete: ['finance'] },
  bankTx: { write: ['finance'], delete: ['finance'] },
  loans: { write: ['finance'], delete: ['finance'] },
  anomalies: { write: ['audit'], delete: ['audit'] }, // step 3 sale findings: marking one checked
  cashMoves: { write: ['shifts', 'shifts.all'], delete: ['shifts.all'] }, // cash paid into / out of the till (src/cashmoves.ts)
  bankMatches: { write: ['finance'], delete: ['finance'] }, // lines seen on the bank statement
  recalls: { write: ['inventory.view'], delete: ['stock.adjust'] }, // who was reached after a batch recall
  homeDeliveries: { write: [...SELL, 'pos.pay'], delete: ['approve'] }, // sales taken to the customer (src/homedelivery.ts)
  priceChanges: { write: ['prices.edit', 'costs.edit', 'medicines.manage', 'inventory.edit', 'stock.receive', 'purchases.edit'], delete: [] }, // 1.57: written once, never changed (src/pricelog.ts)
  missedSales: { write: SELL, delete: ['stock.receive', 'purchases.edit'] }, // "asked for, we had none" (src/missed.ts)
  fiscal: { write: [], delete: [] }, // URA EFRIS fiscal receipts: written by the cloud only (worker/efris.ts), never by a device
  // 1 Dec 2026 audit: the old `controlled` register table. The register is built from sales and stock movements
  // (src/pages/Controlled.tsx), which are checked; no app writes this table, so a staff device may not add to it
  // (an entry could never be removed from the legal register). The pharmacy key (import tools) still can.
  controlled: { write: [], delete: [] },
};

/** Stock movement type → who may record it. Any other type needs stock.adjust. */
export const MOVEMENT_RULES: Record<string, any> = {
  Sale: SELL,
  'Sale edit': ['sales.edit'],
  Refund: ['sales.refund'],
  Purchase: ['stock.receive'],
  'Purchase edit': ['purchases.edit'],
  'Opening stock': ['medicines.manage', 'stock.receive', 'inventory.edit'],
  'Inventory edit': ['inventory.edit'],
  'Expired write-off': ['stock.adjust'],
  'Stock count': ['stock.adjust'],
  Adjustment: ['stock.adjust'], // the Adjust stock dialog in both apps
  'Unit change': ['stock.adjust'], // Selling units → Change unit of issue (src/packs.ts): stock re-counted in a smaller unit
  'Supplier return': ['stock.receive', 'stock.adjust'],
  'Transfer in': ['transfers'],
  'Transfer out': ['transfers'],
};

/** Tables whose decision depends on the stored record: worker/index.ts fetches it only for these */
export const NEEDS_OLD = new Set<any>(['sales', 'purchases', 'payments', 'proformas', 'dayCloses', 'vouchers', 'tempLogs', 'counters', 'shifts', 'drafts', 'customers']);

// 2026-11 audit: every table the apps sync (src/store.tsx TABLES, rxpos_flutter record_store.dart syncedTables), plus
// `settings` and the old `controlled` register. A staff device writing any other name is refused (a made-up table was
// stored and sent to every device before). The pharmacy key (owner console, import tools) is not limited by this.
export const KNOWN_TABLES = new Set<any>([
  'products', 'formulations', 'customers', 'suppliers', 'sales', 'proformas', 'purchases', 'movements',
  'prescriptions', 'expenses', 'expenseCategories', 'banks', 'bankTx', 'loans', 'payments', 'users',
  'batches', 'branches', 'transfers', 'audit', 'purchaseOrders', 'roles', 'messages', 'shifts', 'license', 'events', 'tempLogs',
  'catalogHidden', 'quizResults', 'stockCounts', 'countItems', 'supplierReturns', 'chatMarks', 'chatPins', 'chatReads', 'drafts',
  'anomalies', 'dayCloses', 'counters', 'insurers', 'employees', 'attendance', 'salaryAdvances', 'payrolls', 'reportSchedules',
  'notes', 'settings', 'controlled', 'cashMoves', 'prefs', 'missedSales', 'fiscal', 'vouchers', 'recalls', 'bankMatches', 'homeDeliveries', 'priceChanges',
]);

// 2026-11 audit: who RECEIVES which records. Before, every staff role downloaded every table except payroll and the
// sale checks, so a cashier's device held all expenses, bank transactions, loans, deliveries and the audit log even
// though no screen of theirs shows them. Each group lists the permissions of every screen (both apps) that reads those
// tables; a role with any one of them receives the group. Tables not listed (medicines, stock, sales, clients,
// payments, insurers…) are what selling, stock and debts need offline, and stay with everyone.
// `code` goes into the view key, which keys the cloud's ready-made download chunks (worker/snapshot.ts).
export const READ_GROUPS = [
  { code: 'h', tables: ['employees', 'attendance', 'salaryAdvances', 'payrolls'], perms: ['payroll'] },
  { code: 'c', tables: ['anomalies'], perms: ['audit'] },
  // Finance, Reports, the dashboard's expense figures (finance|reports), a payroll run's expenses, Close the day
  { code: 'f', tables: ['expenses', 'expenseCategories', 'bankTx', 'loans'], perms: ['finance', 'reports', 'payroll', 'day.close'] },
  // Add stock / Purchases, Returns, Reorder, supplier balances (People → Suppliers), Reports, Close the day
  { code: 'p', tables: ['purchases', 'supplierReturns', 'purchaseOrders', 'priceChanges'], perms: ['stock.receive', 'purchases.edit', 'stock.adjust', 'suppliers', 'reports', 'finance', 'day.close'] },
  { code: 'a', tables: ['audit'], perms: ['audit'] },
  // 2026-12 audit: fields rather than tables (worker/costs.ts): cost prices, and other staff's emails
  { code: 'k', tables: [], perms: COST_PERMS },
  { code: 'e', tables: [], perms: ['users.manage'] },
];
/** Tables that only some roles receive */
export const RESTRICTED_TABLES = new Set<any>(READ_GROUPS.flatMap((g) => g.tables));

/**
 * What this person may receive. perms: Set of the role's permissions, or 'all' (administrator / pharmacy key).
 * → { key, hidden: Set<table> }. key is 'all' when nothing is hidden (as before), else the hidden groups' codes.
 */
export function readView(perms: any) {
  let codes = '';
  if (perms !== 'all') for (const g of READ_GROUPS) if (!g.perms.some((p) => perms.has(p))) codes += g.code;
  return viewOfCodes(codes);
}
/** The view that hides these groups (a key from readView, or a string of group codes) */
export function viewOfCodes(codes: string) {
  const c = codes === 'all' ? '' : String(codes || '');
  const hidden = new Set<any>();
  let key = '';
  for (const g of READ_GROUPS) if (c.includes(g.code)) { key += g.code; for (const t of g.tables) hidden.add(t); }
  return { key: key || 'all', hidden };
}
/**
 * A device is used by everyone who signs in on it (a shared till), and keeps what each of them needs offline. Its
 * view hides only what is hidden from every one of them: the groups common to all their keys.
 */
export const widestView = (keys: any[]) => viewOfCodes(READ_GROUPS.map((g) => g.code).filter((c) => keys.every((k: string | string[]) => k !== 'all' && k.includes(c))).join(''));
/** What the cloud hid before the 2026-11 audit (payroll and the sale checks only), for devices it already served */
export const legacyView = (key: string) => viewOfCodes([...(key === 'all' ? '' : key)].filter((c) => c === 'h' || c === 'c').join(''));

const num = (v: any) => Number(v) || 0;
/** What a sale is worth and to whom: two records with the same money view are the same sale for permission purposes */
export function moneyView(s: any) {
  return JSON.stringify([
    num(s?.subtotal), num(s?.discount), num(s?.tax), num(s?.total), num(s?.paid), String(s?.payment ?? ''),
    String(s?.customerId ?? ''), String(s?.type ?? ''), String(s?.branchId ?? ''),
    (Array.isArray(s?.items) ? s.items : []).map((i: any) => [String(i?.id ?? ''), num(i?.qty), num(i?.price)]),
    // step 22: who is billed what (only on insured sales, so the view of every other sale is as it was)
    ...(s?.insurance ? [[String(s.insurance.insurerId ?? ''), num(s.insurance.share)]] : []),
    // Nov 2026: a split sale's tenders, and what a return gives back (only on those, so every other view is as it was)
    ...(Array.isArray(s?.payments) && s.payments.length ? [s.payments.map((p: any) => [String(p?.method ?? ''), num(p?.amount), String(p?.bankId ?? '')])] : []),
    ...(s?.returnOf ? [['return', String(s.returnOf)]] : []),
    // 2026-11-29: loyalty points and a voucher taken off the sale (src/loyalty.ts), and the points it earned
    ...(s?.rewards || s?.pointsEarned ? [['rewards', num(s?.rewards?.points), num(s?.rewards?.pointsValue), String(s?.rewards?.voucherId ?? ''), num(s?.rewards?.voucherValue), num(s?.pointsEarned)]] : []),
    // VAT per item (src/tax.ts): each line's VAT category and the rate (only on sales made with it, so older ones keep
    // the view they had)
    ...(Array.isArray(s?.taxBreakdown) ? [[num(s.taxRate), (Array.isArray(s?.items) ? s.items : []).map((i: any) => String(i?.taxCategory ?? ''))]] : []),
  ]);
}
// 2026-11 audit: the money view alone let anyone who sells move a sale to another day or shift, renumber it or put
// it under another cashier's name ("the money is the same"). These are what a sale IS, besides its money; only
// someone with sales.edit may change them. (moneyView itself is unchanged: it also names the sale checks.)
const s = (v: any) => String(v ?? '');
// 2026-11-17 audit: bankId added: it decides which account (cash drawer, bank, mobile money) the takings are booked to
// (src/finance.ts), so a seller re-sending a sale must not move them. isRefundOnly uses the same view.
export const identityView = (r: any) => moneyView(r) + JSON.stringify([s(r?.date), s(r?.number), s(r?.cashier), s(r?.createdBy), s(r?.proformaId), s(r?.shiftId), s(r?.bankId)]);
/** A refund changes only the status (to refunded) and who/when; the money stays exactly as it was */
export const isRefundOnly = (old: any, rec: any) => !!old && !!rec && old.status !== 'refunded' && rec.status === 'refunded' && identityView(old) === identityView(rec);
/** Nothing that matters changed (a re-send, or an older app pushing the same sale again) */
const unchanged = (old: any, rec: any) => !!old && !!rec && identityView(old) === identityView(rec) && (old.status ?? '') === (rec.status ?? '');

/** Selling a quotation: the till sets status "Converted" and the receipt number; nothing else may change */
const pfView = (p: any) => JSON.stringify([num(p?.subtotal), num(p?.discount), num(p?.tax), num(p?.total), s(p?.customerId), s(p?.type), s(p?.number), s(p?.date),
  (Array.isArray(p?.items) ? p.items : []).map((i: any) => [s(i?.id), num(i?.qty), num(i?.price)])]);
export const isConversionOnly = (old: any, rec: any) => !!old && !!rec && rec.status === 'Converted' && pfView(old) === pfView(rec);

// 2026-11 audit: stock changes a sale or a refund makes. A "Sale" movement takes stock out (negative quantity), a
// "Refund" puts it back (positive), in both apps (src/pages/POS.tsx, Sales.jsx; rxpos_flutter cart.dart, refund.dart).
// Anything else under those types was a way for anyone who sells to add or remove stock with no sale behind it.
const SIGN: Record<string, any> = { Sale: -1, Refund: 1 };
export const movementSignOk = (rec: any) => !SIGN[rec?.type] || Math.sign(Number(rec?.qty) || 0) === SIGN[rec.type];

/** A temperature reading's facts: two records with the same view are the same reading */
const readingView = (r: any) => JSON.stringify([s(r?.at), s(r?.place), num(r?.temp), r?.humidity == null ? null : num(r.humidity), s(r?.by), s(r?.branchId)]);
/** A till's counters may be created, or raised; never lowered, and never moved to another till */
export const countersOnlyUp = (old: any, rec: any) => !!rec && (!old || (s(old.till) === s(rec.till) && DOC_KINDS.every((k) => num(rec[k]) >= num(old[k]))));

const anyOf = async (can: (arg0: any) => any, perms: unknown[]) => { for (const p of perms) if (await can(p)) return true; return false; };

/**
 * May this change be applied?  ch: { t, id, rec?, deleted? } · old: stored record or null · role: the person's role ·
 * can(perm) → boolean | Promise<boolean>.  Returns { ok: true } or { ok: false, need } (need = what was missing).
 */
export async function decide(ch: any, old: Voucher | null | undefined, role: string, can: any) {
  const { t, rec, deleted } = ch;
  if (t === 'sales') {
    if (deleted) return role === 'admin' ? { ok: true } : { ok: false, need: 'admin' }; // owner's choice: admins only
    // Nov 2026: a return of part of a sale (src/returns.ts) is a refund: it needs "Refund sales" (or "Edit sales")
    if (!old && rec?.returnOf) return (await anyOf(can, ['sales.refund', 'sales.edit'])) ? { ok: true } : { ok: false, need: 'sales.refund' };
    if (!old) return (await anyOf(can, SELL)) ? { ok: true } : { ok: false, need: SELL.join('|') };
    if (await can('sales.edit')) return { ok: true };
    if (isRefundOnly(old, rec) && (await can('sales.refund'))) return { ok: true };
    if (unchanged(old, rec) && (await anyOf(can, SELL))) return { ok: true };
    return { ok: false, need: isRefundOnly(old, rec) ? 'sales.refund' : 'sales.edit' };
  }
  if (t === 'dayCloses') {
    // step 18: closing a day needs "Close the day"; reopening one (or removing a close) needs an administrator
    // 2026-11-17 audit: any truthy `open` reopens the day (src/dayclose.ts closedSet), and moving a close to another day
    // or branch reopens the original one, so both need an administrator too (open: 1 used to get through)
    const moved = old && ((old.day ?? '') !== (rec?.day ?? '') || (old.branchId || 'main') !== (rec?.branchId || 'main'));
    if (deleted || rec?.open || moved) return role === 'admin' ? { ok: true } : { ok: false, need: 'admin' };
    return (await can('day.close')) ? { ok: true } : { ok: false, need: 'day.close' };
  }
  if (t === 'purchases') {
    const perms = deleted || old ? ['purchases.edit'] : ['stock.receive'];
    return (await anyOf(can, perms)) ? { ok: true } : { ok: false, need: perms.join('|') };
  }
  if (t === 'payments') {
    // a debt payment can be recorded from Finance or from the customer/supplier page; changing or removing one is finance
    // 2026-12 audit: a new payment is more than 0 (a negative one raised the debt), and each kind has its own switch:
    // whoever keeps customers takes a customer's or insurer's payment, whoever keeps suppliers pays a supplier; a loan is Finance
    if (!deleted && !old && !(Number(rec?.amount) > 0)) return { ok: false, need: 'an amount above 0' };
    if (!deleted && old && !(Number(rec?.amount) > 0) && Number(old.amount) !== Number(rec?.amount)) return { ok: false, need: 'an amount above 0' };
    const perms = deleted || old ? ['finance'] : ['finance', ...(rec.kind === 'customer' || rec.kind === 'insurer' ? ['customers'] : rec.kind === 'supplier' ? ['suppliers'] : [])];
    return (await anyOf(can, perms)) ? { ok: true } : { ok: false, need: perms.join('|') };
  }
  // 30 Dec 2026 audit: cash into or out of a drawer is more than 0 and has a direction. A negative "out" raised what
  // the drawer should hold, so a shortage could be hidden or put on someone else.
  if (t === 'cashMoves' && !deleted && !(Number(rec?.amount) > 0 && (rec.kind === 'in' || rec.kind === 'out'))) return { ok: false, need: 'an amount above 0, in or out' };
  if (t === 'movements') {
    if (deleted) return { ok: true }; // refused anyway as append-only, with its own reason
    if (!movementSignOk(rec)) return { ok: false, need: `a ${rec.type === 'Sale' ? 'negative' : 'positive'} quantity for a ${rec.type}` };
    // 2026-11-17 audit: a Sale or Refund movement with no receipt number skipped the check against its sale, so anyone
    // who sells could take stock out with nothing behind it. Both apps always set `ref`; without one it is an adjustment.
    const noRef = (rec?.type === 'Sale' || rec?.type === 'Refund') && !String(rec?.ref ?? '').trim();
    const perms = noRef ? ['stock.adjust'] : MOVEMENT_RULES[rec?.type] || ['stock.adjust'];
    return (await anyOf(can, perms)) ? { ok: true } : { ok: false, need: perms.join('|') };
  }
  if (t === 'proformas') {
    // a seller may only mark an existing quotation "Converted" (the till does on a sale); anything else is Proformas
    if (await can('proformas')) return { ok: true };
    // the classic till saves a quotation (F10) for anyone who sells; the cloud checks its discount and prices
    // (worker/anomalies.ts) since its figures are trusted when it is sold
    if (!deleted && !old && (await anyOf(can, SELL))) return { ok: true };
    if (!deleted && old && (await anyOf(can, SELL)) && (isConversionOnly(old, rec) || pfView(old) + s(old.status) === pfView(rec) + s(rec?.status))) return { ok: true };
    return { ok: false, need: 'proformas' };
  }
  if (t === 'vouchers') {
    // 2026-11-29 (src/loyalty.ts): issuing, changing and cancelling a voucher is "Loyalty vouchers"; the till may only
    // mark an unused one used by its sale (a seller could otherwise make a voucher of any value and spend it)
    if (await can('vouchers')) return { ok: true };
    if (!deleted && isUseOnly(old, rec) && (await anyOf(can, SELL))) return { ok: true };
    if (!deleted && old && rec && voucherView(old) === voucherView(rec) && String(old.usedSaleId ?? '') === String(rec.usedSaleId ?? '') && !!old.usedAt === !!rec.usedAt && (await anyOf(can, SELL))) return { ok: true }; // a re-send
    return { ok: false, need: 'vouchers' };
  }
  if (t === 'tempLogs') {
    // 1 Dec 2026 audit: the cold-chain log must hold for an inspection. Anyone may add a reading (the automatic
    // weather reading is saved by whoever's device is open, src/engage.tsx), but a reading is never rewritten, except
    // an automatic one by another automatic one (two devices saving the same hour); removing one needs "Edit inventory".
    if (deleted) return (await can('inventory.edit')) ? { ok: true } : { ok: false, need: 'inventory.edit' };
    if (!old || readingView(old) === readingView(rec) || (old.auto && rec?.auto && s(old.place) === 'Outside' && s(rec.place) === 'Outside')) return { ok: true };
    return (await can('inventory.edit')) ? { ok: true } : { ok: false, need: 'inventory.edit' };
  }
  // 1.56: joining two clients, or separating them, moves a debt: managers ("Approve with my PIN") only (src/custmerge.ts)
  if (t === 'customers' && !deleted && linkChanged(old, rec) && !(await can('approve'))) return { ok: false, need: 'approve' };
  if (t === 'counters') {
    // 1 Dec 2026 audit: a till's document counters (src/docnumbers.ts) only ever go up, so no device can make a
    // receipt or invoice number repeat (EFRIS). Not even an administrator: the pharmacy key may repair one.
    if (deleted) return { ok: false, need: 'the pharmacy key' };
    return countersOnlyUp(old, rec) ? { ok: true } : { ok: false, need: 'counters that only go up' };
  }
  if (t === 'shifts' && old?.closedAt) {
    // 11 Dec 2026 (the owner: "the dispenser can't edit their shift, only admin and pharmacist"): a closed shift and
    // the report kept with it change only with "Edit closed shifts" (src/shiftreport.ts); a re-send of it as stored
    // is fine. Removing a closed shift needs that and "See and close everyone's shifts".
    if (deleted) return (await can('shifts.all')) && (await can('shifts.edit')) ? { ok: true } : { ok: false, need: 'shifts.all+shifts.edit' };
    if (shiftView(old) !== shiftView(rec)) return (await can('shifts.edit')) ? { ok: true } : { ok: false, need: 'shifts.edit' };
  }
  if (!KNOWN_TABLES.has(t)) return { ok: false, need: 'a known table' };
  const rule = Object.hasOwn(TABLE_RULES, t) ? TABLE_RULES[t] : null;
  if (!rule) return { ok: true };
  const perms = deleted ? rule.delete : rule.write;
  return (await anyOf(can, perms)) ? { ok: true } : { ok: false, need: perms.join('|') };
}

/** 2026-12 audit: records every page reads as lists. One without its list crashed the page on every device. */
const LISTS: Record<string, string> = { notes: 'blocks', sales: 'items', purchases: 'items', proformas: 'items', purchaseOrders: 'items' };
/**
 * The record with the list its pages read: a missing one is empty and a damaged line is dropped, so nothing real is lost
 * and no page breaks on it. Not a record at all → null (refused).
 */
export function shaped(t: string, rec: any) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  const list = LISTS[t];
  if (!list) return rec;
  const given = rec[list];
  if (Array.isArray(given) && given.every((x: any) => x && typeof x === 'object')) return rec;
  return { ...rec, [list]: Array.isArray(given) ? given.filter((x: any) => x && typeof x === 'object') : [] };
}

/** What a shift holds: two records with the same view are the same shift (src/pages/Shifts.tsx, src/shiftreport.ts) */
const SHIFT_FIELDS = ['user', 'userId', 'branchId', 'openedAt', 'closedAt', 'float', 'counts', 'counted', 'expected', 'variance', 'note', 'summary', 'blind', 'rebuilt', 'edits', 'momo'];
export const shiftView = (r: any) => JSON.stringify(SHIFT_FIELDS.map((k) => r?.[k] ?? null));

// 2026-11-17 audit: direct chats ("dm:<uid>:<uid>") were sent to every staff device and only the apps hid them. A row
// of a chat table in a direct conversation now reaches its two participants only (the pharmacy key sees everything).
const DM_TABLES = new Set<any>(['messages', 'chatReads', 'chatPins', 'chatMarks']);
export function dmHidden(t: string, recText: any, uid: string) {
  if (!uid) return false;
  // 2026-11-26: a person's own table layouts (prefs "u:<uid>", src/layoutsync.tsx) reach that person only
  if (t === 'prefs') { try { return String(JSON.parse(recText || 'null')?.userId || '') !== String(uid); } catch { return true; } }
  if (!DM_TABLES.has(t)) return false;
  let conv;
  try { conv = String(JSON.parse(recText || 'null')?.conv || ''); } catch { return true; }
  return conv.startsWith('dm:') && !conv.slice(3).split(':').includes(String(uid));
}

/** 2026-11-26: a staff device writes only its own person's layout record (prefs "u:<uid>", for that uid) */
export const prefsRefused = (ch: any, uid: string) => ch.t === 'prefs' && (String(ch.id) !== 'u:' + uid || (!ch.deleted && String(ch.rec?.userId || '') !== String(uid)));

// Roles review (30 Nov 2026). Quick Edit saved changed costs on 139 medicines with no stock received, and any role that
// could add a medicine could change every cost and price. A medicine's (or batch's) cost now changes only with "Change
// cost prices", and its selling prices (retail, wholesale, pack prices) only with "Change selling prices", unless the
// same push carries what explains it: a delivery (a purchase, or a Purchase / Purchase edit movement) for whoever may
// receive or edit deliveries, or a change of the unit of issue (which divides cost and prices) for whoever may adjust
// stock. A kit's cost follows its contents, so whoever may build kits may change it.
/** Movement types that explain a cost or price change in the same push → who may make it */
export const EXPLAINS_PRICES: Record<string, any> = { Purchase: ['stock.receive', 'purchases.edit'], 'Purchase edit': ['stock.receive', 'purchases.edit'], 'Unit change': ['stock.adjust'] };
/** The permissions a push's documents allow a cost or price change for: changes → Set */
export function explainedBy(changes: any[]) {
  const out = new Set<any>();
  for (const c of changes || []) {
    if (!c || c.deleted) continue;
    if (c.t === 'purchases') { out.add('stock.receive'); out.add('purchases.edit'); }
    if (c.t === 'movements') for (const p of EXPLAINS_PRICES[c.rec?.type] || []) out.add(p);
  }
  return out;
}
const branchPrices = (r: any) => JSON.stringify(Object.entries(r?.branchPrice && typeof r.branchPrice === 'object' ? r.branchPrice : {}).map(([k, v]) => [k, num(v)]).filter(([, v]) => v).sort());
const packPrices = (r: any) => JSON.stringify((Array.isArray(r?.packs) ? r.packs : []).map((k: any) => [s(k?.name), num(k?.price), num(k?.wholesale)]));
/**
 * Does this change to a medicine or batch move its cost or selling prices without the right switch?
 * t: 'products' | 'batches' · before: the stored (or catalog) record · after: what it becomes · can(perm) →
 * boolean | Promise · explained: explainedBy(the push). → null when allowed, else the permission that was missing.
 */
export async function priceChangeNeed(t: string, before: any, after: any, can: any, explained: Set<any> = new Set<any>()) {
  if (!before || !after || (t !== 'products' && t !== 'batches')) return null;
  const costMoved = num(before.cost) !== num(after.cost);
  const priceMoved = t === 'products' && (num(before.price) !== num(after.price) || num(before.wholesale) !== num(after.wholesale) || packPrices(before) !== packPrices(after) || branchPrices(before) !== branchPrices(after));
  if (!costMoved && !priceMoved) return null;
  const byDocument = await anyOf(can, [...explained]);
  if (costMoved && !byDocument && !(await can('costs.edit'))) {
    const kit = t === 'products' && (after.form === 'Kit' || before.form === 'Kit');
    if (!(kit && (await can('medicines.manage')))) return 'costs.edit';
  }
  if (priceMoved && !byDocument && !(await can('prices.edit'))) return 'prices.edit';
  return null;
}
