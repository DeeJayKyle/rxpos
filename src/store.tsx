import { reorderAt } from './branchrules.ts';
import { rememberCloud } from './connectearly.ts';
import { draftOf, sealDraft } from './draft.ts';
import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, startTransition } from 'react';
import { idbGet, idbSet, idbDel, idbKeys, sealKvAtRest } from './idb.ts';
import { notePrices, takePrices, howOf } from './pricelog.ts';
import { createSync, collectChanges, startCoreEarly } from './sync.ts';
import { storage, diff, storageError, STORAGE_VERSION, openBuckets } from './storage.ts';
import { otherBranchOf } from './branchrights.ts';
import { toast } from './feedback.tsx';
import { featureSet, permissionsOf, roleKey, seesCosts } from './access.ts';
import { platformName } from './platform.ts';
import { endWebSession, isLeaving, keepsData } from './webpolicy.ts';
import { connectLive, disconnectLive, onLive } from './live.ts';
import { DEFAULT_CLOUD, tillNumber, cloudLogout } from './cloud.ts';
import { registerSession, endRenewal } from './session.ts';
import { nextNumber } from './docnumbers.ts';
import { pruneOf } from './historywindow.ts';
import { createStockIndexer } from './stockindex.ts';
import { clientAliases, asKept, foldFigures, ownClient, CLIENT_FIELD } from './custmerge.ts';
import { FIELD_TABLES, stampFields, mergeFields, sameRecord } from './fieldmerge.ts';
import { setUnsent } from './update.ts';
import { formatMoney, shortMoney } from './money.ts';
import { pharmacyDefaults, overrideKey, readOverrides, writeOverrides, editOverrides, settingsEqual, PHARMACY_FIELDS } from './pharmacy-settings.ts';
import { isKit, kitView } from './kits.ts';

const SESSION_KEY = 'pharmapos-session';
// "Remember me": the sign-in survives closing the app on this device for 7 days (otherwise it ends with the session).
// 2026-11-26 (sign-in audit): it was 30 days; the cloud sign-in behind it renews itself (src/session.ts). 1.31 (the
// owner's choice): there is no lock screen any more, so it reopens straight in as that person
const REMEMBER_KEY = 'rxpos-remember';
const REMEMBER_DAYS = 7;

// Every synced table. Records carry `updatedAt`; deletions leave a tombstone in `_tomb`.
export const TABLES = [
  'products', 'formulations', 'customers', 'suppliers', 'sales', 'proformas', 'purchases', 'movements',
  'prescriptions', 'expenses', 'expenseCategories', 'banks', 'bankTx', 'loans', 'payments', 'users',
  'batches', 'branches', 'transfers', 'audit', 'purchaseOrders', 'roles', 'messages', 'shifts', 'license', 'events', 'tempLogs', 'catalogHidden', 'quizResults',
  'stockCounts', 'countItems', 'supplierReturns', 'chatMarks', 'chatPins', 'chatReads', 'drafts',
  'anomalies', // sale checks written by the cloud (worker/anomalies.ts); only roles with the audit log receive them
  'dayCloses', // step 18: closed days per branch (src/dayclose.ts)
  'counters', // step 7: each till's document counts (src/docnumbers.ts), saved with the documents they number
  'insurers', // step 22: insurers and their schemes (src/insurance.ts)
  // step 26 (from the Flutter app): Payroll & HR (the cloud sends them only to roles with Payroll) and report emails
  'employees', 'attendance', 'salaryAdvances', 'payrolls', 'reportSchedules',
  'notes', // 2026-11-14: Notes & SOP pages (src/notes.ts)
  'bankMatches', // 2026-12 audit: cash book lines seen on the bank statement (src/finance.ts)
  'recalls', // 2026-12 audit: who was reached after a batch recall (src/pages/Controlled.tsx)
  'cashMoves', // Nov 2026 audit item 7: cash paid into or out of the till during a shift (src/cashmoves.ts)
  'missedSales', // 2026-11-27: customers turned away because a medicine was out of stock (src/missed.ts)
  'vouchers', // 2026-11-29: loyalty vouchers (src/loyalty.ts)
  'homeDeliveries', // 1.56: sales taken to the customer (src/homedelivery.ts)
  'priceChanges', // 1.57: every price changed on a medicine (src/pricelog.ts)
  'prefs', // 2026-11-26: each person's table and tab layouts, on every device they sign in on (src/layoutsync.tsx)
  'fiscal', // URA EFRIS fiscal receipts, one per sale, written by the cloud only (worker/efris.ts, src/efris.ts)
];
// What is persisted on the device, one IndexedDB key per part
const PARTS = [...TABLES, 'settings', '_tomb'];
export const MAIN_BRANCH = 'main';

export async function listSnapshots() {
  return (await idbKeys()).filter((k: any) => String(k).startsWith('snap:')).sort().reverse().map((k: any) => k.slice(5));
}
/** A day's undo copy as the screens expect the pharmacy: the copies made by snapshot.worker.js hold the stored
 *  record buckets ({ v: 2, rows, settings, tomb }); older copies are the whole pharmacy already */
export async function loadSnapshot(date: any) {
  const s = await idbGet('snap:' + date);
  if (s?.v !== 2) return s;
  const tables: Record<string, any> = {};
  for (const { t, rs } of await openBuckets(s.rows)) { const list = (tables[t] ??= []); for (const r of rs) list.push(r); } // sealed buckets (src/vault.ts)
  return fromRecords({ tables, settings: s.settings, tomb: s.tomb });
}

/** The daily undo copy made by a worker straight from IndexedDB (true), or not possible here (false: the caller
 *  makes it the old way) */
function snapshotOffThread(key: any) {
  return new Promise((resolve) => {
    let w, url;
    try {
      url = URL.createObjectURL(new Blob([`(${snapshotWorkerMain})()`], { type: 'text/javascript' }));
      w = new Worker(url);
    } catch { if (url) URL.revokeObjectURL(url); return resolve(false); }
    const end = (ok: any) => { clearTimeout(t); w.terminate(); URL.revokeObjectURL(url); resolve(ok); };
    const t = setTimeout(() => end(false), 120000);
    w.onmessage = ({ data }) => { if (!data?.ok) console.warn('Daily copy:', data?.error); end(!!data?.ok); };
    w.onerror = (e) => { e.preventDefault?.(); end(false); };
    w.postMessage({ key });
  });
}

// id helper lives in ids.js (pure, unit-tested); imported for use here and re-exported so existing imports work.
import { uid } from './ids.ts';
import { snapshotWorkerMain } from './snapshot.worker.ts';
export { uid };
export const now = () => new Date().toISOString();
// Date helpers live in dates.js (pure, unit-tested); imported for use here and re-exported so existing imports from
// store.jsx keep working.
import { localDate, today, dayOf, monthOf, daysUntil, daysSince } from './dates.ts';
import { deviceSettings, onDevice } from './device.ts';
export { localDate, today, dayOf, monthOf, daysUntil, daysSince };

export { batchValue, stockValue } from './stockvalue.ts';
// Pricing, stock alerts, balances, supplier prices, CSV and phone rules live in pharmacyrules.ts (pure, typed,
// unit-tested); re-exported so existing imports from store.tsx keep working.
export { markupPrice, isLowStock, expiryBatches, expiryCounts, toCSV, supplierPrices, customerBalance, customerPoints, supplierBalance, normalizePhone, fillTemplate } from './pharmacyrules.ts';

// ---------- passwords ----------
const hex = (buf: any) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Legacy (v1.0/1.1) unsalted hash — still accepted at sign-in, then upgraded. */
export async function hashPassword(pw: any) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pharmapos:' + pw)));
}
async function pbkdf2(pw: any, salt: any) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' }, key, 256));
}
/** Salted, slow hash for new and changed passwords: returns fields to store on the user record. */
export async function makePassword(pw: any) {
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return { algo: 'pbkdf2', salt, hash: await pbkdf2(pw, salt) };
}
export async function verifyPassword(u: any, pw: any) {
  if (!u?.hash) return false;
  return u.algo === 'pbkdf2' ? (await pbkdf2(pw, u.salt)) === u.hash : (await hashPassword(pw)) === u.hash;
}

