// Roles, permissions and feature switches, ported from src/access.ts and checked against it (cases/access.json).
// A role is a list of permission keys; an administrator always has everything. Features are switched on or off per
// pharmacy by the RxPOS owner only.
import '../entities/people.dart';
import 'js.dart';

/// The permissions in groups with their labels, as the role editor shows them.
const permissionGroups = [
  ('Selling', [
    ('pos.sell', 'Sell at the POS (retail)'),
    ('pos.wholesale', 'Sell wholesale'),
    ('pos.pay', 'Accept payments (counts only where the Cashier desk is on: without it, sales go to the cashier)'),
    ('pos.discount', 'Give discounts'),
    ('pos.price_edit', 'Change prices at the POS'),
    ('sales.view', 'See all sales (without it: only your own receipts from today)'),
    ('sales.refund', 'Refund sales'),
    ('sales.edit', 'Edit past sales (items, quantities, prices, payment)'),
    ('proformas', 'Proformas'),
    ('shifts', 'Open/close own shift (cash-up)'),
    ('shifts.expected', 'See the cash expected in the drawer (without it: the cash-up is always blind)'),
    ('shifts.all', "See and close everyone's shifts"),
    ('shifts.edit', 'Edit closed shifts (cash count and note; without it a closed shift and its report are locked)'),
  ]),
  ('Patients & people', [
    ('prescriptions', 'Record & dispense prescriptions'),
    ('customers', 'Customers (view & add)'),
    ('suppliers', 'Suppliers'),
    ('reminders', 'Send reminders (WhatsApp / SMS)'),
    ('vouchers', 'Loyalty vouchers (issue & cancel)'),
    ('chat', 'Team chat & client messages'),
  ]),
  ('Medicines & stock', [
    ('inventory.view', 'See stock, expiry and stock cards'),
    ('medicines.manage', 'Add and edit medicines (names, details, shelves, labels, kits, import)'),
    ('prices.edit', 'Change selling prices (retail, wholesale, pack prices)'),
    ('costs.edit', 'Change cost prices outside a delivery'),
    ('stock.receive', 'Receive stock, purchase orders, reorder'),
    ('purchases.edit', 'Edit past purchases (quantities, costs, batches)'),
    ('inventory.edit', 'Edit inventory (batches, expiry, quantities, prices)'),
    ('stock.count', 'Count stock (enter counts; cannot post them)'),
    ('stock.adjust', 'Post stock counts, adjust and write off stock'),
    ('transfers', 'Stock transfers between branches'),
  ]),
  ('Management', [
    ('dashboard', 'See the Dashboard (stock, expiry and reminders on Home)'),
    ('dashboard.sales', 'Sales and money on the Dashboard (sales, receipts, profit, expenses, stock value)'),
    ('approve', 'Approve with my PIN (big refunds, stock losses, order requests)'),
    ('finance', 'Finance (expenses, banks, loans, cash book)'),
    ('payroll', 'Payroll & staff (salaries, attendance, advances)'),
    ('reports', 'Reports (and profit and purchases on the Dashboard)'),
    ('reports.lines', 'Sales lines report only (what was sold and by whom, no profit)'),
    ('branches.view', 'See all branches'),
    ('audit', 'Audit log'),
    ('day.close', 'Close the day (no more changes to its sales, expenses and stock)'),
    ('users.manage', 'Manage staff accounts (roles are edited by an administrator only)'),
    ('settings.manage', 'Settings & payment methods'),
    ('data.reset', 'Restore default settings'),
  ]),
];

final List<String> allPermissions = [for (final (_, list) in permissionGroups) for (final (k, _) in list) k];

/// Who sees what the medicines cost the pharmacy: the permissions whose screens show or use it. Everyone else is not sent
/// it by the cloud, and the app shows them no cost, stock value or margin.
const costPermissions = [
  'medicines.manage', 'prices.edit', 'costs.edit', 'stock.receive', 'purchases.edit', 'inventory.edit',
  'stock.adjust', 'suppliers', 'transfers', 'branches.view', 'sales.edit', 'dashboard.sales', 'approve', 'finance',
  'reports', 'day.close', 'audit',
];
/// Not a right: added to a person's rights on a device the cloud doesn't tell what medicines cost (its view has a "k"),
/// so costs kept there from before, or suggested by the built-in list, are never shown as the pharmacy's own.
const costlessDevice = 'device.costless';
bool costlessView(String? view) => view != null && view != 'all' && view.contains('k');
bool seesCosts(Set<String> can) => !can.contains(costlessDevice) && costPermissions.any(can.contains);

