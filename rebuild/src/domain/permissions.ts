// Permission keys and built-in roles, exactly as RxPOS 1.35.0 defines them (src/access.js). Copied from that file
// from that file and checked against it by test/parity.test.ts, so a change there fails the rebuild's tests.

export const PERMISSIONS = [
  'pos.sell',
  'pos.wholesale',
  'pos.discount',
  'pos.price_edit',
  'sales.view',
  'sales.refund',
  'sales.edit',
  'proformas',
  'shifts',
  'shifts.expected',
  'shifts.all',
  'prescriptions',
  'customers',
  'suppliers',
  'reminders',
  'vouchers',
  'chat',
  'inventory.view',
  'medicines.manage',
  'prices.edit',
  'costs.edit',
  'stock.receive',
  'purchases.edit',
  'inventory.edit',
  'stock.count',
  'stock.adjust',
  'transfers',
  'dashboard',
  'dashboard.sales',
  'approve',
  'finance',
  'payroll',
  'reports',
  'reports.lines',
  'branches.view',
  'audit',
  'day.close',
  'users.manage',
  'settings.manage',
  'data.reset'
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface Role { id: string; name: string; builtIn: boolean; permissions: readonly Permission[] }

const ALL: readonly Permission[] = PERMISSIONS;
export const BUILT_IN_ROLES: readonly Role[] = [
  { id: 'admin', name: 'Administrator', builtIn: true, permissions: ALL },
  { id: 'manager', name: 'Manager', builtIn: true, permissions: ALL.filter((p) => p !== 'settings.manage' && p !== 'data.reset') },
  { id: 'pharmacist', name: 'Pharmacist', builtIn: true, permissions: ['pos.sell', 'pos.wholesale', 'pos.discount', 'sales.view', 'sales.refund', 'proformas', 'shifts', 'prescriptions', 'customers', 'suppliers', 'reminders', 'chat', 'inventory.view', 'medicines.manage', 'prices.edit', 'stock.receive', 'stock.count', 'transfers', 'reports', 'dashboard', 'dashboard.sales'] },
  { id: 'dispenser', name: 'Dispenser', builtIn: true, permissions: ['pos.sell', 'shifts', 'prescriptions', 'customers', 'chat', 'inventory.view', 'stock.count', 'dashboard'] },
  { id: 'cashier', name: 'Cashier', builtIn: true, permissions: ['pos.sell', 'shifts', 'customers', 'chat', 'reports.lines'] },
];

/** An administrator may do everything; anyone else only what the role lists */
export function can(role: Pick<Role, 'id' | 'permissions'> | undefined, p: Permission): boolean {
  if (!role) return false;
  return role.id === 'admin' || role.permissions.includes(p);
}