// ---------- draft helpers (used inside update(d => …)) ----------
export function put(d: any, table: any, rec: any) {
  let r = { ...rec, id: rec.id || uid(), updatedAt: now() };
  const i = d[table].findIndex((x: any) => x.id === r.id);
  if (i >= 0 && CLIENT_FIELD[table]) r = ownClient(table, d[table][i], r, d.customers); // 1.56: a merged client's record keeps its own id
  // step 14: medicines, clients, suppliers and batches remember when each field changed, so edits from two devices merge
  if (i >= 0 && FIELD_TABLES.has(table)) r = stampFields(d[table][i], r, r.updatedAt);
  if (i >= 0 && table === 'products') notePrices(d, d[table][i], r); // 1.57: who changed a price (src/pricelog.ts)
  if (i >= 0) d[table][i] = r;
  else d[table].unshift(r);
  return r;
}
/** Many records into one table in a single pass (put() searches the table for each record: slow for thousands) */
export function putMany(d: any, table: any, recs: any) {
  const at = now();
  const index = new Map<any, any>(d[table].map((x: any, i: any) => [x.id, i]));
  const added: any[] = [];
  const out = recs.map((rec: any) => {
    let r = { ...rec, id: rec.id || uid(), updatedAt: at };
    const i = index.get(r.id);
    if (i !== undefined && i >= 0 && CLIENT_FIELD[table]) r = ownClient(table, d[table][i], r, d.customers);
    if (i !== undefined && FIELD_TABLES.has(table)) r = stampFields(d[table][i], r, at);
    if (i !== undefined && i >= 0 && table === 'products') notePrices(d, d[table][i], r);
    if (i !== undefined) d[table][i] = r; else { added.push(r); index.set(r.id, -1); }
    return r;
  });
  if (added.length) d[table] = [...added.reverse(), ...d[table]]; // new ones first, as put() does
  return out;
}
export function del(d: any, table: any, id: any) {
  d[table] = d[table].filter((x: any) => x.id !== id);
  d._tomb.push({ t: table, id, at: now() });
  // a standard-catalog medicine is built into the app: remember that this pharmacy removed it
  if (table === 'products' && isBaseId(id)) put(d, 'catalogHidden', { id });
}

// ---------- standard catalog (built into the app, shared by every pharmacy) ----------
// The 9,710 standard medicines are not stored per pharmacy in the cloud. Each device lays them underneath the
// pharmacy's own medicines; only medicines a pharmacy adds or changes are synced. That keeps cloud writes tiny.
export const BASE_AT = '2000-01-01T00:00:00.000Z';
export const isBaseId = (id: any) => /^cat-\d+$/.test(String(id));
/** Untouched catalog items never leave the device */
export const isUntouchedBase = (r: any) => r._base && r.updatedAt === BASE_AT;
let catalog: any = null;
export async function loadCatalog() {
  if (!catalog) catalog = (await import('./data/catalog.json')).default;
  return catalog;
}
const baseProduct = ([name, generic, form, price, wholesale, cost, barcode, unit]: any, i: any) => ({
  id: 'cat-' + (i + 1), name, generic, form, price, wholesale: wholesale || price, cost: cost || Math.round((wholesale || price) * 0.8),
  barcode: barcode || '2' + String(i + 1).padStart(11, '0'), unit, reorder: 0, fromCatalog: true, _base: true, updatedAt: BASE_AT,
});
/** Add (or remove, if the owner switched the catalog off) the built-in medicines. Returns the same object when nothing changes. */
export function withCatalog(d: any, cat = catalog) {
  if (!cat || !d) return d;
  const on = d.license?.[0]?.features?.catalog !== false;
  const hidden = new Set<any>((d.catalogHidden || []).map((h: any) => h.id));
  const keep = d.products.filter((p: any) => !(isUntouchedBase(p) && (!on || hidden.has(p.id))));
  const have = new Set<any>(keep.map((p: any) => p.id));
  const add: any[] = [];
  if (on) cat.rows.forEach((r: any, i: any) => { const id = 'cat-' + (i + 1); if (!have.has(id) && !hidden.has(id)) add.push(baseProduct(r, i)); });
  if (!add.length && keep.length === d.products.length) return d;
  return { ...d, products: add.length ? keep.concat(add) : keep };
}
/**
 * Erase the pharmacy's data on every device (deletions sync): sales, stock, customers, suppliers, finance, users…
 * Always keeps: the person doing it (so they can still sign in), roles, the licence and the built-in defaults
 * (walk-in customer, cash drawer, main branch). keepMedicines also keeps products, formulations and expense categories.
 */
export function eraseData(d: any, { keepMedicines = true, keepUserId }: Record<string, any> = {}) {
  const keepTables = new Set<any>(['license', 'roles', ...(keepMedicines ? ['products', 'formulations', 'expenseCategories'] : [])]);
  const keepIds: Record<string, any> = { customers: 'walk-in', banks: 'cash-drawer', branches: MAIN_BRANCH, users: keepUserId };
  let n = 0;
  for (const t of TABLES) {
    if (keepTables.has(t)) continue;
    const gone = d[t].filter((r: any) => r.id !== keepIds[t]);
    if (!gone.length) continue;
    const at = now();
    d[t] = d[t].filter((r: any) => r.id === keepIds[t]);
    for (const r of gone) d._tomb.push({ t, id: r.id, at });
    n += gone.length;
  }
  return n;
}
/** Record a stock movement. Stock is always the sum of movements, so devices that worked offline merge safely. */
export function move(d: any, { productId, qty, type, ref = '', note = '', user = '', batchId = null, branchId = MAIN_BRANCH, reason, approvedBy }: any) {
  // stock review (27 Nov 2026): a hand change keeps its reason code and the manager who approved it (src/stockcontrol.ts)
  return put(d, 'movements', { id: uid(), productId, qty: Number(qty), type, ref, note, user, batchId, branchId, date: now(), ...(reason ? { reason: String(reason) } : {}), ...(approvedBy ? { approvedBy: String(approvedBy) } : {}) });
}
/** Create a batch (lot) for a product; reuses an existing batch with the same number and expiry. */
export function addBatch(d: any, { productId, batch, expiry, cost }: any) {
  const code = String(batch || '').trim();
  const existing = d.batches.find((b: any) => b.productId === productId && b.batch === code && (b.expiry || '') === (expiry || ''));
  if (existing) return existing;
  return put(d, 'batches', { id: uid(), productId, batch: code || 'B' + today().replace(/-/g, '').slice(2), expiry: expiry || '', cost: Number(cost) || 0, received: today() });
}
/** Append to the audit trail (who did what, when, where). */
export function audit(d: any, user: any, action: any, details = '', branchId = MAIN_BRANCH) {
  put(d, 'audit', { id: uid(), date: now(), user: user?.name || user || '', action, details, branchId });
}
// FEFO allocation lives in fefo.js (pure, unit-tested); re-exported so existing imports from store.jsx keep working.
export { allocate } from './fefo.ts';

// Fixed ids so the same defaults created on two devices merge instead of duplicating
const FORMS = ['Tablets', 'Capsules', 'Syrups', 'Suspensions', 'Injectables', 'Infusions', 'Creams', 'Ointments', 'Gels', 'Drops', 'Eye Drops', 'Ear Drops', 'Inhalers', 'Sachets', 'Suppositories', 'Pessaries', 'Lotions', 'Powders', 'Devices', 'Surgicals', 'Cosmetics', 'Supplements', 'Sundries', 'Others'];
const EXPENSE_CATS = ['Rent', 'Salaries', 'Electricity', 'Water', 'Transport', 'Airtime & Internet', 'Licenses & Fees', 'Repairs', 'Stationery', 'Other'];

export const DEFAULT_PAYMENT_METHODS: any[] = [
  { id: 'cash', name: 'Cash', type: 'cash' },
  { id: 'momo', name: 'Mobile Money', type: 'momo' },
  { id: 'card', name: 'Card', type: 'other' },
  { id: 'bank', name: 'Bank Transfer', type: 'other' },
  { id: 'insurance', name: 'Insurance', type: 'other' },
  { id: 'credit', name: 'Credit', type: 'credit' },
];