const _t0 = '2000-01-01T00:00:00.000Z';

final defaultRoles = <Role>[
  Role(id: 'admin', name: 'Administrator', builtIn: true, permissions: allPermissions, updatedAt: _t0),
  Role(id: 'manager', name: 'Manager', builtIn: true, updatedAt: _t0,
      permissions: allPermissions.where((p) => p != 'settings.manage' && p != 'data.reset').toList()),
  const Role(id: 'pharmacist', name: 'Pharmacist', builtIn: true, updatedAt: _t0, permissions: [
    'pos.sell', 'pos.wholesale', 'pos.discount', 'sales.view', 'sales.refund', 'proformas', 'shifts', 'shifts.edit',
    'prescriptions', 'customers', 'suppliers', 'reminders', 'chat', 'inventory.view', 'medicines.manage',
    'prices.edit', 'stock.receive', 'stock.count', 'transfers', 'reports', 'dashboard', 'dashboard.sales',
  ]),
  const Role(id: 'dispenser', name: 'Dispenser', builtIn: true, updatedAt: _t0, permissions: [
    'pos.sell', 'shifts', 'prescriptions', 'customers', 'chat', 'inventory.view', 'stock.count', 'dashboard',
  ]),
  const Role(id: 'cashier', name: 'Cashier', builtIn: true, updatedAt: _t0, permissions: [
    'pos.sell', 'pos.pay', 'shifts', 'customers', 'chat', 'reports.lines',
  ]),
];

/// The permission version a role saved from the role editor carries now.
const permsVersion = 5;
const _added = ['dashboard', 'dashboard.sales', 'shifts.expected', 'prices.edit', 'costs.edit', 'approve'];

/// A role saved before a permission existed is read with what it could already do, so nobody loses anything and no stored
/// role has to change; saving it in the editor stores it as ticked. The cloud reads roles the same way.
Role upgradeRole(Role r) {
  final v = num0(r.raw['permsVersion']).toInt();
  if (v >= permsVersion) return r;
  final had = {...r.permissions}, builtIn = defaultRoles.where((d) => d.id == r.id).firstOrNull?.permissions;
  bool now(String key, bool own) => builtIn != null ? builtIn.contains(key) : own;
  if (v < 2) {
    had.addAll(builtIn != null
        ? _added.where(builtIn.contains)
        : ['dashboard', 'shifts.expected', if (had.contains('medicines.manage')) ...['prices.edit', 'costs.edit']]);
  }
  // version 3: the Dashboard's sales and money have their own switch
  if (v < 3 && had.contains('dashboard') && now('dashboard.sales', true)) had.add('dashboard.sales');
  if (v == 2 && r.id == 'dispenser') had.add('dashboard');
  // version 4: a closed shift is changed only with "Edit closed shifts"
  if (v < 4 && now('shifts.edit', had.contains('shifts.all'))) had.add('shifts.edit');
  // version 5: the Cashier desk
  if (v < 5 && now('pos.pay', had.contains('pos.sell') || had.contains('pos.wholesale'))) had.add('pos.pay');
  return r.copyWith(permissions: had.toList());
}

/// Roles in use: the defaults, overridden or extended by the pharmacy's own role records.
List<Role> rolesOf(Iterable<Role> custom) {
  final byId = {for (final r in custom) r.id: upgradeRole(r)};
  return [
    for (final r in defaultRoles)
      if (byId[r.id] case final c?) c.copyWith(builtIn: true, name: c.raw.containsKey('name') ? c.name : r.name) else r,
    for (final r in byId.values) if (!defaultRoles.any((d) => d.id == r.id)) r,
  ];
}

