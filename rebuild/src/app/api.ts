// What the screens can ask of the device database (brief §4: the screen never touches storage directly). It runs in
// the data worker (worker.ts) next to the database, and in Node for tests. Queries read; commands go through the
// business operations (sale.ts, ops.ts), which check permissions and write atomically.
//
// Money crosses this boundary in the pharmacy's major units for display (as the cloud stores it) and goes back in as
// integer minor units (toMinor in the screen, with the pharmacy's decimals).

import { rolesOf, permissionsOf, maxDiscountOf } from '../rules/access.js';
import { missedNote } from '../rules/missed.js';
import { pointsEntries, voucherState } from '../rules/loyalty.js';
import { schemeChoices } from '../rules/insurance.js';
import { packsOf } from '../rules/packs.js';
import { isKit, kitView, shortText } from '../rules/kits.js';
import { methodsOf } from '../data/pricing.ts';
import { isSplit, payLabel, paidWith } from '../rules/tenders.js';
import type { Sql } from '../data/sql.ts';

/** A kit at the till (src/kits.js kitView): its recipe as it can be sold now */
export interface KitInfo {
  kit: { icon?: string; color?: string; warning?: string; ack?: boolean };
  components: { productId: string; name: string; qty: number; cost: number; have: number; makes: number; missing: boolean; rx: boolean; controlled: boolean; swappedFrom: string }[];
  services: { name: string; price: number; cost: number }[];
  canMake: number | null; short: { productId: string; name: string; qty: number; have: number; missing: boolean; swappedFrom: string }[]; shortText: string;
}
import { deleteRecord, getRecord, listRecords, pendingOps, putRecord, type Rec } from '../data/records.ts';
import { transaction } from '../data/sql.ts';
import { draftsFor, saleDraft, draftBySlip, asSlipCode } from '../rules/drafts.js';
import { hasPin, unlockWithPassword, unlockWithPin } from '../data/unlock.ts';
import { closedSet, inClosedDay } from '../rules/dayclose.js';
import { recordSale, recordProforma, type ProformaInput, type SaleCtx, type SaleInput } from '../data/sale.ts';
import * as ops from '../data/ops.ts';
import { BUILT_IN_ROLES, type Role } from '../domain/permissions.ts';
import { daysBetween, expiryLevel } from '../domain/stock.ts';
import { rateBp, type Micro, type Minor } from '../domain/money.ts';
import { makeBackup, openBackup, restoreBackup, sealBackup } from '../data/backup.ts';
import { can } from '../domain/permissions.ts';

export interface Session { userId: string; branchId: string; till: number; demo: boolean; training?: boolean }

export interface Env {
  db: Sql;
  /** the clock: the demo pharmacy runs on its own fixed date so its screenshots never change */
  now: () => string;
  /** YYYY-MM-DD in the pharmacy's time zone */
  today: () => string;
  uid: () => string;
  session?: Session;
}

export class NotSignedIn extends Error { override name = 'NotSignedIn'; }

const num = (v: unknown) => Number(v) || 0;
export const settingsOf = (db: Sql): Rec => getRecord(db, 'settings', 'main') ?? { id: 'main', name: 'My Pharmacy', currency: 'UGX', decimals: 0, taxRate: 0 };

/** A role as the live app sees it (src/access.js rolesOf/permissionsOf): built-in roles with the pharmacy's own changes */
export function roleOf(db: Sql, roleId: string): Role {
  const live = { roles: listRecords(db, 'roles') };
  const r = (rolesOf(live) as { id: string; name?: string; builtIn?: boolean }[]).find((x) => x.id === roleId);
  return {
    id: roleId, name: String(r?.name ?? roleId), builtIn: !!r?.builtIn || BUILT_IN_ROLES.some((b) => b.id === roleId),
    permissions: [...(permissionsOf(live, roleId) as Set<string>)] as Role['permissions'],
  };
}

function ctxOf(env: Env): SaleCtx {
  const s = env.session;
  if (!s) throw new NotSignedIn('Sign in first.');
  const user = getRecord(env.db, 'users', s.userId);
  if (!user || user['disabled'] || user['active'] === false) throw new NotSignedIn('This staff account is no longer active.');
  const set = settingsOf(env.db);
  return {
    user: { id: user.id, name: String(user['name']), role: roleOf(env.db, String(user['role'])) },
    maxDiscountPct: maxDiscountOf({ roles: listRecords(env.db, 'roles') }, String(user['role'])) as number | null,
    branchId: s.branchId, till: s.till, decimals: num(set['decimals']),
    settings: set,
    today: env.today(), now: env.now(), uid: env.uid,
  };
}

/** Stock on hand per product (and per batch) at a branch, in one pass over the ledger */
function stockMap(db: Sql, branchId: string) {
  const rows = db.all<{ product_id: string; batch_id: string | null; q: number }>(
    'SELECT product_id, batch_id, SUM(qty_micro) AS q FROM stock_ledger WHERE branch_id = ? GROUP BY product_id, batch_id', branchId);
  const byProduct = new Map<string, number>();
  const byBatch = new Map<string, number>();
  for (const r of rows) {
    byProduct.set(r.product_id, (byProduct.get(r.product_id) ?? 0) + Number(r.q));
    byBatch.set(r.batch_id ?? `${r.product_id}|`, Number(r.q));
  }
  return { byProduct, byBatch };
}

