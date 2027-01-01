import { roleIds } from './access.ts';
// Role-based landing and navigation (UX review, Nov 2026). Where a person lands after signing in, and which pages
// sit in the phone's bottom bar, follow what their role does: people who sell and don't see reports (the built-in
// pharmacist, dispenser and cashier roles, or any custom role like them) land on the till; administrators and
// managers on the dashboard. The bottom bar only offers pages the role may open (a cashier had a "Stock" tab that
// sent them back home).
// Roles review (30 Nov 2026): it follows the switches: no "See the Dashboard" → the till; "Approve with my PIN" (the
// managers' switch) → the dashboard. The built-in till roles' names are only a tie-break for the rest.
const TILL_ROLES = new Set(['pharmacist', 'dispenser', 'cashier']);
const SEES_SALES = ['sales.view', 'pos.sell', 'pos.wholesale']; // without sales.view: own receipts from today

/** The page a person lands on after signing in. role: the role id; can: (permission) → bool */
export function homeFor(role: string, can: (perm: string) => any) {
  if (!can('pos.sell')) return '/';
  if (!can('dashboard')) return '/pos';
  if (role === 'admin' || can('approve')) return '/';
  if (roleIds(role).length && roleIds(role).every((r) => TILL_ROLES.has(r))) return '/pos';
  return can('reports') ? '/' : '/pos';
}

/** The phone's bottom bar: up to two pages either side of Sell, all ones this role may open. */
export function bottomTabs(can: (perm: string) => unknown, has: (path: string) => boolean = () => true) {
  const ok = (perm: any, path: any) => (!perm || [].concat(perm).some((x) => can(x))) && has(path);
  const left = [['/', 'Home', null], ['/inventory', 'Stock', 'inventory.view'], ['/customers', 'Clients', 'customers'], ['/prescriptions', 'Rx', 'prescriptions']]
    .filter(([path, , perm]) => ok(perm, path)).slice(0, 2);
  const right = [['/sales', 'Sales', SEES_SALES], ['/shifts', 'Shift', 'shifts']].filter(([path, , perm]) => ok(perm, path)).slice(0, 1);
  return { left, sell: can('pos.sell') && has('/pos'), right };
}

/** F8 (UI batch 3): the pages a person may put in the phone's bottom bar: [path, label, permission] */
export const BAR_CHOICES: [string, string, any][] = [['/', 'Home', null], ['/inventory', 'Stock', 'inventory.view'], ['/customers', 'Clients', 'customers'], ['/prescriptions', 'Rx', 'prescriptions'],
  ['/sales', 'Sales', SEES_SALES], ['/shifts', 'Shift', 'shifts'], ['/expiry', 'Expiry', 'inventory.view'], ['/add-stock', 'Add stock', 'stock.receive'],
  ['/chat', 'Chat', 'chat'], ['/reports', 'Reports', 'reports'], ['/expenses', 'Expenses', 'finance'],
  ['/branches', 'Branches', 'branches.view'], ['/deliveries', 'Deliver', ['pos.sell', 'pos.wholesale', 'pos.pay']]];

/** F8: this device's own four bottom-bar pages (chosen: [path…]), two either side of Sell; More is always last. Pages
 *  this role may not open are left out; with no choice, the role's standard bar (bottomTabs). */
export function chosenTabs(chosen: any, can: (perm: string) => unknown, has: (path: string) => boolean = () => true) {
  const ok = BAR_CHOICES.filter(([path, , perm]) => (!perm || [].concat(perm).some((x) => can(x))) && has(path));
  const picked = (chosen || []).filter(Boolean).map((p: string | string[] | null) => ok.find(([path]) => path === p)).filter(Boolean).slice(0, 4);
  if (!picked.length) return bottomTabs(can, has);
  return { left: picked.slice(0, 2), sell: can('pos.sell') && has('/pos'), right: picked.slice(2, 4) };
}

/**
 * 1.42 (review item 6): a short menu for each built-in role, the pages that role uses every day. "More pages" at the
 * foot of the menu shows the rest (remembered on this device); Ctrl K and the "every page" view always find every
 * page, and the page open now always shows. A custom role gets the full menu, since we can't know its day.
 * A page in a shared entry (HUBS) counts if any of its pages is listed.
 */
export const EVERYDAY: Record<string, string[]> = {
  cashier: ['/pos', '/cashier', '/shifts', '/customers', '/sales', '/chat', '/device', '/help'],
  dispenser: ['/pos', '/cashier', '/prescriptions', '/inventory', '/stock-count', '/customers', '/shifts', '/chat', '/device', '/help'],
  pharmacist: ['/', '/pos', '/cashier', '/prescriptions', '/inventory', '/add-stock', '/stock-count', '/expiry', '/customers', '/sales', '/shifts', '/chat', '/device', '/help'],
  manager: ['/', '/pos', '/cashier', '/inventory', '/add-stock', '/purchases', '/stock-count', '/expiry', '/reorder', '/customers', '/suppliers', '/sales', '/reports', '/expenses', '/shifts', '/chat', '/device', '/help'],
  admin: ['/', '/pos', '/cashier', '/inventory', '/add-stock', '/expiry', '/reorder', '/branches', '/customers', '/suppliers', '/expenses', '/cash-book', '/sales', '/reports', '/weekly', '/audit', '/settings', '/users', '/device', '/help'],
};

/** The pages of a role's short menu, or null for the full menu */
export const everydayOf = (role: string | undefined) => (role && EVERYDAY[role] ? new Set(EVERYDAY[role]) : null);

/** The menu groups cut to a role's everyday pages (and the page open now); `hidden`: how many entries were left out */
export function shortMenu(menu: any[], everyday: Set<string> | null, here: string) {
  if (!everyday) return { menu, hidden: 0 };
  let hidden = 0;
  const out = menu.map((g) => {
    const items = g.items.filter((it: any) => {
      const paths: string[] = it[8] || [it[0]];
      const keep = paths.some((p) => everyday.has(p) || p === here);
      if (!keep) hidden++;
      return keep;
    });
    return { ...g, items };
  }).filter((g) => g.items.length);
  return { menu: out, hidden };
}
