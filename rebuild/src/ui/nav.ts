// The menu, page by page, as the live app has it (src/App.jsx NAV): same paths, names, shortcuts, permissions and
// feature switches. Pure, so who sees what is tested without a browser. `matrix` points at the parity matrix row.

import { can, type Permission, type Role } from '../domain/permissions.ts';

export interface NavItem {
  path: string;
  label: string;
  /** function key, as in the live app */
  key?: string;
  /** any one of these permissions shows the page (none: everyone) */
  perm?: Permission | readonly Permission[];
  /** a pharmacy feature that can be switched off by the owner */
  feature?: string;
  matrix: string;
}
export interface NavGroup { group: string; items: readonly NavItem[] }

export const NAV: readonly NavGroup[] = [
  { group: '', items: [{ path: '/', label: 'Dashboard', matrix: 'D12' }] },
  { group: 'Sell', items: [
    { path: '/pos', label: 'POS – Retail', key: 'F2', perm: 'pos.sell', matrix: 'A1' },
    { path: '/pos/wholesale', label: 'POS – Wholesale', key: 'F3', perm: 'pos.wholesale', feature: 'wholesale', matrix: 'A2' },
    { path: '/shifts', label: 'Shifts & Cash-up', perm: 'shifts', feature: 'shifts', matrix: 'A18' },
    { path: '/proformas', label: 'Proformas', perm: 'proformas', feature: 'proformas', matrix: 'A17' },
    { path: '/prescriptions', label: 'Prescriptions & Refills', perm: 'prescriptions', feature: 'prescriptions', matrix: 'C3' },
    { path: '/scan', label: 'Scan Prescription', perm: ['prescriptions', 'pos.sell'], feature: 'ai', matrix: 'C4' },
    { path: '/drug-info', label: 'Drug Information', feature: 'drugInfo', matrix: 'C5' },
    { path: '/quiz', label: 'Drug Quiz', feature: 'drugInfo', matrix: 'C5' },
  ] },
  { group: 'Stock', items: [
    { path: '/inventory', label: 'Inventory', key: 'F7', perm: 'inventory.view', matrix: 'B4' },
    { path: '/medicines', label: 'Medicine List', perm: 'inventory.view', matrix: 'B1' },
    { path: '/quick-edit', label: 'Quick Edit', perm: ['medicines.manage', 'prices.edit', 'costs.edit'], matrix: 'B3' },
    { path: '/stock-card', label: 'Stock Card', perm: 'inventory.view', matrix: 'B4' },
    { path: '/formulations', label: 'Formulations', perm: 'medicines.manage', matrix: 'B1' },
    { path: '/add-stock', label: 'Add Stock', key: 'F4', perm: 'stock.receive', matrix: 'B5' },
    { path: '/purchases', label: 'Purchase History', perm: 'stock.receive', matrix: 'B7' },
    { path: '/returns', label: 'Returns to Supplier', perm: ['stock.receive', 'stock.adjust'], matrix: 'B10' },
    { path: '/stock-count', label: 'Stock Count', perm: ['stock.count', 'stock.adjust'], matrix: 'B11' },
    { path: '/expiry', label: 'Expiring / Expired', perm: 'inventory.view', matrix: 'B13' },
    { path: '/reorder', label: 'Reorder & Dead Stock', perm: 'stock.receive', feature: 'reorder', matrix: 'B9' },
    { path: '/controlled', label: 'Controlled Drugs & Recalls', perm: 'inventory.view', matrix: 'B16' },
    { path: '/kits', label: 'Kits', perm: 'inventory.view', matrix: 'B17' },
    { path: '/shelves', label: 'Shelves', perm: 'inventory.view', matrix: 'B18' },
    { path: '/labels', label: 'Barcode Labels', perm: 'medicines.manage', feature: 'labels', matrix: 'B19' },
    { path: '/import', label: 'Import Medicines', perm: 'medicines.manage', feature: 'import', matrix: 'B20' },
    { path: '/storage', label: 'Weather & Storage', perm: 'inventory.view', feature: 'weather', matrix: 'C11' },
    { path: '/branches', label: 'All Branches', perm: 'branches.view', feature: 'branches', matrix: 'E5' },
    { path: '/transfers', label: 'Stock Transfers', perm: 'transfers', feature: 'branches', matrix: 'B14' },
  ] },
  { group: 'People', items: [
    { path: '/customers', label: 'Customers', perm: 'customers', matrix: 'C1' },
    { path: '/suppliers', label: 'Suppliers', perm: 'suppliers', matrix: 'C2' },
    { path: '/insurers', label: 'Insurers', perm: ['customers', 'finance'], matrix: 'A10' },
    { path: '/loyalty', label: 'Loyalty & Vouchers', perm: ['vouchers', 'settings.manage'], matrix: 'A11' },
    { path: '/chat', label: 'Chat', perm: 'chat', feature: 'chat', matrix: 'C7' },
    { path: '/messages', label: 'Messages & SMS', perm: 'reminders', feature: 'reminders', matrix: 'C8' },
    { path: '/reminders', label: 'Reminders', perm: 'reminders', feature: 'reminders', matrix: 'C6' },
    { path: '/notes', label: 'Notes & SOPs', feature: 'notes', matrix: 'C9' },
    { path: '/calendar', label: 'Calendar', feature: 'calendar', matrix: 'C10' },
  ] },
  { group: 'Money', items: [
    { path: '/expenses', label: 'Expenses', perm: 'finance', feature: 'finance', matrix: 'D1' },
    { path: '/expense-categories', label: 'Expense Categories', perm: 'finance', feature: 'finance', matrix: 'D1' },
    { path: '/banks', label: 'Banks', perm: 'finance', feature: 'finance', matrix: 'D2' },
    { path: '/bank-tx', label: 'Deposits & Withdrawals', perm: 'finance', feature: 'finance', matrix: 'D2' },
    { path: '/loans', label: 'Loans', perm: 'finance', feature: 'finance', matrix: 'D3' },
    { path: '/debtors', label: 'Debtors', perm: 'finance', feature: 'finance', matrix: 'D3' },
    { path: '/creditors', label: 'Creditors', perm: 'finance', feature: 'finance', matrix: 'D3' },
    { path: '/cash-book', label: 'Cash Book', perm: 'finance', feature: 'finance', matrix: 'D3' },
    { path: '/payroll', label: 'Payroll & HR', perm: 'payroll', feature: 'finance', matrix: 'D4' },
  ] },
  { group: 'Reports', items: [
    { path: '/reports', label: 'Reports', perm: ['reports', 'reports.lines'], feature: 'reports', matrix: 'D5' },
    { path: '/sales', label: 'Sales History', key: 'F6', perm: ['sales.view', 'pos.sell', 'pos.wholesale'], matrix: 'A16' },
    { path: '/weekly', label: 'Weekly Summary', perm: 'reports', feature: 'reports', matrix: 'D8' },
    { path: '/audit', label: 'Audit Log', perm: 'audit', matrix: 'E7' },
  ] },
  { group: 'Settings', items: [
    { path: '/settings', label: 'Settings', perm: 'settings.manage', matrix: 'E8' },
    { path: '/users', label: 'Users & Roles', perm: 'users.manage', matrix: 'E4' },
    { path: '/device', label: 'This Device & Updates', matrix: 'E11' },
    { path: '/help', label: 'Get help', matrix: 'E17' },
  ] },
];

/** The menu this person sees: pages their role allows, in features the pharmacy has switched on */
export function visibleNav(role: Pick<Role, 'id' | 'permissions'> | undefined, features: Readonly<Record<string, boolean>> = {}): NavGroup[] {
  const allowed = (i: NavItem) => {
    if (i.feature && features[i.feature] === false) return false;
    if (!i.perm) return true;
    return ([] as Permission[]).concat(i.perm as Permission | Permission[]).some((p) => can(role, p));
  };
  return NAV.map((g) => ({ group: g.group, items: g.items.filter(allowed) })).filter((g) => g.items.length > 0);
}

export const allNavItems = (): NavItem[] => NAV.flatMap((g) => [...g.items]);