/** Factory defaults for settings (also used by "Restore default settings") */
export function defaultSettings() {
  return {
    name: 'My Pharmacy', address: '', phone: '', license: '', currency: 'UGX', decimals: 0, taxRate: 0,
    wholesaleMarkup: 25, retailMarkup: 50, priceRound: 0, minMargin: 20, expiryWarnDays: 90,
    receiptFooter: 'Thank you for your purchase. Get well soon!', paperWidth: 80, autoPrint: false,
    leadDays: 7, coverDays: 30, deadDays: 90,
    smsRefill: 'Hello {name}, this is {pharmacy}. Your refill of {medicine} is due on {date}. Reply or visit us to collect. Get well soon!',
    smsDebt: 'Hello {name}, this is a friendly reminder from {pharmacy} that your balance of {amount} is due. Thank you.',
    paymentMethods: DEFAULT_PAYMENT_METHODS, clientCapture: 'optional', features: {}, adminWhatsApp: '',
  };
}

function blankDb() {
  const t0 = '2000-01-01T00:00:00.000Z';
  const d: Record<string, any> = Object.fromEntries(TABLES.map((t) => [t, []]));
  d.formulations = FORMS.map((name) => ({ id: 'form-' + name.toLowerCase().replace(/\W+/g, '-'), name, updatedAt: t0 }));
  d.expenseCategories = EXPENSE_CATS.map((name) => ({ id: 'expcat-' + name.toLowerCase().replace(/\W+/g, '-'), name, updatedAt: t0 }));
  d.customers = [{ id: 'walk-in', name: 'Walk-in Customer', phone: '', updatedAt: t0 }];
  d.banks = [{ id: 'cash-drawer', name: 'Cash at hand', account: '', opening: 0, updatedAt: t0 }];
  d.branches = [{ id: MAIN_BRANCH, name: 'Main branch', address: '', updatedAt: t0 }];
  d.settings = { ...defaultSettings(), updatedAt: t0 };

  d._tomb = [];
  return d;
}

const SAMPLE: any[] = [
  ['Paracetamol 500mg', 'Paracetamol', 'Analgesic', 'Tablets', 30, 50, 100, 1200, 200, 400],
  ['Amoxicillin 500mg', 'Amoxicillin', 'Antibiotic', 'Capsules', 120, 180, 250, 600, 100, 200, true],
  ['Ibuprofen 400mg', 'Ibuprofen', 'NSAID', 'Tablets', 40, 70, 100, 800, 150, 25],
  ['Metformin 500mg', 'Metformin', 'Antidiabetic', 'Tablets', 60, 90, 150, 90, 120, 300, true],
  ['Amlodipine 5mg', 'Amlodipine', 'Antihypertensive', 'Tablets', 50, 80, 150, 400, 100, 500, true],
  ['Omeprazole 20mg', 'Omeprazole', 'PPI', 'Capsules', 70, 110, 200, 350, 80, 60],
  ['ORS Sachet', 'Oral Rehydration Salts', 'Electrolyte', 'Sachets', 300, 400, 500, 40, 50, 700],
  ['Cough Syrup 100ml', 'Dextromethorphan', 'Antitussive', 'Syrups', 3500, 4500, 6000, 60, 20, 15],
  ['Vitamin C 1000mg', 'Ascorbic acid', 'Supplement', 'Tablets', 80, 120, 200, 500, 100, 365],
  ['Artemether/Lumefantrine 20/120', 'Artemether/Lumefantrine', 'Antimalarial', 'Tablets', 4000, 5500, 7000, 75, 30, 240, true],
];

export function addSampleData(d: any, user: any, branchId = MAIN_BRANCH) {
  SAMPLE.forEach(([name, generic, category, form, cost, wholesale, price, stock, reorder, expDays, rx], i) => {
    const p = put(d, 'products', { name, generic, category, form, cost, wholesale, price, reorder, unit: 'Piece', barcode: '62000000' + String(1000 + i), rx: !!rx });
    const b = addBatch(d, { productId: p.id, batch: 'B' + Math.floor(1000 + Math.random() * 9000), expiry: localDate(Date.now() + expDays * 864e5), cost });
    move(d, { productId: p.id, qty: stock, type: 'Opening stock', user, batchId: b.id, branchId });
  });
  put(d, 'suppliers', { name: 'Sample Wholesale Ltd', contact: '', phone: '', email: '', address: '' });
}

/**
 * Take back one change that could not be saved when other changes were made after it: each record it wrote or
 * removed goes back to how it was before, unless a later change touched that record since (the later one stands).
 * cur: the state now, prev / d: the state before and after the failed change, c: its diff.
 */
function undoChange(cur: any, prev: any, d: any, c: any) {
  const next = { ...cur };
  const touched = new Map<any, any>();
  for (const { t, rec } of c.puts || []) (touched.get(t) || touched.set(t, new Set<any>()).get(t)).add(String(rec.id));
  for (const { t, id } of c.dels || []) (touched.get(t) || touched.set(t, new Set<any>()).get(t)).add(String(id));
  for (const [t, ids] of touched) {
    const pick = (list: any) => new Map<any, any>((list || []).filter((r: any) => ids.has(String(r.id))).map((r: any) => [String(r.id), r]));
    const was = pick(prev[t]), mine = pick(d[t]), now = pick(cur[t]);
    const revert = new Set<any>([...ids].filter((id) => (mine.has(id) ? now.get(id) === mine.get(id) : !now.has(id))));
    if (!revert.size) continue;
    const list = (cur[t] || []).flatMap((r: any) => (revert.has(String(r.id)) ? (was.has(String(r.id)) ? [was.get(String(r.id))] : []) : [r]));
    for (const id of revert) if (!now.has(id) && was.has(id)) list.unshift(was.get(id)); // removed by the failed change
    next[t] = list;
  }
  if (c.settings && cur.settings === d.settings) next.settings = prev.settings;
  if (c.tomb && cur._tomb === d._tomb) next._tomb = prev._tomb;
  return next;
}

const draft = (db: any) => draftOf(db, PARTS);
const seal = (d: any, db: any) => sealDraft(d, db, PARTS);

/** The same save, but the cloud now sends more of it: a role given cost prices or staff emails downloads again (worker/costs.ts) */
const costed = (r: any) => (r?.items || []).some((i: any) => Number(i?.cost) > 0);
const fuller = (t: string, mine: any, theirs: any) => (t === 'users' ? !!theirs?.email && !mine.email : t === 'sales' ? costed(theirs) && !costed(mine) : false);

/** Merge records pulled from the hub: last writer (by updatedAt) wins per record. */
/** The pharmacy with the cloud's copies of `keys` in place of this device's, even where this device's is newer: an
 *  action the cloud refused whole (1.60). One the cloud never had goes; one still waiting to be sent is left alone. */
export function takeBack(db: any, keys: string[], rows: any[], waiting: Set<string> = new Set()) {
  const back = new Set(keys.filter((k) => !waiting.has(k) && !k.startsWith('settings|')));
  const next = { ...db, _tomb: (db._tomb || []).filter((x: any) => !back.has(x.t + '|' + x.id)) };
  for (const t of new Set([...back].map((k) => k.slice(0, k.indexOf('|'))))) if (Array.isArray(db[t])) next[t] = db[t].filter((r: any) => !back.has(t + '|' + r.id));
  return mergeRemote(next, rows.filter((r: any) => back.has(r.t + '|' + r.id) && !r.deleted));
}
export function mergeRemote(db: any, changes: any) {
  const d = draft(db);
  const index: Record<string, any> = {};
  let gone = null; // records deleted on this device, by `t|id` → when (a full download must not bring them back)
  for (const ch of changes) {
    if (ch.t === 'settings') {
      if (!d.settings.updatedAt || ch.at > d.settings.updatedAt) d.settings = { ...d.settings, ...ch.rec, updatedAt: ch.at };
      // the pharmacy's details belong to the Owner console: the cloud's always win, even over newer local settings
      else if (ch.rec) for (const [k] of PHARMACY_FIELDS) if (k in ch.rec && ch.rec[k] !== d.settings[k]) d.settings = { ...d.settings, [k]: ch.rec[k] };
      continue;
    }
    if (!d[ch.t]) continue;
    index[ch.t] ??= new Map<any, any>(d[ch.t].map((r: any, i: any) => [r.id, i]));
    const i = index[ch.t].get(ch.id);
    const local = i !== undefined ? d[ch.t][i] : null;
    // step 14: a medicine, client, supplier or batch held here merges field by field (the newer value of each wins)
    if (local && !ch.deleted && ch.rec && FIELD_TABLES.has(ch.t)) {
      const merged = mergeFields(local, local.updatedAt, { ...ch.rec, id: ch.id }, ch.at);
      if (!sameRecord(merged, local)) d[ch.t][i] = merged;
      continue;
    }
    if (local && local.updatedAt >= ch.at && !(local.updatedAt === ch.at && !ch.deleted && fuller(ch.t, local, ch.rec))) continue;
    if (!local && !ch.deleted) {
      gone ??= new Map<any, any>(d._tomb.map((x: any) => [x.t + '|' + x.id, x.at]));
      if (gone.get(ch.t + '|' + ch.id) >= ch.at) continue;
    }
    if (ch.deleted) {
      if (local) { d[ch.t] = d[ch.t].filter((r: any) => r.id !== ch.id); delete index[ch.t]; }
    } else if (local) d[ch.t][i] = { ...ch.rec, updatedAt: ch.at };
    else { d[ch.t].push({ ...ch.rec, updatedAt: ch.at }); index[ch.t].set(ch.id, d[ch.t].length - 1); }
  }
  // newest first, like local inserts (only the lists that received something: re-sorting 40,000 sales on every
  // small sync made phones lag)
  const touched = new Set<any>(changes.map((c: any) => c.t));
  ['sales', 'purchases', 'expenses', 'payments', 'bankTx', 'proformas', 'prescriptions', 'transfers', 'audit', 'purchaseOrders', 'stockCounts', 'supplierReturns', 'cashMoves', 'homeDeliveries'].forEach((t) => {
    if (touched.has(t)) d[t].sort((a: any, b: any) => String(b.date || '').localeCompare(String(a.date || '')));
  });
  return seal(d, db);
}

