// Roles, permissions and feature switches.
// A user's role (e.g. "dispenser") maps to a list of permission keys. Admin always has everything.
// Roles review (30 Nov 2026, the owner's choices): every permission is a switch any role can have, and only an
// administrator turns switches on or off (edits roles). New switches: see the Dashboard, see expected cash, see all
// sales, change selling prices, change cost prices, approve with my PIN.
// Features are switched on or off per pharmacy by the RxPOS owner only (owner console → licence).

export const PERMISSIONS: [string, [string, string, ...any[]][]][] = [
  ['Selling', [
    ['pos.sell', 'Sell at the POS (retail)'],
    ['pos.wholesale', 'Sell wholesale'],
    ['pos.pay', 'Accept payments (counts only where the Cashier desk is on: without it, sales go to the cashier)'],
    ['pos.discount', 'Give discounts'],
    ['pos.price_edit', 'Change prices at the POS'],
    ['sales.view', 'See all sales (without it: only your own receipts from today)'],
    ['sales.refund', 'Refund sales'],
    ['sales.edit', 'Edit past sales (items, quantities, prices, payment)'],
    ['proformas', 'Proformas'],
    ['shifts', 'Open/close own shift (cash-up)'],
    ['shifts.expected', 'See the cash expected in the drawer (without it: the cash-up is always blind)'],
    ['shifts.all', 'See and close everyone\'s shifts'],
    ['shifts.edit', 'Edit closed shifts (cash count and note; without it a closed shift and its report are locked)'],
  ]],
  ['Patients & people', [
    ['prescriptions', 'Record & dispense prescriptions'],
    ['customers', 'Customers (view & add)'],
    ['suppliers', 'Suppliers'],
    ['reminders', 'Send reminders (WhatsApp / SMS)'],
    ['vouchers', 'Loyalty vouchers (issue & cancel)'],
    ['chat', 'Team chat & client messages'],
  ]],
  ['Medicines & stock', [
    ['inventory.view', 'See stock, expiry and stock cards'],
    ['medicines.manage', 'Add and edit medicines (names, details, shelves, labels, kits, import)'],
    ['prices.edit', 'Change selling prices (retail, wholesale, pack prices)'],
    ['costs.edit', 'Change cost prices outside a delivery'],
    ['stock.receive', 'Receive stock, purchase orders, reorder'],
    ['purchases.edit', 'Edit past purchases (quantities, costs, batches)'],
    ['inventory.edit', 'Edit inventory (batches, expiry, quantities, prices)'],
    ['stock.count', 'Count stock (enter counts; cannot post them)'],
    ['stock.adjust', 'Post stock counts, adjust and write off stock'],
    ['transfers', 'Stock transfers between branches'],
  ]],
  ['Management', [
    ['dashboard', 'See the Dashboard (stock, expiry and reminders on Home)'],
    ['dashboard.sales', 'Sales and money on the Dashboard (sales, receipts, profit, expenses, stock value)'],
    ['approve', 'Approve with my PIN (big refunds, stock losses, order requests)'],
    ['finance', 'Finance (expenses, banks, loans, cash book)'],
    ['payroll', 'Payroll & staff (salaries, attendance, advances)'],
    ['reports', 'Reports (and profit and purchases on the Dashboard)'],
    ['reports.lines', 'Sales lines report only (what was sold and by whom, no profit)'],
    ['branches.view', 'See all branches'],
    ['audit', 'Audit log'],
    ['day.close', 'Close the day (no more changes to its sales, expenses and stock)'],
    ['users.manage', 'Manage staff accounts (roles are edited by an administrator only)'],
    ['settings.manage', 'Settings & payment methods'],
    ['data.reset', 'Restore default settings'],
  ]],
];
/** Who sees what the medicines cost the pharmacy (2026-12 audit): the switches whose screens show or use it. Everyone
 *  else's device is not sent it (worker/policy.ts), and the app shows them no cost, stock value or margin. */
export const COST_PERMS = ['medicines.manage', 'prices.edit', 'costs.edit', 'stock.receive', 'purchases.edit', 'inventory.edit', 'stock.adjust',
  'suppliers', 'transfers', 'branches.view', 'sales.edit', 'dashboard.sales', 'approve', 'finance', 'reports', 'day.close', 'audit'];
export const seesCosts = (can: (p: string) => boolean) => COST_PERMS.some((p) => can(p));

export const ALL_PERMISSIONS = PERMISSIONS.flatMap(([, list]) => list.map(([k]: any) => k));

