// The side menu's small rules (30 Dec 2026, each approved by the owner): one "Office" heading, what a number counts and
// when it is urgent, a menu an administrator chooses for each role, and the sets of tabs inside Money. No React here.
import { roleIds } from './access.ts';
import { EVERYDAY } from './landing.ts';

/** Money and Reports under one heading, "Office" */
export function officeMenu(menu: any[]) {
  const at = menu.findIndex((g) => g.group === 'Money' || g.group === 'Reports');
  if (at < 0) return menu;
  const items = menu.filter((g) => g.group === 'Money' || g.group === 'Reports').flatMap((g) => g.items);
  return menu.flatMap((g, i) => (i === at ? [{ ...g, group: 'Office', items }] : g.group === 'Money' || g.group === 'Reports' ? [] : [g]));
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
/** What a menu number counts, in words */
export function countText(badge: string, n: number, counts: Record<string, any> = {}) {
  if (!n) return '';
  if (badge === 'expiry') return counts.expired > 0 ? `${many(n, 'medicine', 'medicines')} expired or expiring soon (${counts.expired} expired)` : `${many(n, 'medicine', 'medicines')} expiring soon`;
  return ({
    low: many(n, 'medicine is running low', 'medicines are running low'), kits: many(n, 'kit is running low', 'kits are running low'),
    transfers: many(n, 'transfer or request to answer', 'transfers or requests to answer'), chat: many(n, 'unread message', 'unread messages'),
    desk: many(n, 'sale waiting at the cashier desk', 'sales waiting at the cashier desk'), update: 'An update is ready',
  } as Record<string, string>)[badge] || '';
}
/** Red is kept for what can't wait: expired stock still on the shelf */
export const isUrgent = (badge: string, counts: Record<string, any>) => badge === 'expiry' && counts.expired > 0;

/** Entries a role's menu always keeps, when the role may open them */
export const ALWAYS = ['/settings', '/help'];
/** The pages a role sees first: chosen by an administrator (settings.roleMenus), else the built-in list; null: every page */
export function firstPages(key: string | undefined, settings: any): Set<string> | null {
  // several roles: the pages of each; one of them with the whole menu has it all
  const each = roleIds(key).map((r) => firstPagesOf(r, settings));
  return !each.length || each.includes(null) ? null : new Set(each.flatMap((s) => [...s!]));
}
function firstPagesOf(role: string, settings: any): Set<string> | null {
  const own = role && settings?.roleMenus?.[role];
  if (Array.isArray(own) && own.length) return new Set([...own, ...ALWAYS]);
  return role && EVERYDAY[role] ? new Set(EVERYDAY[role]) : null;
}

/** Money's pages in three sets, each with its own few tabs */
export const TAB_SETS: Record<string, [string, string[]][]> = {
  Money: [['Expenses', ['/expenses', '/expense-categories', '/payroll']], ['Cash & Banks', ['/cash-book', '/banks', '/bank-tx']], ['Debts & Loans', ['/debtors', '/creditors', '/loans']]],
};

/** The numbers on the phone's bottom buttons: { [path]: badges it adds up, more: the rest }. A page that has its own
 *  button keeps its own number, so nothing is counted twice. */
export function barBadges(bar: string[], menuBadges: string[]) {
  const own: Record<string, string[]> = { '/inventory': ['low', 'expiry'], '/expiry': ['expiry'], '/chat': ['chat'], '/branches': ['transfers'] };
  const out: Record<string, string[]> = {}, used = new Set<string>();
  for (const to of [...bar].sort((a, b) => Number(a === '/inventory') - Number(b === '/inventory'))) {
    out[to] = (own[to] || []).filter((b) => menuBadges.includes(b) && !used.has(b)); out[to].forEach((b) => used.add(b));
  }
  out.more = [...new Set(menuBadges)].filter((b) => !used.has(b));
  return out;
}