// ---------- device storage helpers (src/storage.ts holds the contract) ----------
/** Built-in catalog medicines nobody changed are rebuilt from the app on every start: never stored */
const skipRecord = (r: any) => isUntouchedBase(r);
/** Built-in defaults nobody changed (walk-in customer, cash drawer…) are stored but every device already has them */
const noSync = (r: any) => r.updatedAt === BASE_AT;
const DATED = ['sales', 'purchases', 'expenses', 'payments', 'bankTx', 'proformas', 'prescriptions', 'transfers', 'audit', 'purchaseOrders', 'stockCounts', 'supplierReturns', 'movements', 'messages', 'cashMoves', 'homeDeliveries'];
// newest first. ISO times compare correctly as plain strings; localeCompare is far slower on 50,000 rows at start-up
const desc = (x: any, y: any) => (x < y ? 1 : x > y ? -1 : 0);
const byDate = (a: any, b: any) => desc(String(a.date || ''), String(b.date || ''));
const byChange = (a: any, b: any) => desc(String(a.updatedAt || ''), String(b.updatedAt || ''));
/** The pharmacy as the screens expect it (lists newest first) from one entry per record */
function fromRecords({ tables, settings, tomb }: any) {
  const out: Record<string, any> = { _tomb: tomb || [] };
  if (settings) out.settings = settings;
  for (const t of TABLES) out[t] = (tables[t] || []).sort(DATED.includes(t) ? byDate : byChange);
  return out;
}
const countOf = (d: any) => Object.fromEntries(TABLES.map((t) => [t, d[t].filter((r: any) => !skipRecord(r)).length]));
/**
 * One-time move from the 1.5 storage (one IndexedDB value per table, rewritten whole on every change) to one entry
 * per record. The 1.5 copy is left untouched (removeOldTableCopies deletes it 14 days later), the new copy is read
 * back and compared before it is used, and the changes 1.5 had not sent to the cloud yet go into the outbox in the
 * same transaction, so nothing waiting is lost.
 */
async function migrateLegacy(base: any, fill: any, cfg: any) {
  let saved;
  const parts = await Promise.all(PARTS.map((k) => idbGet('t:' + k)));
  if (parts.some((p) => p !== undefined)) saved = Object.fromEntries(PARTS.map((k, i) => [k, parts[i]]).filter(([, v]) => v !== undefined));
  else saved = (await idbGet('db')) || null; // data saved by version 1.0
  // no copy from before the upgrade was read: starting clean would wipe records or unsent changes that are still
  // stored (a missing storage-version key, say), so that is refused and shown as a storage problem instead
  if (!saved) {
    const [recs, left] = await Promise.all([storage().recordCount(), storage().count()]);
    if (recs || left) throw new Error(`the stored pharmacy (${recs} record group(s), ${left} unsent change(s)) could not be opened, and it was not replaced`);
  }
  const d = saved ? fill(saved) : base;
  const want = countOf(d);
  const unsent = saved && cfg?.key ? collectChanges(d, cfg.pushedAt).map((ch) => ({ op: uid(), txn: 'migration', t: ch.t, id: String(ch.id), deleted: !!ch.deleted, at: ch.at })) : [];
  for (let attempt = 1; ; attempt++) {
    await storage().commit({ ...diff(null, d, { tables: TABLES, local: false, skip: skipRecord }), settings: d.settings, tomb: d._tomb, ops: unsent, reset: true, clearOutbox: true, version: STORAGE_VERSION,
      kv: saved ? { 'migrated-v1-at': now(), 'migrated-v1-counts': want } : {} });
    const back = await storage().load();
    const got = back && countOf(fromRecords(back));
    const same = got && TABLES.every((t) => got[t] === want[t]) && (back.settings?.updatedAt || '') === (d.settings?.updatedAt || '') && back.tomb.length === d._tomb.length;
    if (same) return d;
    if (attempt >= 2) throw new Error('the storage upgrade could not be verified (the copy from before it is kept: This device → Restore the copy from before the upgrade)');
  }
}
/** Restore the 1.5 copy kept by migrateLegacy (recovery, from This device). Reload afterwards. */
export async function restoreLegacyCopy() {
  if (!(await idbGet('t:sales')) && !(await idbGet('db'))) throw new Error('There is no copy from before the upgrade on this device.');
  const left = await storage().count();
  if (left) throw new Error(`${left} change(s) haven't reached the cloud yet. Let them send first, then restore.`);
  // the copy is older than the cloud: pull everything again after restoring, so nothing made since is missing
  const cfg = await idbGet('sync');
  if (cfg) await idbSet('sync', { ...cfg, cursor: 0, lastSync: '' });
  await storage().commit({ puts: [], dels: [], ops: [], kv: { 'storage-version': 1 } });
}
/** The 1.5 copy is removed 14 days after a verified upgrade (it is only kept for recovery) */
async function removeOldTableCopies() {
  if (!keepsData()) return;
  const at = await idbGet('migrated-v1-at');
  if (!at || Date.now() - Date.parse(at) < 14 * 864e5 || (await idbGet('migrated-v1-removed'))) return;
  for (const k of PARTS) await idbDel('t:' + k);
  await idbDel('db');
  await idbSet('migrated-v1-removed', now());
}

const Ctx = createContext<any>(null);
// Sync status, changes waiting and storage problems change often while syncing: they have their own context, so a
// sync running in the background re-renders only what shows them (the clock pill, This device), never the pages.
const SyncCtx = createContext<any>({ syncStatus: { state: 'off' }, pending: 0, storageIssue: '' });

// when the person last touched the app: heavy background jobs (the daily copy, the weekly reorder levels) wait for a
// quiet moment, so they never land in the middle of a sale or a page change
let lastInput = Date.now();
if (typeof window !== 'undefined') for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
/** Resolves once nobody has touched the app for [quietMs], the app is on screen and the browser is idle */
export async function whenQuiet(quietMs = 30000) {
  while (Date.now() - lastInput < quietMs || document.visibilityState !== 'visible') await new Promise((r) => setTimeout(r, 5000));
  await new Promise((r) => (window.requestIdleCallback as unknown ? requestIdleCallback(r, { timeout: 30000 }) : setTimeout(r, 1)));
}

/** A table with merged clients' records read as the kept client's (the same list while nobody is merged) */
const useKept = (t: string, db: any, alias: Map<string, string>) => useMemo(() => asKept(t, db?.[t], alias), [t, db?.[t], alias]); // eslint-disable-line react-hooks/exhaustive-deps