const t0 = '2000-01-01T00:00:00.000Z';
export const DEFAULT_ROLES = [
  { id: 'admin', name: 'Administrator', builtIn: true, permissions: ALL_PERMISSIONS },
  { id: 'manager', name: 'Manager', builtIn: true, permissions: ALL_PERMISSIONS.filter((p) => !['settings.manage', 'data.reset'].includes(p)) },
  // 30 Nov 2026: pharmacists count stock (a manager posts it), sell and receive; no cost changes, no editing past
  // sales or purchases, no expected cash
  { id: 'pharmacist', name: 'Pharmacist', builtIn: true, permissions: ['pos.sell', 'pos.wholesale', 'pos.discount', 'sales.view', 'sales.refund', 'proformas', 'shifts', 'shifts.edit', 'prescriptions', 'customers', 'suppliers', 'reminders', 'chat', 'inventory.view', 'medicines.manage', 'prices.edit', 'stock.receive', 'stock.count', 'transfers', 'reports', 'dashboard', 'dashboard.sales'] },
  // 30 Nov 2026: no expected cash, only their own receipts from today; the Dashboard without sales or money (the
  // owner, 30 Nov 2026: "show anything except sales related tabs like sales, profit")
  { id: 'dispenser', name: 'Dispenser', builtIn: true, permissions: ['pos.sell', 'shifts', 'prescriptions', 'customers', 'chat', 'inventory.view', 'stock.count', 'dashboard'] },
  { id: 'cashier', name: 'Cashier', builtIn: true, permissions: ['pos.sell', 'pos.pay', 'shifts', 'customers', 'chat', 'reports.lines'] },
].map((r) => ({ ...r, updatedAt: t0 }));

export const FEATURES = [
  ['catalog', 'Standard medicine catalog (9,710 items)', 'Built into the app'],
  ['branches', 'Multiple branches & transfers', 'Off = single-branch pharmacy'],
  ['wholesale', 'Wholesale POS & prices'],
  ['proformas', 'Proformas / quotations'],
  ['prescriptions', 'Prescriptions & refills'],
  ['finance', 'Finance (expenses, banks, loans, debtors)'],
  ['reports', 'Reports'],
  ['reminders', 'WhatsApp / SMS reminders'],
  ['chat', 'Team chat & client messages'],
  ['labels', 'Barcode labels'],
  ['import', 'Import medicines'],
  ['reorder', 'Reorder & dead stock'],
  ['momo', 'Mobile Money payments'],
  ['drugInfo', 'Drug information & references'],
  ['shifts', 'Shifts & close-of-day cash-up'],
  ['promos', 'Idle-screen promotions & WhatsApp sharing', 'Shown only when the app is idle'],
  ['hourly', 'Hourly time reminders'],
  ['calendar', 'Calendar & calendar sync', 'Google / Outlook / phone'],
  ['weather', 'Weather & storage temperature log'],
  ['ai', 'Scanning, name suggestions and the full quiz', 'Read by AI (Cloudflare Workers AI)'],
  ['cashierDesk', 'Cashier desk (the dispenser sends sales to a cashier)', 'Off unless ticked; the pharmacy then switches it on per branch in Settings'],
  ['aiPremium', 'High-accuracy reading of invoices & prescriptions (Claude)', 'Printed, scanned or handwritten pages; used only when the cloud has an Anthropic key, and pages are then sent to Anthropic'],
];
/** Features a pharmacy has only when the RxPOS owner ticks them (a separate package) */
const OFF_BY_DEFAULT = ['cashierDesk'];
export const featureOn = (k: string, v: any) => (OFF_BY_DEFAULT.includes(k) ? v === true : v !== false);
export const DEFAULT_FEATURES = Object.fromEntries(FEATURES.map(([k]) => [k, featureOn(k, undefined)]));

/** Effective features: exactly what the RxPOS owner set for this pharmacy (anything new defaults to on, except OFF_BY_DEFAULT). */
export function featureSet(db: any) {
  const lic = db.license?.[0]?.features || {};
  return Object.fromEntries(FEATURES.map(([k]) => [k, featureOn(k, lic[k])]));
}

/** The switches added on 30 Nov 2026. A role saved before then never had them. */
export const NEW_PERMISSIONS = ['dashboard', 'dashboard.sales', 'shifts.expected', 'prices.edit', 'costs.edit', 'approve'];
/** The permission version a role saved from the role editor carries now (3: "Sales and money on the Dashboard", 4: "Edit closed shifts", 5: "Accept payments") */
export const PERMS_VERSION = 5;
/**
 * A role record saved before 30 Nov 2026 lists permissions without the new switches. So that no saved role loses what
 * it could do and no pharmacy's data has to change, the new switches are read from what the role already had: a
 * built-in role gets its new default for them; a pharmacy's own role keeps what it had (everyone saw the Dashboard and
 * the expected cash; "Add/edit medicines" covered prices and costs; nobody but managers approved). Saving the role in
 * the editor stores the switches as ticked (permsVersion 2). The cloud reads roles the same way (worker/index.ts).
 */