/// A person may have more than one role: `role` is the first, `roles` the others. Wherever one role is asked about, all of
/// them are written as one ("cashier+storekeeper"; an id never has a +). Administrator is never one of the others.
String roleKey(Map<String, Object?> user) {
  final first = '${user['role'] ?? ''}', more = user['roles'];
  if (first == 'admin' || more is! List) return first;
  return {if (first.isNotEmpty) first, for (final r in more) if ('$r'.isNotEmpty && r != 'admin') '$r'}.join('+');
}
List<String> roleIds(String key) => [for (final r in key.split('+')) if (r.isNotEmpty) r];

/// The roles' names, to read: "Cashier and Storekeeper".
String roleNames(Iterable<Role> custom, String key) {
  final all = rolesOf(custom);
  return [for (final id in roleIds(key)) all.where((r) => r.id == id).firstOrNull?.name ?? id].join(' and ');
}

/// What a role may do (all of a person's roles together). The administrator may always do everything.
Set<String> permissionsOf(Iterable<Role> custom, String role) {
  if (role == 'admin') return allPermissions.toSet();
  final ids = roleIds(role);
  return {for (final r in rolesOf(custom)) if (ids.contains(r.id)) ...r.permissions};
}

/// Approving with a PIN (refunds, stock losses, order requests) follows the switch, not the role's name.
bool canApprove(Iterable<Role> custom, String role) => permissionsOf(custom, role).contains('approve');

/// The largest sale discount (% of the sale) this role may give, or null for no limit. Administrators are never limited.
double? maxDiscountOf(Iterable<Role> custom, String role) {
  if (role == 'admin') return null;
  double? of(Role r) {
    final v = r.raw['maxDiscount'], n = v == null || v == '' ? null : jsNumber(v);
    return n == null || !(n >= 0) ? null : n.toDouble();
  }

  // several roles: the widest limit among those that may discount at all (one that may not has no say in it)
  final ids = roleIds(role), mine = [for (final r in rolesOf(custom)) if (ids.contains(r.id)) r];
  final giving = mine.length < 2 ? mine : mine.where((r) => r.permissions.contains('pos.discount')).toList();
  final limits = [for (final r in giving.isEmpty ? mine : giving) of(r)];
  return limits.isEmpty || limits.contains(null) ? null : limits.fold<double>(0, (a, v) => v! > a ? v : a);
}

/// The features the RxPOS owner switches per pharmacy: key, label.
const features = [
  ('catalog', 'Standard medicine catalog (9,710 items)'),
  ('branches', 'Multiple branches & transfers'),
  ('wholesale', 'Wholesale POS & prices'),
  ('proformas', 'Proformas / quotations'),
  ('prescriptions', 'Prescriptions & refills'),
  ('finance', 'Finance (expenses, banks, loans, debtors)'),
  ('reports', 'Reports'),
  ('reminders', 'WhatsApp / SMS reminders'),
  ('chat', 'Team chat & client messages'),
  ('labels', 'Barcode labels'),
  ('import', 'Import medicines'),
  ('reorder', 'Reorder & dead stock'),
  ('momo', 'Mobile Money payments'),
  ('drugInfo', 'Drug information & references'),
  ('shifts', 'Shifts & close-of-day cash-up'),
  ('promos', 'Idle-screen promotions & WhatsApp sharing'),
  ('hourly', 'Hourly time reminders'),
  ('calendar', 'Calendar & calendar sync'),
  ('weather', 'Weather & storage temperature log'),
  ('ai', 'Scanning, name suggestions and the full quiz'),
  ('cashierDesk', 'Cashier desk (the dispenser sends sales to a cashier)'),
  ('aiPremium', 'High-accuracy reading of invoices & prescriptions (Claude)'),
];

/// Features a pharmacy has only when the RxPOS owner ticks them (a separate package).
const _offByDefault = {'cashierDesk'};

/// What is on for this pharmacy: anything not switched off, except the separate packages.
Map<String, bool> featureSet(Map<String, Object?>? licence) =>
    {for (final (k, _) in features) k: _offByDefault.contains(k) ? (licence?[k] == true) : (licence?[k] != false)};