export function StoreProvider({ children }: any) {
  const [db, setDb] = useState<any>(null);
  const [syncCfg, setSyncCfgState] = useState<any>(null);
  const [overrideRevision, setOverrideRevision] = useState(0);
  const localSettingsKey = overrideKey(syncCfg?.url, syncCfg?.tenant || syncCfg?.slug);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- overrideRevision: re-read this device's overrides after an edit
  const pharmacyOverrides = useMemo(() => readOverrides(localSettingsKey), [localSettingsKey, overrideRevision]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only the shared settings matter here, not every record change
  const effectiveSettings = useMemo(() => db ? { ...db.settings, ...pharmacyOverrides } : null, [db?.settings, pharmacyOverrides]);
  // stage 4 of the faster sync: a device keeping recent history carries the cloud's brought-forward figures with the
  // records (src/balances.ts windowSums, src/stockindex.ts); without a window there are none and nothing changes
  const win = syncCfg?.window && syncCfg?.balances?.W === syncCfg.window ? syncCfg.balances : null;
  // 1.56: a client merged into another (src/custmerge.ts): the screens see one client, with both histories; what is stored
  // is unchanged. With nobody merged every list is the very same one, as before
  const aliasKey = useMemo(() => JSON.stringify([...clientAliases(db?.customers)]), [db?.customers]);
  const alias = useMemo(() => new Map<string, string>(JSON.parse(aliasKey)), [aliasKey]);
  const keptClients = useMemo(() => (alias.size ? db.customers.filter((c: any) => !alias.has(String(c.id))) : db?.customers), [db?.customers, alias]);
  const [kSales, kPays, kRx, kVouchers, kPf, kHome] = [useKept('sales', db, alias), useKept('payments', db, alias), useKept('prescriptions', db, alias), useKept('vouchers', db, alias), useKept('proformas', db, alias), useKept('homeDeliveries', db, alias)];
  const viewWin = useMemo(() => (win && alias.size ? { ...win, customer: foldFigures(win.customer, alias), points: foldFigures(win.points, alias) } : win), [win, alias]);
  const viewDb = useMemo(() => db ? { ...db, settings: effectiveSettings, ...(viewWin ? { _window: viewWin } : {}),
    ...(alias.size ? { customers: keptClients, sales: kSales, payments: kPays, prescriptions: kRx, vouchers: kVouchers, proformas: kPf, homeDeliveries: kHome, _alias: alias, _merged: db.customers.filter((c: any) => alias.has(String(c.id))) } : {}) } : null,
  [db, effectiveSettings, viewWin, alias, keptClients, kSales, kPays, kRx, kVouchers, kPf, kHome]);
  const [syncStatus, setSyncStatus] = useState({ state: 'off' });
  const [user, setUserState] = useState(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) as string);
      if (s) return s;
      const r = JSON.parse(localStorage.getItem(REMEMBER_KEY) as string);
      if (r?.user && r.until > Date.now()) return r.user; // 1.31: no lock screen (the owner's choice), straight in
      localStorage.removeItem(REMEMBER_KEY);
    } catch { /* storage blocked */ }
    return null;
  });
  // The latest state, always (updates read and write it synchronously, so two quick actions never lose each other)
  const dbRef = useRef<any>(null);
  const setState = useCallback((next: any) => { dbRef.current = next; setDb(next); }, []);
  // Records from the cloud: the device's copy (dbRef) changes at once, the screen catches up as a low-priority
  // update that React interrupts for any tap or key, so syncing in the background never makes the app lag
  const setStateInBackground = useCallback((next: any) => { dbRef.current = next; startTransition(() => setDb(next)); }, []);
  const [storageIssue, setStorageIssue] = useState(''); // a write to the device failed (shown as Needs attention)

  const readFailed = useRef(''); // set when the stored pharmacy could not be read: commits and sync are blocked
  // ---------- load (with the one-time move to record-level storage, verified before it is used) ----------
  useEffect(() => {
    (async () => {
      let cfg = null, loaded = null;
      const base = blankDb();
      const fill = (saved: any) => {
        const d = { ...base, ...saved, settings: { ...base.settings, ...(saved.settings || {}) }, _tomb: saved._tomb || [] };
        TABLES.forEach((t) => { if (!Array.isArray(d[t])) d[t] = base[t]; });
        if (!d.branches.length) d.branches = base.branches;
        return d;
      };
      try {
        await sealKvAtRest({ only: 'sync' }).catch(console.error); // the sign-in, sealed before anything reads it (src/vault.ts)
        cfg = await idbGet('sync');
        const rec = await storage().load(); // seals records still stored as plain text (storage.js)
        if (rec) loaded = fill(fromRecords(rec));
        else {
          loaded = await migrateLegacy(base, fill, cfg);
          // the changes it had not sent are in the outbox now: don't queue them a second time
          if (cfg) { cfg = { ...cfg, outboxV2: true }; await idbSet('sync', cfg); }
        }
      } catch (e: any) {
        console.error(e);
        // the pharmacy could not be read: the app opens empty, but nothing is written and nothing syncs until it is
        // reopened and reads again, so an empty screen can never be saved over (or sent in place of) the real records
        readFailed.current = 'RxPOS could not read this device\'s storage: ' + (e.message || e) + '. Nothing was deleted; close other RxPOS windows and reopen. Changes are not saved until it can be read.';
        setStorageIssue(readFailed.current);
      }
      setState(loaded || base);
      loadCatalog().then((cat) => { const prev = dbRef.current; const next = withCatalog(prev, cat); if (next !== prev) setState(next); }).catch(console.error);
      // devices set up on the old free addresses (rxpos.pages.dev, *.workers.dev) move to rxposug.com
      const moved = cfg?.url && /rxpos\.pages\.dev|pharmapos\.pharmapos\.workers\.dev/.test(cfg.url) ? { url: DEFAULT_CLOUD } : {};
      // web version: nothing is kept between visits, so the pharmacy is downloaded from the start every time
      // (with a new device id too: the cloud never sends a device its own changes back, and this page holds none of them)
      const fresh = !keepsData() && cfg ? { deviceId: uid(), cursor: 0, pushedAt: '', lastSync: '', epoch: undefined, outboxV2: true } : {};
      const startCfg = { deviceId: uid(), url: '', key: '', pushedAt: '', cursor: 0, branchId: MAIN_BRANCH, ...(cfg || {}), ...moved, ...fresh };
      setSyncCfgState(startCfg);
      if (startCfg.url) rememberCloud(startCfg.url); // 1.46: connect early next time (src/connectearly.ts)
      if (!keepsData()) startCoreEarly(startCfg); // 1.42 item 27: the website's download starts now (src/sync.ts)
      removeOldTableCopies().catch(console.error);
      // the one-time move to sealed copies (daily copies, backups, old tables): in the background, once
      if (keepsData()) whenQuiet(5000).then(() => sealKvAtRest()).catch(console.error);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- save: every change goes to the device in one transaction, in order ----------
  const chain = useRef(Promise.resolve());
  const persist = useCallback((c: any) => {
    if (!c.puts.length && !c.dels.length && !c.ops.length && !c.settings && !c.tomb && !c.reset) return Promise.resolve();
    if (readFailed.current) return Promise.reject(new Error(readFailed.current));
    const p = chain.current.then(() => storage().commit(c));
    chain.current = p.catch(() => {});
    return p.then(() => setStorageIssue((x) => (x ? '' : x)), (e) => { setStorageIssue(e.message); throw e; });
  }, []);

  // Daily on-device snapshot (last 7 kept) so a mistake can be undone even without a hub or manual backup
  // (checked once a day by key name only: reading the snapshot back to see if it exists copied the whole pharmacy
  // after every change; the copy is written when the device is idle)
  const snappedDay = useRef('');
  useEffect(() => {
    if (!db || !db.users.length || !keepsData()) return; // the web version keeps no copies on the computer
    const key = 'snap:' + today();
    if (snappedDay.current === key) return;
    const t = setTimeout(async () => {
      try {
        if ((await idbKeys()).includes(key)) { snappedDay.current = key; return; }
        await whenQuiet(); // reading every record still competes with a sale's save: wait for a quiet moment
        // a worker reads the saved records and writes the copy (and keeps the newest 7): nothing on the main thread
        if (!(await snapshotOffThread(key))) {
          await idbSet(key, dbRef.current); // no workers here: the old way, one long step
          const snaps = (await idbKeys()).filter((k: any) => String(k).startsWith('snap:')).sort();
          for (const old of snaps.slice(0, -7)) await idbDel(old);
        }
        snappedDay.current = key;
      } catch (e: any) { console.error(e); }
    }, 5000);
    return () => clearTimeout(t);
  }, [db]);

  const saveSyncCfg = useCallback((cfg: any) => {
    setSyncCfgState(cfg);
    if (cfg?.url) rememberCloud(cfg.url);
    cfgRef.current = cfg;
    // the caller is told too (a sign-in must not report it is linked when the link was not saved)
    return idbSet('sync', cfg).catch((e) => { console.error(e); const err = storageError(e); setStorageIssue(err.message); throw err; });
  }, []);
  // renewable sign-ins (src/session.ts): a renewed pass is saved with the device's link
  useEffect(() => { registerSession({ get: () => cfgRef.current, save: saveSyncCfg }); return () => registerSession(null); }, [saveSyncCfg]);

  // Every local change is pushed to the cloud almost at once (0.4 s, so a burst of edits goes up together; never
  // later than 1.5 s after the first one), and other devices are told over the live connection to pull it
  const pushTimer = useRef<any>(null);
  const pushFirst = useRef(0);
  const queuePush = useCallback(() => {
    clearTimeout(pushTimer.current);
    if (!pushFirst.current) pushFirst.current = Date.now();
    const wait = Math.max(0, Math.min(400, 1500 - (Date.now() - pushFirst.current)));
    pushTimer.current = setTimeout(() => { pushFirst.current = 0; syncRef.current?.run(); }, wait);
  }, []);
  const changedAt = useRef(0); // last local change (web: warn before leaving while it isn't in the cloud yet)
  const [pending, setPending] = useState(0); // changes on this device the cloud hasn't accepted yet
  const countPending = useCallback(() => storage().count().then(setPending).catch(() => {}), []);
  useEffect(() => setUnsent(pending), [pending]); // the web version keeps unsent work in memory: updates wait until it is sent
  /**
   * Change the pharmacy. The screen updates at once; the returned promise resolves when the change (and the note to
   * send it to the cloud) is saved on the device, and rejects if it could not be saved. Anything that tells the user
   * "saved" or "complete" (a sale, a delivery) waits for it. If the write fails and nothing changed since, the change
   * is taken back so the screen never shows something the device doesn't hold.
   */
  const userRef = useRef<any>(null); userRef.current = user;
  const update = useCallback((fn: any) => {
    const prev = dbRef.current;
    const d = draft(prev);
    fn(d);
    const priced = takePrices(d);
    if (priced.length && userRef.current) {
      const at = now(), how = howOf(window.location.hash), by = userRef.current.name || '';
      putMany(d, 'priceChanges', priced.map((c) => ({ id: uid(), date: at, ...c, by, how, branchId: cfgRef.current?.branchId || MAIN_BRANCH })));
    }
    const everyBranch = d._everyBranch === true; // pharmacy-wide work: merging medicines, a new unit of issue, rebuilt shifts
    delete d._everyBranch;
    seal(d, prev);
    const c = diff(prev, d, { tables: TABLES, local: true, txn: uid(), skip: skipRecord, noOp: noSync });
    // each branch's records are changed only by someone working there: nothing is saved otherwise, and it says what to do
    const there = userRef.current && !everyBranch && (d.branches || []).length > 1 ? otherBranchOf(c, prev, cfgRef.current?.branchId || MAIN_BRANCH) : '';
    if (there) {
      const name = d.branches.find((b: any) => b.id === there)?.name || 'another branch';
      const message = `This belongs to ${name}. To change it, switch to ${name} first (the branch at the top of the screen).`;
      toast(message, 'error');
      throw Object.assign(new Error(message), { otherBranch: true });
    }
    for (const o of c.ops) o.by = everyBranch ? '' : String(userRef.current?.id || ''); // whose work it is, whoever is signed in when it is sent
    setState(d);
    changedAt.current = Date.now();
    const p = persist(c).then(() => { setPending((n) => n + c.ops.length); queuePush(); }, (e) => {
      // nothing changed since: back to before; another change came after it: only this one is taken back
      if (dbRef.current === d) setState(prev);
      else setState(undoChange(dbRef.current, prev, d, c));
      throw e;
    });
    p.catch(() => {}); // callers that don't wait still see the problem as "Needs attention"
    return p;
  }, [persist, queuePush, setState]);
  const upsert = useCallback((table: any, rec: any) => update((d: any) => { put(d, table, rec); }), [update]);
  const remove = useCallback((table: any, id: any) => update((d: any) => { del(d, table, id); }), [update]);
  const saveSettings = useCallback(async (settings: any) => {
    const shared = dbRef.current.settings;
    const previous = readOverrides(localSettingsKey);
    const next = editOverrides(shared, { ...shared, ...previous }, settings, previous);
    try {
      writeOverrides(localSettingsKey, next);
      setOverrideRevision((n) => n + 1);
      const canonical = { ...settings, ...pharmacyDefaults(shared) };
      // A Pharmacy-tab edit changes no shared record and queues no sync operation.
      if (!settingsEqual(canonical, { ...shared, ...pharmacyDefaults(shared) })) {
        await update((d: any) => { d.settings = { ...canonical, updatedAt: now() }; });
      }
    } catch (e: any) {
      try { writeOverrides(localSettingsKey, previous); } catch { /* retain the original error */ }
      setOverrideRevision((n) => n + 1);
      setStorageIssue(e.message || 'Device settings could not be saved');
      throw e;
    }
  }, [update, localSettingsKey]);
  const resetPharmacyOverrides = useCallback(() => {
    try { writeOverrides(localSettingsKey, {}); setOverrideRevision((n) => n + 1); }
    catch (e: any) { setStorageIssue(e.message); throw e; }
  }, [localSettingsKey]);

  const branchId = syncCfg?.branchId || MAIN_BRANCH;
  const setBranchId = useCallback((id: any) => saveSyncCfg({ ...cfgRef.current, branchId: id }), [saveSyncCfg]);

  /**
   * Sign in / out. Signing out never deletes changes that haven't reached the cloud: the Windows and Android apps
   * keep them and send them later; the web version (which keeps nothing) tries to send them first and, if it
   * can't, asks before letting them go (resolves false when the person chose to stay signed in).
   */
  const setUser = useCallback(async (u: any, { remember, confirmLoss }: Record<string, any> = {}) => {
    if (!u && !keepsData()) {
      await Promise.race([syncRef.current?.run(), new Promise((r) => setTimeout(r, 4000))]);
      const left = await storage().count().catch(() => 0);
      if (left && !(await (confirmLoss || (() => Promise.resolve(window.confirm(`${left} change(s) have not reached the cloud yet. This browser keeps nothing, so signing out now loses them. Sign out anyway?`))))(left))) return false;
    }
    try {
      localStorage.removeItem('rxpos-locked'); // the old lock screen's flag (gone in 1.31), cleared
      if (u) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(u));
        if (remember) localStorage.setItem(REMEMBER_KEY, JSON.stringify({ user: u, until: Date.now() + REMEMBER_DAYS * 864e5 }));
        else if (remember === false) localStorage.removeItem(REMEMBER_KEY);
      } else { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(REMEMBER_KEY); } // signing out always forgets
    } catch { /* storage blocked */ }
    // the web version keeps nothing, so its sign-in pass is ended in the cloud too (2026-11 audit); the apps keep their
    // link so the till keeps syncing for whoever signs in next, offline included
    if (!u && !keepsData()) { if (cfgRef.current?.key?.startsWith('u.')) await cloudLogout(cfgRef.current).catch(() => {}); endWebSession(); return true; } // clear this tab and start clean (nothing stays on the computer)
    if (u && !user) update((d: any) => audit(d, u, 'Signed in', platformName, branchId));
    setUserState(u);
    return true;
  }, [user, update, branchId]);

  // background sync with the cloud (when configured)
  const syncRef = useRef<any>(null);
  const cfgRef = useRef<any>(null);
  cfgRef.current = syncCfg;
  const hasCfg = !!syncCfg;
  useEffect(() => {
    if (!hasCfg || readFailed.current) return; // nothing is synced from (or onto) a pharmacy that could not be read
    syncRef.current = createSync({
      getDb: () => dbRef.current,
      getCfg: () => cfgRef.current,
      saveCfg: saveSyncCfg,
      store: storage(),
      // records from the cloud are saved on the device before the sync position moves past them
      applyRemote: (changes: any) => {
        const prev = dbRef.current;
        const next = withCatalog(mergeRemote(prev, changes));
        const c = diff(prev, next, { tables: TABLES, local: false, skip: skipRecord });
        setStateInBackground(next);
        // not saved: the screen goes back to what the device holds (the sync position does not move, so they come again)
        return persist(c).catch((e) => { setStateInBackground(dbRef.current === next ? prev : undoChange(dbRef.current, prev, next, c)); throw e; });
      },
      putBack: async (keys: string[], rows: any[], text: string) => {
        const waiting = new Set<string>((await storage().outbox().catch(() => [])).map((e: any) => e.t + '|' + e.id));
        const prev = dbRef.current, next = withCatalog(takeBack(prev, keys, rows, waiting));
        const c = diff(prev, next, { tables: TABLES, local: false, skip: skipRecord });
        setStateInBackground(next);
        toast(text, 'error');
        return persist(c).catch((e) => { setStateInBackground(dbRef.current === next ? prev : undoChange(dbRef.current, prev, next, c)); throw e; });
      },
      // stage 4: a shorter window (or the window moving on at a new month) drops the older records from THIS device
      // only: no outbox entries and no tombstones, so nothing is deleted in the cloud and a longer window brings them back
      // A record with a change still waiting to be sent stays until it has gone (src/historywindow.ts pruneOf).
      pruneWindow: async (W: any) => {
        const waiting = new Set<any>((await storage().outbox().catch(() => [])).map((e: any) => e.t + '|' + e.id));
        const prev = dbRef.current;
        const { tables, dels } = pruneOf(prev, W, waiting);
        const next = { ...prev, ...tables };
        if (!dels.length) return Promise.resolve();
        const c = { puts: [], dels, ops: [] };
        setStateInBackground(next);
        return persist(c).catch((e) => { setStateInBackground(dbRef.current === next ? prev : undoChange(dbRef.current, prev, next, c)); throw e; });
      },
      onStatus: (st: any) => {
        setSyncStatus(st);
        // the save marks on toasts (UI batch 3, D4) follow the cloud from here
        try { window.dispatchEvent(new CustomEvent('rxpos-sync', { detail: { state: st.state, pending: st.pending } })); } catch { /* no window (tests) */ }
        if (typeof st.pending === 'number') setPending(st.pending);
        if (st.state === 'ok' && !st.pending) sentAt.current = Date.now();
      },
    });
    countPending();
    return syncRef.current.stop;
  }, [hasCfg, syncCfg?.url, syncCfg?.key, saveSyncCfg]); // eslint-disable-line react-hooks/exhaustive-deps
  const syncNow = useCallback(() => syncRef.current?.run(), []);
  const pullAll = useCallback(() => syncRef.current?.pullAll(), []);
  // the web version keeps nothing: leaving or reloading while a change hasn't reached the cloud would lose it,
  // so the browser asks first
  const sentAt = useRef(0);
  useEffect(() => {
    if (keepsData()) return;
    const guard = (e: any) => { if (!isLeaving() && changedAt.current > sentAt.current && cfgRef.current?.key) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);
  useEffect(() => {
    if (!syncCfg?.key?.startsWith('u.') || !user) { disconnectLive(); return; }
    connectLive(syncCfg);
    let t: any;
    const off = onLive((m: any) => { if (m.type === 'changed' || m.type === 'open') { clearTimeout(t); t = setTimeout(() => syncRef.current?.run(), 30); } });
    return () => { off(); clearTimeout(t); };
  }, [syncCfg?.url, syncCfg?.key, syncCfg?.deviceId, !!user]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Link this device to a pharmacy after a cloud sign-in. If the device held another pharmacy's data (or old
   * device-only data), that is kept aside as a backup on the device and the store starts clean, then downloads.
   * Changes another pharmacy's sign-in hasn't sent yet are never carried over to this one: they are sent first (with
   * that pharmacy's own sign-in), and if they can't be, switching is refused with the reason.
   */
  const linkPharmacy = useCallback(async ({ url, token, refresh, sid, account, tenant, slug, pharmacy, keyUser }: any) => {
    const cur = cfgRef.current || {};
    const other = cur.tenant ? cur.tenant !== tenant : (dbRef.current?.users.length || 0) > 0;
    if (other && cur.tenant) {
      // twice at most: a first run() may just be the end of a sync that was already running (and failed, e.g. it
      // started while the connection was down); the second is a fresh attempt now that the person is signing in
      for (let i = 0; i < 2 && (await storage().count()); i++) await syncRef.current?.run();
      const left = await storage().count();
      if (left) throw new Error(`This device still has ${left} change(s) for ${cur.pharmacy || 'another pharmacy'} that haven't reached the cloud. Connect to the internet and let them send (or sign in to that pharmacy again) before signing in to a different pharmacy.`);
    }
    if (other) {
      cfgRef.current = { ...cur, tenant: '', key: '' }; // a sync still running lets go of this pharmacy (src/sync.ts still)
      // the safety copy must exist before anything is cleared: if it cannot be written, nothing is switched
      try { await idbSet('backup:' + (cur.tenant || 'device') + ':' + now().slice(0, 19), dbRef.current); }
      catch (e: any) { cfgRef.current = cur; console.error(e); throw new Error(`This device's data could not be kept aside as a backup (${storageError(e).message}), so it was not cleared. Free some space or close other RxPOS windows, then sign in again.`, { cause: e }); }
      for (const k of await idbKeys().catch(() => [])) if (String(k).startsWith('snap:')) await idbDel(k).catch(() => {});
      const blank = withCatalog(blankDb());
      await persist({ ...diff(null, blank, { tables: TABLES, local: false, skip: skipRecord }), reset: true, clearOutbox: true, version: STORAGE_VERSION });
      setState(blank);
      setPending(0);
    }
    // a new link (another pharmacy, another cloud, or device-only data joining one) sends everything it holds once
    // keyUser: whose sign-in token this is (audit P2-7: someone else unlocking with a PIN confirms before a personal call)
    // the sign-in this device held before ends in the cloud (its renewal key would otherwise stay valid for 14 days)
    if (cur.refresh && cur.sid !== sid) endRenewal(cur);
    const next = { ...cur, url, key: token, refresh: refresh || '', sid: sid || '', swapTried: false, keyUser: keyUser || '', account, tenant, slug, pharmacy, ...(other || cur.url !== url ? { cursor: 0, pushedAt: '', lastSync: '', outboxV2: false, till: undefined,
      // 1.63.1: everything is downloaded, also what this device sent before (the cloud leaves that out of an ordinary sync:
      // a PC that had changed pharmacy and back missed its own sales and staff), and no figure of the other pharmacy stays
      fullPull: 0, fullInProgress: false, phase: null, epoch: undefined, balances: null, view: undefined, resendAfterRestore: false } : {}) };
    await saveSyncCfg(next);
    return other || !cur.lastSync;
  }, [saveSyncCfg, persist, setState]);

  // ---------- derived stock: per branch, per batch ----------
  // step 13 (src/stockindex.ts): running balances; after a change only the new movements are added
  const stockIndexer = useRef<any>(null);
  stockIndexer.current ??= createStockIndexer({ onMismatch: () => console.warn('Stock balances re-counted: the running totals differed from the full count') });
  const stockIndex = useMemo(() => stockIndexer.current(db?.movements, win), [db?.movements, win]); // stage 4: a window starts from brought-forward stock

  // this device is not told what medicines cost (worker/costs.ts): the built-in list's suggested costs would be taken for
  // the pharmacy's own, so none is shown or put on a sale; the cloud adds the real one
  const costless = typeof syncCfg?.view === 'string' && syncCfg.view !== 'all' && syncCfg.view.includes('k');
  const batchMeta = useMemo(() => {
    const m = new Map<any, any>();
    for (const b of db?.batches || []) { if (!m.has(b.productId)) m.set(b.productId, []); m.get(b.productId).push(b); }
    return m;
  }, [db?.batches]);

  const productById = useMemo(() => new Map<any, any>((db?.products || []).map((p: any) => [p.id, p])), [db?.products]);

  /** Batches of a product at a branch with their quantities, earliest expiry first (FEFO order). */
  const batchesOf = useCallback((pid: any, br = branchId) => {
    const p = productById.get(pid);
    const list = (batchMeta.get(pid) || []).map((b: any) => ({ ...b, ...(costless ? { cost: undefined } : {}), qty: stockIndex.batch.get(br + '|' + b.id) || 0 }));
    const legacy = stockIndex.batch.get(br + '|lb-' + pid);
    if (legacy) list.push({ id: 'lb-' + pid, productId: pid, batch: p?.batch || '—', expiry: p?.expiry || '', cost: costless ? undefined : p?.cost || 0, qty: legacy, legacy: true });
    return list.sort((a: any, b: any) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  }, [batchMeta, stockIndex, productById, branchId, costless]);

  // Products as seen from this device's branch: stock here, and the next batch to sell (earliest expiry with stock)
  // Kits (1.10.0, src/kits.ts) are products records with a `kit` recipe and no stock of their own: they are kept out of
  // `products` (so Inventory, Add Stock, stock counts, reorder, stock value and expiry lists never see them) and shown
  // as `kits`, each with how many can be made from its components' sellable stock, its live cost and price.
  const products = useMemo(() => (db?.products || []).filter((p: any) => !isKit(p)).map((p: any) => {
    const stock = stockIndex.product.get(branchId + '|' + p.id) || 0;
    let next = null;
    for (const b of batchMeta.get(p.id) || []) {
      if ((stockIndex.batch.get(branchId + '|' + b.id) || 0) > 0 && (!next || (b.expiry || '9999') < (next.expiry || '9999'))) next = b;
    }
    if (!next && (stockIndex.batch.get(branchId + '|lb-' + p.id) || 0) > 0) next = { batch: p.batch, expiry: p.expiry };
    // stock alert level at this branch (1.46, src/branchrules.ts): the branch's own level when it has one
    return { ...p, ...(costless ? { cost: undefined } : {}), stock, totalStock: stockIndex.total.get(p.id) || 0, batch: next?.batch ?? p.batch, expiry: next?.expiry ?? p.expiry, reorder: reorderAt(p, branchId) };
  }), [db?.products, stockIndex, batchMeta, branchId, costless]);
  const kits = useMemo(() => {
    const recs = (db?.products || []).filter(isKit);
    if (!recs.length) return [];
    const byId = new Map<any, any>(products.map((p: any) => [p.id, p]));
    const sellable = (pid: any) => batchesOf(pid).reduce((a: any, b: any) => a + (b.qty > 0 && (!b.expiry || daysUntil(b.expiry) >= 0) ? b.qty : 0), 0);
    return recs.map((k: any) => kitView(k, byId, { stockOf: sellable })).sort((a: any, b: any) => a.name.localeCompare(b.name));
  }, [db?.products, products, batchesOf]);

  const fmt = useCallback((n: any) => {
    const s = effectiveSettings || {};
    // The pharmacy's own locale (default en-UG), not the device's, so grouping/decimals are the same on every device (1.5)
    return formatMoney(n, { currency: s.currency || '', decimals: Number(s.decimals ?? 0), locale: s.locale || 'en-UG' });
  }, [effectiveSettings]);
  // The figure cards' amounts: the whole amount by default (UGX 152,000; the owner's choice, 1.14.1), or short (UGX 152K,
  // UGX 1.2M: UI batch 3, B6) when Appearance → Amounts on the dashboard says so; the whole amount is always in the tooltip
  const [amountStyle, setAmountStyle] = useState(() => deviceSettings().amountStyle || 'full');
  useEffect(() => onDevice((d: any) => setAmountStyle(d.amountStyle || 'full')), []);
  const fmtShort = useCallback((n: any) => {
    const s = effectiveSettings || {};
    if (amountStyle !== 'short') return fmt(n);
    return shortMoney(n, { currency: s.currency || '', decimals: Number(s.decimals ?? 0), locale: s.locale || 'en-UG' });
  }, [effectiveSettings, amountStyle, fmt]);

  const branch = db?.branches.find((b: any) => b.id === branchId) || db?.branches[0];
  // step 7: document numbers (src/docnumbers.ts). Called inside update(): the count is saved with the document.
  const numberFor = useCallback((d: any, kind: any) => nextNumber(d, put, kind, { till: cfgRef.current?.till, branch: d.branches?.find((b: any) => b.id === branchId) || branch }), [branchId, branch]);
  // a till number from the cloud once this device is signed in to one (the same device always gets the same number)
  useEffect(() => {
    if (!user || !syncCfg?.url || !syncCfg?.key || syncCfg?.till) return;
    let gone = false;
    const ask = () => tillNumber(syncCfg).then((r) => { if (!gone && r?.till > 0 && (cfgRef.current?.sid || cfgRef.current?.key) === (syncCfg.sid || syncCfg.key)) saveSyncCfg({ ...cfgRef.current, till: r.till }); }).catch(() => {});
    ask();
    const again = setInterval(ask, 60000); // offline or an older cloud: keep the old-style numbers and ask again later
    return () => { gone = true; clearInterval(again); };
  }, [user, syncCfg?.url, syncCfg?.key, syncCfg?.till, syncCfg?.deviceId]); // eslint-disable-line react-hooks/exhaustive-deps
  // a role or name changed on another device counts here at once, without signing in again. Right after a sign-in the
  // cloud's answer is newer than the staff list still on this device, so a change seen in the list is what counts.
  const meWas = useRef<any>(null);
  useEffect(() => {
    const me = user && (db?.users || []).find((u: any) => u.id === user.id);
    if (!me) { meWas.current = null; return; }
    const was = meWas.current;
    meWas.current = me;
    // (the web keeps nothing here, so its list always comes from the cloud after the sign-in)
    const news = was && was.id === me.id ? roleKey(was) !== roleKey(me) || was.name !== me.name : !keepsData();
    if (!news || !me.role || (roleKey(me) === user.role && me.name === user.name)) return;
    const next = { ...user, role: roleKey(me), name: me.name || user.name };
    try {
      if (sessionStorage.getItem(SESSION_KEY)) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
      const r = JSON.parse(localStorage.getItem(REMEMBER_KEY) || 'null');
      if (r?.user?.id === next.id) localStorage.setItem(REMEMBER_KEY, JSON.stringify({ ...r, user: next }));
    } catch { /* storage blocked */ }
    setUserState(next);
  }, [db?.users, user]);
  const features = useMemo(() => (db ? featureSet(db) : {}), [db?.license, db?.settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const perms = useMemo(() => (db && user ? permissionsOf(db, user.role) : new Set<any>()), [db?.roles, user]); // eslint-disable-line react-hooks/exhaustive-deps
  const can = useCallback((p: any) => perms.has(p), [perms]);

  // Today's figures start again at local midnight, even on a screen that stays open overnight
  const [day, setDay] = useState(today);
  useEffect(() => {
    const n: any = new Date(); const next: any = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 2);
    const t = setTimeout(() => setDay(today()), next - n);
    return () => clearTimeout(t);
  }, [day]);

  // One value for the pages, made again only when something in it changes (a new object every render would
  // re-render every page whenever anything in the store moved)
  const value = useMemo(() => (db && syncCfg ? {
    db: viewDb, sharedSettings: db.settings, pharmacyOverrides, resetPharmacyOverrides, update, upsert, remove, saveSettings, user, setUser, fmt, fmtShort, products, kits, stockIndex, batchesOf,
    branchId, branch, setBranchId, numberFor, syncCfg, saveSyncCfg, syncNow, pullAll, linkPharmacy, features, can, day, costless, costs: !costless && seesCosts(can),
  } : null), [db, viewDb, pharmacyOverrides, resetPharmacyOverrides, update, upsert, remove, saveSettings, user, setUser, fmt, fmtShort, products, kits, stockIndex, batchesOf,
    branchId, branch, setBranchId, numberFor, syncCfg, saveSyncCfg, syncNow, pullAll, linkPharmacy, features, can, day, costless]);
  const syncValue = useMemo(() => ({ syncStatus, pending, storageIssue }), [syncStatus, pending, storageIssue]);

  // the page's shape while the data opens (2026-11-18): no spinner
  if (!value) return <div className="loading loading-skeleton" role="status" aria-label="Loading RxPOS"><div className="sk sk-title" /><div className="sk-row">{[0, 1, 2, 3].map((i) => <div key={i} className="sk sk-card" />)}</div><div className="sk sk-table" /></div>;

  return (
    <Ctx.Provider value={value}>
      <SyncCtx.Provider value={syncValue}>{children}</SyncCtx.Provider>
    </Ctx.Provider>
  );
}

export const useStore = () => useContext(Ctx);
/** Sync status, changes waiting to be sent and storage problems (re-renders only the components that ask for them) */
export const useSyncState = () => useContext(SyncCtx);

export function downloadFile(name: any, content: any, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