export function upgradeRole(rec: any) {
  if (!rec || !Array.isArray(rec.permissions) || Number(rec.permsVersion) >= PERMS_VERSION) return rec;
  const had = new Set(rec.permissions);
  const v = Number(rec.permsVersion) || 0;
  const builtIn = DEFAULT_ROLES.find((d) => d.id === rec.id);
  if (v < 2) {
    const add = builtIn
      ? NEW_PERMISSIONS.filter((k) => builtIn.permissions.includes(k))
      : ['dashboard', 'shifts.expected', ...(had.has('medicines.manage') ? ['prices.edit', 'costs.edit'] : [])];
    add.forEach((k) => had.add(k));
  }
  // version 3 (30 Nov 2026): the Dashboard's sales and money moved to their own switch. Whoever saw the Dashboard keeps
  // its figures, except a built-in role whose default leaves them out (the dispenser). The built-in dispenser, which had
  // no Dashboard in version 2, gets the Dashboard without them (the owner's request).
  if (v < 3 && (builtIn ? builtIn.permissions.includes('dashboard.sales') && had.has('dashboard') : had.has('dashboard'))) had.add('dashboard.sales');
  if (builtIn && v === 2 && rec.id === 'dispenser') had.add('dashboard');
  // version 4 (11 Dec 2026, the owner: "the dispenser can't edit their shift, only admin and pharmacist"): a closed
  // shift is changed only with "Edit closed shifts". A built-in role gets its default (managers and pharmacists); a
  // pharmacy's own role gets it only if it could already see and close everyone's shifts.
  if (v < 4 && (builtIn ? builtIn.permissions.includes('shifts.edit') : had.has('shifts.all'))) had.add('shifts.edit');
  // version 5 (25 Dec 2026, the Cashier desk): a built-in role gets its default (cashiers, managers); a pharmacy's own
  // role that sells keeps taking payments until an administrator unticks it
  if (v < 5 && (builtIn ? builtIn.permissions.includes('pos.pay') : had.has('pos.sell') || had.has('pos.wholesale'))) had.add('pos.pay');
  return { ...rec, permissions: [...had], legacyPerms: v < 2 || undefined };
}

/** Roles in use: defaults, overridden/extended by the pharmacy's own role records. */
export function rolesOf(db: any) {
  const custom = new Map<any, any>((db.roles || []).map((r: any) => [r.id, upgradeRole(r)]));
  const base = DEFAULT_ROLES.map((r) => (custom.has(r.id) ? { ...r, ...custom.get(r.id), builtIn: true } : r));
  for (const r of custom.values()) if (!DEFAULT_ROLES.some((d) => d.id === r.id)) base.push(r);
  return base;
}

/**
 * Step 20: the largest sale discount (in % of the sale) this role may give, or null for no limit. Set per role in
 * Users & roles; administrators are never limited. The till refuses more and the cloud flags it (worker/anomalies.ts).
 */
export function maxDiscountOf(db: any, role: string) {
  if (role === 'admin') return null;
  const ids = roleIds(role), mine = rolesOf(db).filter((r) => ids.includes(r.id));
  // several roles: the widest limit among those that may discount at all (one that may not has no say in it)
  const giving = mine.length < 2 ? mine : mine.filter((r) => (r.permissions || []).includes('pos.discount'));
  const limits = (giving.length ? giving : mine).map((r: any) => (r.maxDiscount === '' || r.maxDiscount == null || !(Number(r.maxDiscount) >= 0) ? null : Number(r.maxDiscount)));
  return !limits.length || limits.includes(null) ? null : Math.max(...limits as number[]);
}

/**
 * A person may have more than one role: `role` is the first, `roles` the others. Wherever one role is asked about, all of
 * them are written as one ("cashier+storekeeper"; an id never has a +). Administrator is never one of the others.
 * The new Android app does the same (apps/android, lib/core/rules/permissions.dart).
 */
export function roleKey(u: any): string {
  const first = String(u?.role || '');
  if (first === 'admin' || !Array.isArray(u?.roles)) return first;
  return [...new Set([first, ...u.roles.map(String)])].filter((r, i) => r && (i === 0 || r !== 'admin')).join('+');
}
export const roleIds = (key: any) => String(key || '').split('+').filter(Boolean);
/** The roles' names, to read: "Cashier and Storekeeper" */
export const roleNames = (db: any, key: any) => roleIds(key).map((id) => rolesOf(db).find((r) => r.id === id)?.name || id).join(' and ');

/** Approving with a PIN (refunds, stock losses, order requests) follows the switch, not the role's name */
export const canApprove = (db: any, user: any) => !!user && (user.role === 'admin' || permissionsOf(db, roleKey(user)).has('approve'));

export function permissionsOf(db: any, role: string) {
  if (role === 'admin') return new Set(ALL_PERMISSIONS);
  const ids = roleIds(role);
  return new Set<string>(rolesOf(db).filter((r) => ids.includes(r.id)).flatMap((r) => r.permissions || []));
}