const day = (iso: unknown) => String(iso ?? '').slice(0, 10);
/** Whose device data this is: the demo's own, until the cloud connection names the pharmacy */
const tenantOf = (env: Env) => (env.session?.demo ? 'demo' : 'pharmacy');
const isSale = (s: Rec) => !s['returnOf'] && s['status'] !== 'refunded' && !s['deleted'];
const isMoney = (s: Rec) => s['status'] !== 'refunded' && !s['deleted']; // sales and credit notes, net
/** gross profit of a sale or credit note: lines at price less cost, less the sale's discount */
function profitOf(s: Rec): number {
  const items = (s['items'] as { price: number; qty: number; cost?: number; discount?: number }[]) ?? [];
  const lines = items.reduce((a, i) => a + num(i.price) * num(i.qty) - num(i.discount) * Math.sign(num(i.qty) || 1) - num(i.cost) * num(i.qty), 0);
  return lines - num(s['discount']);
}

export const api = {
  // ------------------------------------------------------------ who and where
  staff(env: Env) {
    return listRecords(env.db, 'users').filter((u) => !u['disabled'] && u['active'] !== false)
      .map((u) => ({ id: u.id, name: String(u['name']), role: String(u['role']), roleName: roleOf(env.db, String(u['role'])).name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  session(env: Env) {
    const set = settingsOf(env.db);
    const branches = listRecords(env.db, 'branches').map((b) => ({ id: b.id, name: String(b['name']) }));
    if (!env.session) return { signedIn: false as const, pharmacy: String(set['name']), branches };
    const c = ctxOf(env);
    return {
      signedIn: true as const, pharmacy: String(set['name']), branches, branchId: c.branchId, till: c.till, demo: env.session.demo, training: !!env.session.training,
      user: { id: c.user.id, name: c.user.name, roleId: c.user.role.id, roleName: roleOf(env.db, c.user.role.id).name, permissions: [...c.user.role.permissions] },
      currency: String(set['currency'] ?? 'UGX'), decimals: c.decimals, today: c.today,
    };
  },
  status(env: Env) {
    return {
      waiting: pendingOps(env.db),
      refused: env.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sync_rejected')?.n ?? 0,
      lastSync: env.db.get<{ value: string }>("SELECT value FROM kv WHERE key = 'sync:last'")?.value ?? null,
      lastBackup: env.db.get<{ value: string }>("SELECT value FROM kv WHERE key = 'backup:last'")?.value ?? null,
    };
  },

  // ------------------------------------------------------------ dashboard
  dashboard(env: Env) {
    const c = ctxOf(env);
    const today = c.today;
    const month = today.slice(0, 7);
    const sales = listRecords(env.db, 'sales').filter((s) => s['branchId'] === c.branchId && isMoney(s));
    const todays = sales.filter((s) => day(s['date']) === today);
    const days: { day: string; total: number; count: number }[] = [];
    for (let k = 13; k >= 0; k--) {
      const d = new Date(Date.parse(today + 'T12:00:00Z') - k * 864e5).toISOString().slice(0, 10);
      const of = sales.filter((s) => day(s['date']) === d);
      days.push({ day: d, total: of.reduce((a, s) => a + num(s['total']), 0), count: of.filter(isSale).length });
    }
    const top = new Map<string, { name: string; qty: number; total: number }>();
    for (const s of sales) if (day(s['date']).startsWith(month)) for (const i of (s['items'] as { id: string; name: string; qty: number; price: number }[])) {
      const t = top.get(i.id) ?? { name: i.name, qty: 0, total: 0 };
      t.qty += num(i.qty); t.total += num(i.qty) * num(i.price);
      top.set(i.id, t);
    }
    const inv = api.inventory(env);
    const owed = sales.filter((s) => s['payment'] === 'Credit').reduce((a, s) => a + num(s['total']) - num(s['paid']), 0);
    const expenses = listRecords(env.db, 'expenses').filter((e) => e['branchId'] === c.branchId && day(e['date']).startsWith(month));
    return {
      today: { total: todays.reduce((a, s) => a + num(s['total']), 0), count: todays.filter(isSale).length, profit: todays.reduce((a, s) => a + profitOf(s), 0) },
      month: { total: sales.filter((s) => day(s['date']).startsWith(month)).reduce((a, s) => a + num(s['total']), 0), expenses: expenses.reduce((a, e) => a + num(e['amount']), 0) },
      days,
      top: [...top.values()].sort((a, b) => b.total - a.total).slice(0, 5),
      low: inv.filter((p) => p.low).length,
      outOf: inv.filter((p) => p.stock <= 0).length,
      expiring: api.expiry(env, 90).filter((b) => b.level !== 'expired').length,
      expired: api.expiry(env, 0).filter((b) => b.level === 'expired').length,
      owed,
      recent: [...todays].sort((a, b) => String(b['date']).localeCompare(String(a['date']))).slice(0, 6)
        .map((s) => ({ id: s.id, number: String(s['number']), date: String(s['date']), total: num(s['total']), payment: String(s['payment']), cashier: String(s['cashier']), isReturn: !!s['returnOf'] })),
    };
  },

  // ------------------------------------------------------------ medicines and stock
  inventory(env: Env, q = '') {
    const c = ctxOf(env);
    const { byProduct, byBatch } = stockMap(env.db, c.branchId);
    const batches = listRecords(env.db, 'batches');
    const needle = q.trim().toLowerCase();
    // a kit is a recipe, not stock: Inventory never lists it (src/store.jsx products)
    return listRecords(env.db, 'products').filter((p) => !p['deleted'] && !isKit(p))
      .filter((p) => !needle || [p['name'], p['generic'], p['barcode'], p['category']].some((v) => String(v ?? '').toLowerCase().includes(needle)))
      .map((p) => {
        const stock = (byProduct.get(p.id) ?? 0) / 1e6;
        const live = batches.filter((b) => b['productId'] === p.id && (byBatch.get(b.id) ?? 0) > 0)
          .sort((a, b) => String(a['expiry'] || '9999').localeCompare(String(b['expiry'] || '9999')));
        const next = live[0] ? String(live[0]['expiry'] ?? '') : '';
        const reorder = num(p['reorderLevel']);
        return {
          id: p.id, name: String(p['name']), generic: String(p['generic'] ?? ''), category: String(p['category'] ?? ''), unit: String(p['unit'] ?? ''),
          price: num(p['price']), wholesale: num(p['wholesale']) || num(p['price']), cost: num(p['cost']), stock, reorder, low: stock > 0 && reorder > 0 && stock <= reorder,
          nextExpiry: next, level: next ? expiryLevel(next, c.today) : '', batches: live.length, barcode: String(p['barcode'] ?? ''),
          taxCategory: String(p['taxCategory'] ?? ''), rx: !!p['rx'], controlled: !!p['controlled'],
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  /**
   * What the till needs at once (POS.jsx): every medicine with its stock, its sellable (unexpired) stock and batches
   * for first-expiry-first-out and GS1 scans; the clients with what the badges and checks read; the role's limits.
   */
  till(env: Env) {
    const c = ctxOf(env);
    const { byProduct, byBatch } = stockMap(env.db, c.branchId);
    const set = settingsOf(env.db);
    const batchRecs = listRecords(env.db, 'batches');
    const records = listRecords(env.db, 'products').filter((p) => !p['deleted']);
    const products = records.filter((p) => !isKit(p)).map((p) => {
      const batches = batchRecs.filter((b) => b['productId'] === p.id)
        .map((b) => ({ id: b.id, batch: String(b['batch'] ?? ''), expiry: String(b['expiry'] ?? ''), qty: (byBatch.get(b.id) ?? 0) / 1e6 }))
        .sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
      const sellable = batches.reduce((a, b) => a + (b.qty > 0 && (!b.expiry || b.expiry >= c.today) ? b.qty : 0), 0);
      const next = batches.find((b) => b.qty > 0)?.expiry ?? '';
      const reorder = num(p['reorderLevel']);
      const stock = (byProduct.get(p.id) ?? 0) / 1e6;
      return {
        ...p, id: p.id, name: String(p['name']), generic: String(p['generic'] ?? ''), category: String(p['category'] ?? ''), unit: String(p['unit'] ?? ''),
        barcode: String(p['barcode'] ?? ''), price: num(p['price']), wholesale: num(p['wholesale']) || num(p['price']), cost: num(p['cost']),
        rx: !!p['rx'], controlled: !!p['controlled'],
        // its selling units (src/packs.js): which packs, the one a line starts on, and whether single units are sold
        packs: (packsOf(p) as { name: string; size: number; price?: number | null; wholesale?: number }[]).map((k) => ({ ...k, size: Number(k.size) })),
        sellAs: p['sellAs'] as string | null | undefined, loose: p['loose'] as boolean | undefined,
        stock, sellable, batches, low: stock > 0 && reorder > 0 && stock <= reorder,
        nextExpiry: next, level: next ? expiryLevel(next, c.today) : '',
        isKit: false as boolean, kitInfo: null as KitInfo | null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    // kits (src/kits.js, store.jsx kits): sold next to the medicines, as many as their components' sellable stock makes
    const byId = new Map(products.map((p) => [p.id, p]));
    const kits = records.filter((k) => isKit(k) && k['active'] !== false).map((k) => {
      const v = kitView(k, byId, { stockOf: (id: string) => byId.get(id)?.sellable ?? 0 }) as Rec & KitInfo & { stock: number; price: number; wholesale: number; cost: number; rx: boolean; controlled: boolean; generic: string; expiry: string };
      return {
        ...k, id: k.id, name: String(k['name']), generic: v.generic, category: String(k['category'] ?? ''), unit: 'Kit', barcode: String(k['barcode'] ?? ''),
        price: v.price, wholesale: v.wholesale, cost: v.cost, rx: v.rx, controlled: v.controlled,
        packs: [] as { name: string; size: number; price?: number | null; wholesale?: number }[], sellAs: undefined as string | null | undefined, loose: undefined as boolean | undefined,
        stock: v.stock, sellable: v.stock, batches: [] as { id: string; batch: string; expiry: string; qty: number }[], low: false, nextExpiry: v.expiry, level: v.expiry ? expiryLevel(v.expiry, c.today) : '',
        isKit: true as boolean, kitInfo: { kit: v.kit, components: v.components, services: v.services, canMake: v.canMake, short: v.short, shortText: String(shortText(v) || '') } as KitInfo | null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const sales = listRecords(env.db, 'sales');
    const d = num(set['decimals']);
    const customers = listRecords(env.db, 'customers').filter((x) => x.id !== 'walk-in' && !x['deleted']).map((x) => ({
      id: x.id, name: String(x['name'] ?? ''), phone: String(x['phone'] ?? ''), allergies: String(x['allergies'] ?? ''), creditLimit: num(x['creditLimit']),
      owed: ops.balanceOf(env.db, 'customer', x.id, d) / 10 ** d,
      // POS.jsx custBadges: every sale of theirs not refunded
      visits: sales.filter((s) => s['customerId'] === x.id && s['status'] !== 'refunded').length,
      // store.jsx customerPoints
      points: sales.filter((s) => s['customerId'] === x.id).flatMap((s) => pointsEntries(s) as { amount: number }[]).reduce((a, e) => a + e.amount, 0),
    })).sort((a, b) => a.name.localeCompare(b.name));
    const mine = sales.filter((s) => (String(s['branchId'] || 'main')) === (c.branchId || 'main'));
    const last = mine.reduce<Rec | null>((b, x) => (!b || String(x['date']) > String(b['date']) ? x : b), null);
    return {
      products, kits, customers, settings: set, methods: methodsOf(set),
      schemes: (schemeChoices(listRecords(env.db, 'insurers')) as { key: string; insurer: Rec; scheme: Rec }[]).map((x) => ({ key: x.key, insurer: String(x.insurer['name']), scheme: x.scheme })),
      vouchers: listRecords(env.db, 'vouchers').filter((v) => !v['deleted'] && voucherState(v, c.today) === 'active'),
      clientCapture: String(set['clientCapture'] || 'optional'), maxDiscount: c.maxDiscountPct ?? null,
      finance: can(c.user.role, 'finance'), branchName: String(getRecord(env.db, 'branches', c.branchId)?.['name'] ?? ''), lastSaleId: last?.id ?? null,
    };
  },
  /** This person's sales on hold at this branch for one till (src/drafts.js draftsFor), oldest first */
  held(env: Env, mode: 'retail' | 'wholesale') {
    const c = ctxOf(env);
    return draftsFor({ drafts: listRecords(env.db, 'drafts') }, { user: { id: c.user.id, role: c.user.role.id }, branchId: c.branchId, kind: 'sale', mode }) as Rec[];
  },
  /** A slip's held sale at this branch, whoever held it (src/drafts.js draftBySlip) */
  slip(env: Env, code: string) {
    const c = ctxOf(env);
    return (draftBySlip({ drafts: listRecords(env.db, 'drafts') }, asSlipCode(code), c.branchId) as Rec | null) ?? null;
  },
  stockCard(env: Env, productId: string) {
    const c = ctxOf(env);
    const p = getRecord(env.db, 'products', productId);
    if (!p) return null;
    const { byBatch } = stockMap(env.db, c.branchId);
    const batches = listRecords(env.db, 'batches').filter((b) => b['productId'] === productId)
      .map((b) => ({ id: b.id, batch: String(b['batch'] ?? ''), expiry: String(b['expiry'] ?? ''), qty: (byBatch.get(b.id) ?? 0) / 1e6, level: expiryLevel(String(b['expiry'] ?? ''), c.today) }))
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
    const rows = env.db.all<{ id: string; batch_id: string | null; qty_micro: number; type: string; at: string; ref: string }>(
      'SELECT id, batch_id, qty_micro, type, at, ref FROM stock_ledger WHERE product_id = ? AND branch_id = ? ORDER BY at, id', productId, c.branchId);
    let bal = 0;
    const moves = rows.map((r) => { bal += Number(r.qty_micro); return { id: r.id, at: r.at, type: r.type, ref: r.ref, qty: Number(r.qty_micro) / 1e6, balance: bal / 1e6, batch: batches.find((b) => b.id === r.batch_id)?.batch ?? '' }; });
    return { product: { id: p.id, name: String(p['name']), price: num(p['price']), cost: num(p['cost']), unit: String(p['unit'] ?? '') }, batches, moves: moves.reverse() };
  },
  expiry(env: Env, withinDays = 180) {
    const c = ctxOf(env);
    const { byBatch } = stockMap(env.db, c.branchId);
    const products = new Map(listRecords(env.db, 'products').map((p) => [p.id, p]));
    return listRecords(env.db, 'batches')
      .map((b) => ({ b, qty: (byBatch.get(b.id) ?? 0) / 1e6, expiry: String(b['expiry'] ?? '') }))
      .filter((x) => x.qty > 0 && /^\d{4}-\d{2}-\d{2}/.test(x.expiry) && daysBetween(c.today, x.expiry) <= withinDays)
      .map((x) => {
        const p = products.get(String(x.b['productId']));
        return { batchId: x.b.id, productId: String(x.b['productId']), name: String(p?.['name'] ?? '?'), batch: String(x.b['batch'] ?? ''), expiry: x.expiry,
          days: daysBetween(c.today, x.expiry), qty: x.qty, value: x.qty * num(x.b['cost'] ?? p?.['cost']), level: expiryLevel(x.expiry, c.today) };
      })
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
  },

  // ------------------------------------------------------------ sales
  /**
   * Sales History (src/pages/Sales.jsx): without "See all sales" a person sees only their own receipts from today, with no
   * day total; with it, any branch or all of them. Search covers receipt, client, cashier, payment, type, return number,
   * Mobile Money reference and medicine names; filters by cashier, payment, client and status, as today.
   */
  sales(env: Env, f: { from?: string; to?: string; q?: string; branch?: string; cashier?: string; payment?: string; customer?: string; status?: string } = {}) {
    const c = ctxOf(env);
    const allSales = can(c.user.role, 'sales.view');
    const all = listRecords(env.db, 'sales').filter((s) => !s['deleted'] && !s['proforma']);
    const branches = listRecords(env.db, 'branches');
    const branchName = (id: unknown) => String(branches.find((b) => b.id === String(id || 'main'))?.['name'] ?? '—');
    const branch = allSales ? (f.branch || 'all') : c.branchId;
    const mine = (s: Rec) => (s['cashier'] === c.user.name || s['createdBy'] === c.user.name) && day(s['date']) === c.today;
    const inScope = all.filter((s) => (allSales || mine(s)) && (branch === 'all' || String(s['branchId'] || 'main') === branch) && (!f.from || day(s['date']) >= f.from) && (!f.to || day(s['date']) <= f.to));
    const uniq = (xs: unknown[]) => [...new Set(xs.filter(Boolean).map(String))].sort();
    const options = {
      cashier: uniq(inScope.map((s) => s['cashier'])),
      payment: uniq(inScope.flatMap((s) => (isSplit(s) ? (s['payments'] as Rec[]).map((p) => p['method']) : [s['payment']]))),
      customer: uniq(inScope.map((s) => s['customerName'])),
    };
    const ql = (f.q ?? '').trim().toLowerCase();
    const items = (s: Rec) => ((s['items'] as Rec[]) ?? []);
    const rows = inScope.filter((s) =>
      (!ql || [s['number'], s['customerName'], s['cashier'], payLabel(s), s['type'], s['returnOfNumber'], (s['momo'] as Rec | undefined)?.['txid'], ...items(s).map((i) => i['name'])].map((v) => String(v ?? '')).join(' ').toLowerCase().includes(ql)) &&
      (!f.cashier || s['cashier'] === f.cashier) && (!f.payment || paidWith(s, f.payment)) && (!f.customer || s['customerName'] === f.customer) &&
      (!f.status || (f.status === 'edited' ? ((s['edits'] as unknown[]) ?? []).length > 0 : f.status === 'refunded' ? s['status'] === 'refunded' : s['status'] !== 'refunded')))
      .sort((a, b) => String(b['date']).localeCompare(String(a['date'])));
    // returns of part of a sale (negative) are counted in the total: it is net of them; refunded sales are not
    const valid = rows.filter((s) => s['status'] !== 'refunded');
    const customers = new Map(listRecords(env.db, 'customers').map((x) => [x.id, x]));
    const mayRefund = can(c.user.role, 'sales.refund');
    return {
      allSales, multiBranch: branches.length > 1, branches: branches.map((b) => ({ id: b.id, name: String(b['name']) })), options,
      count: valid.filter((s) => !s['returnOf']).length,
      total: allSales ? valid.reduce((a, s) => a + num(s['total']), 0) : null,
      rows: rows.map((s) => ({
        id: s.id, number: String(s['number']), date: String(s['date']), type: String(s['type'] || 'retail'), branch: branchName(s['branchId']),
        customer: String(s['customerName'] ?? ''), phone: String(customers.get(String(s['customerId']))?.['phone'] ?? ''), cashier: String(s['cashier'] ?? ''),
        payment: String(payLabel(s)), momoRef: String((s['momo'] as Rec | undefined)?.['txid'] ?? ''), total: num(s['total']), paid: num(s['paid'] ?? s['total']),
        items: items(s).length, status: String(s['status'] ?? ''), returnOfNumber: s['returnOf'] ? String(s['returnOfNumber'] ?? '') : null,
        edits: ((s['edits'] as unknown[]) ?? []).length, canRefund: mayRefund && ops.refundable(env.db, s),
      })),
    };
  },
  sale(env: Env, id: string) {
    const c = ctxOf(env);
    const s = getRecord(env.db, 'sales', id);
    if (!s) return null;
    const all = listRecords(env.db, 'sales');
    const returns = all.filter((r) => r['returnOf'] === id && !r['deleted']).sort((a, b) => String(a['date']).localeCompare(String(b['date'])));
    const set = settingsOf(env.db);
    const me = c.user;
    // the refund sheet's facts (RefundSheet.jsx): over the limit a manager approves, unless a manager refunds
    const limit = ops.refundLimit(set);
    const approvers = listRecords(env.db, 'users').filter((u) => u['active'] !== false && u.id !== me.id && ops.approverRole(env.db, String(u['role']))).map((u) => ({ id: u.id, name: String(u['name']) }));
    const batchIds = new Set<string>();
    for (const i of (s['items'] as Rec[]) ?? []) for (const a of [...((i['alloc'] as Rec[]) ?? []), ...(((i['kit'] as Rec)?.['components'] as Rec[]) ?? []).flatMap((x) => (x['alloc'] as Rec[]) ?? [])]) if (a['batchId']) batchIds.add(String(a['batchId']));
    const batchNames = Object.fromEntries([...batchIds].map((b) => [b, String(getRecord(env.db, 'batches', b)?.['batch'] ?? 'batch')]));
    return {
      sale: s, returns, settings: set, batchNames,
      canRefund: can(me.role, 'sales.refund') && ops.refundable(env.db, s),
      closedDay: !!inClosedDay(s, closedSet(listRecords(env.db, 'dayCloses')), day),
      approval: limit > 0 && !ops.approverRole(env.db, me.role.id) ? { limit, approvers } : null,
    };
  },

  // ------------------------------------------------------------ people and money
  customers(env: Env) {
    ctxOf(env);
    const sales = listRecords(env.db, 'sales').filter(isMoney);
    return listRecords(env.db, 'customers').filter((x) => x.id !== 'walk-in' && !x['deleted']).map((x) => {
      const mine = sales.filter((s) => s['customerId'] === x.id);
      return { id: x.id, name: String(x['name']), phone: String(x['phone'] ?? ''), allergies: String(x['allergies'] ?? ''),
        spent: mine.reduce((a, s) => a + num(s['total']), 0), owed: ops.balanceOf(env.db, 'customer', x.id, num(settingsOf(env.db)['decimals'])) / 10 ** num(settingsOf(env.db)['decimals']), visits: mine.filter(isSale).length,
        last: mine.map((s) => String(s['date'])).sort().at(-1) ?? '' };
    }).sort((a, b) => a.name.localeCompare(b.name));
  },
  suppliers(env: Env) {
    ctxOf(env);
    const purchases = listRecords(env.db, 'purchases');
    return listRecords(env.db, 'suppliers').filter((x) => !x['deleted']).map((x) => {
      const mine = purchases.filter((p) => p['supplierId'] === x.id);
      return { id: x.id, name: String(x['name']), phone: String(x['phone'] ?? ''), deliveries: mine.length,
        bought: mine.reduce((a, p) => a + num(p['total']), 0), owed: ops.balanceOf(env.db, 'supplier', x.id, num(settingsOf(env.db)['decimals'])) / 10 ** num(settingsOf(env.db)['decimals']) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  },
  purchases(env: Env) {
    const c = ctxOf(env);
    return listRecords(env.db, 'purchases').filter((p) => p['branchId'] === c.branchId)
      .sort((a, b) => String(b['date']).localeCompare(String(a['date'])))
      .map((p) => ({ id: p.id, number: String(p['number']), date: String(p['date']), supplier: String(p['supplierName']), invoice: String(p['invoice'] ?? ''),
        lines: (p['items'] as unknown[]).length, total: num(p['total']), paid: num(p['paid']), by: String(p['receivedBy'] ?? '') }));
  },
  expenses(env: Env, month?: string) {
    const c = ctxOf(env);
    return listRecords(env.db, 'expenses').filter((e) => e['branchId'] === c.branchId && (!month || day(e['date']).startsWith(month)))
      .sort((a, b) => String(b['date']).localeCompare(String(a['date'])))
      .map((e) => ({ id: e.id, date: String(e['date']), category: String(e['category']), description: String(e['description']), amount: num(e['amount']), method: String(e['method'] ?? 'Cash'), by: String(e['recordedBy'] ?? '') }));
  },
  shifts(env: Env) {
    const c = ctxOf(env);
    const all = listRecords(env.db, 'shifts').filter((s) => s['branchId'] === c.branchId).sort((a, b) => String(b['openedAt']).localeCompare(String(a['openedAt'])));
    const mine = all.find((s) => s['userId'] === c.user.id && !s['closedAt']);
    return {
      open: mine ? { id: mine.id, openedAt: String(mine['openedAt']), float: num(mine['float']), expected: ops.expectedCash(env.db, mine, c.decimals, c.now) / 10 ** c.decimals } : null,
      list: all.slice(0, 30).map((s) => ({ id: s.id, user: String(s['user']), openedAt: String(s['openedAt']), closedAt: String(s['closedAt'] ?? ''), float: num(s['float']),
        expected: s['expected'] === undefined ? null : num(s['expected']), counted: s['counted'] === undefined ? null : num(s['counted']), variance: s['variance'] === undefined ? null : num(s['variance']) })),
    };
  },
  report(env: Env, from: string, to: string) {
    const c = ctxOf(env);
    const sales = listRecords(env.db, 'sales').filter((s) => s['branchId'] === c.branchId && isMoney(s) && day(s['date']) >= from && day(s['date']) <= to);
    const expenses = listRecords(env.db, 'expenses').filter((e) => e['branchId'] === c.branchId && day(e['date']) >= from && day(e['date']) <= to);
    const byPay = new Map<string, number>();
    for (const s of sales) byPay.set(String(s['payment']), (byPay.get(String(s['payment'])) ?? 0) + num(s['total']));
    const byExp = new Map<string, number>();
    for (const e of expenses) byExp.set(String(e['category']), (byExp.get(String(e['category'])) ?? 0) + num(e['amount']));
    const total = sales.reduce((a, s) => a + num(s['total']), 0);
    const profit = sales.reduce((a, s) => a + profitOf(s), 0);
    const spent = expenses.reduce((a, e) => a + num(e['amount']), 0);
    return {
      receipts: sales.filter(isSale).length, returns: sales.filter((s) => s['returnOf']).length, total, discount: sales.reduce((a, s) => a + num(s['discount']), 0),
      tax: sales.reduce((a, s) => a + num(s['tax']), 0), profit, expenses: spent, net: profit - spent,
      byPayment: [...byPay].map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
      byExpense: [...byExp].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    };
  },
  audit(env: Env, limit = 200) {
    const c = ctxOf(env);
    return listRecords(env.db, 'audit').filter((a) => !a['branchId'] || a['branchId'] === c.branchId)
      .sort((a, b) => String(b['date']).localeCompare(String(a['date']))).slice(0, limit)
      .map((a) => ({ id: a.id, date: String(a['date']), user: String(a['user']), action: String(a['action']), details: String(a['details'] ?? '') }));
  },
  refused(env: Env) {
    ctxOf(env);
    return env.db.all<{ op: string; t: string; id: string; at: string; refused_at: string; deleted: number }>('SELECT op, t, id, at, refused_at, deleted FROM sync_rejected ORDER BY refused_at DESC');
  },

  // ------------------------------------------------------------ commands
  sell: (env: Env, input: SaleInput) => recordSale(env.db, ctxOf(env), input),
  /**
   * Sales on hold (POS.jsx changeHeld): take some out, put some in (at the end, or `first` at the front), in one step.
   * Each held sale is today's draft record (src/drafts.js saleDraft), so it follows its owner to another device.
   */
  changeHeld(env: Env, mode: 'retail' | 'wholesale', out: string[], add: Rec[], first = false) {
    const c = ctxOf(env);
    if (env.session?.training) throw new Error('Training mode: sales are not held. Turn training off to hold a real sale.');
    const mine = api.held(env, mode);
    const lo = Math.min(Date.now(), ...mine.map((x) => Number(x['order']) || 0));
    return transaction(env.db, () => {
      const w = { txn: c.uid(), at: c.now, uid: c.uid };
      for (const id of out) if (getRecord(env.db, 'drafts', id)) deleteRecord(env.db, w, 'drafts', id);
      add.forEach((snap, i) => {
        const cust = getRecord(env.db, 'customers', String(snap['customerId'] ?? ''));
        putRecord(env.db, w, 'drafts', saleDraft(snap, { user: { id: c.user.id, name: c.user.name }, branchId: c.branchId, mode, customerName: cust?.['name'], order: first ? lo - add.length + i : Date.now() + i }) as Rec);
      });
    });
  },
  /** Quotations (src/pages/Proformas.jsx), newest first */
  proformas(env: Env) {
    return listRecords(env.db, 'proformas').filter((p) => !p['deleted']).sort((a, b) => String(b['date']).localeCompare(String(a['date'])));
  },
  proforma(env: Env, id: string) { return getRecord(env.db, 'proformas', id) ?? null; },
  /** F10 at the till (POS.jsx saveProforma) */
  saveProforma: (env: Env, input: ProformaInput) => recordProforma(env.db, ctxOf(env), input),
  /** Proformas → Delete (store.jsx remove: the record goes, as a tombstone) */
  deleteProforma(env: Env, id: string) {
    const c = ctxOf(env);
    if (!can(c.user.role, 'proformas')) throw new ops.Refused(`${c.user.name} may not delete proformas (needs: proformas).`);
    return transaction(env.db, () => { if (getRecord(env.db, 'proformas', id)) deleteRecord(env.db, { txn: c.uid(), at: c.now, uid: c.uid }, 'proformas', id); });
  },
  /** Discard a held sale (POS.jsx: audited as "Draft discarded") */
  discardHeld(env: Env, id: string, label: string, total: string) {
    const c = ctxOf(env);
    return transaction(env.db, () => {
      const w = { txn: c.uid(), at: c.now, uid: c.uid };
      const d = getRecord(env.db, 'drafts', id);
      if (!d) return;
      deleteRecord(env.db, w, 'drafts', id);
      putRecord(env.db, w, 'audit', { id: c.uid(), date: c.now, user: c.user.name, userId: c.user.id, action: 'Draft discarded', details: `Held sale "${label}" (${((d['data'] as Rec)?.['cart'] as unknown[] ?? []).length} items, ${total})`, branchId: c.branchId });
    });
  },
  /** "Customer asked: note it" (src/missed.js, unchanged): lost demand that Reorder shows */
  noteMissed(env: Env, what: { productId?: string | null; name?: string; qty?: number }) {
    const c = ctxOf(env);
    const rec = (missedNote as (w: object) => Rec)({ ...what, user: c.user.name, branchId: c.branchId });
    putRecord(env.db, { txn: c.uid(), at: c.now, uid: c.uid }, 'missedSales', rec);
    return rec;
  },
  receive: (env: Env, input: ops.ReceiveInput) => ops.receiveStock(env.db, ctxOf(env), input),
  adjust: (env: Env, a: Parameters<typeof ops.adjustStock>[2]) => ops.adjustStock(env.db, ctxOf(env), a),
  count: (env: Env, counts: Parameters<typeof ops.postCount>[2], note?: string) => ops.postCount(env.db, ctxOf(env), counts, note),
  /** picks: [{ line, qty }] in the medicine's stock unit, as today's refund sheet sends them */
  /**
   * A refund or return (Sales.jsx doRefund / doReturn). Over the limit, someone who isn't a manager names a manager and
   * types that manager's PIN or password, checked on this device as at sign-in (ManagerApproval.jsx).
   */
  async returnSale(env: Env, saleId: string, picks: { line: number; qty: number }[] | null, reason: string, approval?: { userId: string; secret: string }) {
    const c = ctxOf(env);
    let by: string | undefined;
    if (approval) {
      const u = getRecord(env.db, 'users', approval.userId);
      const name = String(u?.['name'] ?? 'that manager');
      if (!u || u['active'] === false || u.id === c.user.id || !ops.approverRole(env.db, String(u['role']))) throw new ops.Refused('Choose the manager and enter their PIN or password.');
      const tenant = tenantOf(env), at = Date.parse(env.now());
      const ok = async () => {
        if (/^\d{4,8}$/.test(approval.secret) && hasPin(env.db, tenant, u.id)) { try { await unlockWithPin(env.db, tenant, u.id, approval.secret, at); return true; } catch { /* then the password */ } }
        try { await unlockWithPassword(env.db, tenant, u.id, approval.secret, at); return true; } catch { return false; }
      };
      if (!(await ok())) throw new ops.Refused(`That PIN or password is not right for ${name}.`);
      by = name;
    }
    return ops.returnSale(env.db, c, saleId, picks, reason, by);
  },
  previewReturn: (env: Env, saleId: string, picks: { line: number; qty: number }[]) => ops.previewReturn(env.db, ctxOf(env), saleId, picks),
  openShift: (env: Env, float: Minor) => ops.openShift(env.db, ctxOf(env), float),
  closeShift: (env: Env, counted: Minor, note?: string) => ops.closeShift(env.db, ctxOf(env), counted, note),
  addExpense: (env: Env, e: Parameters<typeof ops.addExpense>[2]) => ops.addExpense(env.db, ctxOf(env), e),
  saveProduct: (env: Env, p: ops.ProductInput) => ops.saveProduct(env.db, ctxOf(env), p),
  saveKit: (env: Env, k: ops.KitInput) => ops.saveKit(env.db, ctxOf(env), k),
  saveSellingUnits: (env: Env, productId: string, x: { packs: ops.SellingUnitInput[]; sellAs: string | null; loose: boolean }) => ops.saveSellingUnits(env.db, ctxOf(env), productId, x),
  saveParty: (env: Env, t: 'customers' | 'suppliers', p: Parameters<typeof ops.saveParty>[3]) => ops.saveParty(env.db, ctxOf(env), t, p),
  reorder(env: Env, coverDays = 30) {
    const c = ctxOf(env);
    const since = new Date(Date.parse(c.today + 'T00:00:00Z') - 30 * 864e5).toISOString();
    const sold = new Map<string, number>();
    for (const r of env.db.all<{ product_id: string; q: number }>("SELECT product_id, -SUM(qty_micro) AS q FROM stock_ledger WHERE branch_id = ? AND type = 'Sale' AND at >= ? GROUP BY product_id", c.branchId, since)) sold.set(r.product_id, Number(r.q) / 1e6);
    const lastSale = new Map(env.db.all<{ product_id: string; at: string }>("SELECT product_id, MAX(at) AS at FROM stock_ledger WHERE branch_id = ? AND type = 'Sale' GROUP BY product_id", c.branchId).map((r) => [r.product_id, r.at]));
    return api.inventory(env).map((p) => {
      const perDay = (sold.get(p.id) ?? 0) / 30;
      const daysLeft = perDay > 0 ? Math.floor(Math.max(0, p.stock) / perDay) : null;
      const suggest = Math.max(0, Math.ceil(perDay * coverDays - Math.max(0, p.stock)));
      return { id: p.id, name: p.name, stock: p.stock, reorder: p.reorder, perDay: Math.round(perDay * 10) / 10, daysLeft, suggest, cost: p.cost, lastSale: lastSale.get(p.id) ?? '' };
    });
  },
  settings(env: Env) { ctxOf(env); return settingsOf(env.db); },
  recordPayment: (env: Env, p: Parameters<typeof ops.recordPayment>[2]) => ops.recordPayment(env.db, ctxOf(env), p),
  saveSettings: (env: Env, s: Parameters<typeof ops.saveSettings>[2]) => ops.saveSettings(env.db, ctxOf(env), s),
  /** The whole pharmacy, sealed with a passphrase: the file's text and its name */
  async backup(env: Env, passphrase: string) {
    const c = ctxOf(env);
    if (!can(c.user.role, 'reports') && !can(c.user.role, 'settings.manage')) throw new ops.Refused(`${c.user.name} may not take a copy of the whole pharmacy.`);
    const sealed = await sealBackup(makeBackup(env.db, c.now), passphrase);
    env.db.run("INSERT INTO kv (key, value) VALUES ('backup:last', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", c.now);
    return { name: `rxpos-backup-${c.today}.rxbackup`, text: JSON.stringify(sealed) };
  },
  /** Restore a backup file onto this device: only an empty one (restoreBackup refuses otherwise) */
  async restore(env: Env, text: string, passphrase?: string) {
    return restoreBackup(env.db, await openBackup(text, passphrase));
  },
};

export type Api = typeof api;
export type Method = keyof Api;
/** What a method returns to the screen */
export type Result<M extends Method> = Awaited<ReturnType<Api[M]>>;
/** A method's arguments after the environment */
export type Args<M extends Method> = Api[M] extends (env: Env, ...a: infer A) => unknown ? A : never;
/** Commands change data: the worker tells every screen to read again after one */
export const COMMANDS: readonly Method[] = ['saveProforma', 'deleteProforma', 'changeHeld', 'discardHeld', 'noteMissed', 'recordPayment', 'saveSettings', 'backup', 'restore', 'sell', 'receive', 'adjust', 'count', 'returnSale', 'openShift', 'closeShift', 'addExpense', 'saveProduct', 'saveSellingUnits', 'saveKit', 'saveParty'];
