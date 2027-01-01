// Where a person lands after signing in and which pages sit in the phone's bottom bar (src/landing.ts): it follows what
// their role may do. People who sell and don't approve or see reports land on the till; the others on the dashboard.
import 'permissions.dart' show roleIds;

typedef May = bool Function(String permission);
typedef Has = bool Function(String path);

const _tillRoles = {'pharmacist', 'dispenser', 'cashier'};
const _seesSales = 'sales.view|pos.sell|pos.wholesale'; // without sales.view: own receipts from today

bool mayAny(String? perm, May can) => perm == null || perm.isEmpty || perm.split('|').any(can);

/// The page a person lands on after signing in
String homeFor(String role, May can) {
  if (!can('pos.sell')) return '/';
  if (!can('dashboard')) return '/pos';
  if (role == 'admin' || can('approve')) return '/';
  if (roleIds(role).every(_tillRoles.contains)) return '/pos';
  return can('reports') ? '/' : '/pos';
}

/// The pages a person may put in the phone's bottom bar: (path, label, permission)
const barPages = [
  ('/', 'Home', ''), ('/inventory', 'Stock', 'inventory.view'), ('/customers', 'Clients', 'customers'), ('/prescriptions', 'Rx', 'prescriptions'),
  ('/sales', 'Sales', _seesSales), ('/shifts', 'Shift', 'shifts'), ('/expiry', 'Expiry', 'inventory.view'), ('/add-stock', 'Add stock', 'stock.receive'),
  ('/chat', 'Chat', 'chat'), ('/reports', 'Reports', 'reports'), ('/expenses', 'Expenses', 'finance'),
  ('/branches', 'Branches', 'branches.view'), ('/deliveries', 'Deliver', 'pos.sell|pos.wholesale|pos.pay'),
];

typedef BarTabs = ({List<String> left, bool sell, List<String> right});

/// The standard bottom bar: up to two pages before Sell and one after, all ones this role may open
BarTabs bottomTabs(May can, [Has? has]) {
  bool ok(String path) => mayAny(barPages.firstWhere((b) => b.$1 == path).$3, can) && (has?.call(path) ?? true);
  return (
    left: ['/', '/inventory', '/customers', '/prescriptions'].where(ok).take(2).toList(),
    sell: can('pos.sell') && (has?.call('/pos') ?? true),
    right: ['/sales', '/shifts'].where(ok).take(1).toList(),
  );
}

/// This device's own four pages, two either side of Sell; with no choice, the standard bar
BarTabs chosenTabs(List<String> chosen, May can, [Has? has]) {
  final ok = {for (final (path, _, perm) in barPages) if (mayAny(perm, can) && (has?.call(path) ?? true)) path};
  final picked = chosen.where(ok.contains).take(4).toList();
  if (picked.isEmpty) return bottomTabs(can, has);
  return (left: picked.take(2).toList(), sell: can('pos.sell') && (has?.call('/pos') ?? true), right: picked.skip(2).toList());
}

/// The pages each built-in role uses every day; "More pages" shows the rest. A custom role gets the full menu.
const everyday = <String, List<String>>{
  'cashier': ['/pos', '/cashier', '/shifts', '/customers', '/sales', '/chat', '/device', '/help'],
  'dispenser': ['/pos', '/cashier', '/prescriptions', '/inventory', '/stock-count', '/customers', '/shifts', '/chat', '/device', '/help'],
  'pharmacist': ['/', '/pos', '/cashier', '/prescriptions', '/inventory', '/add-stock', '/stock-count', '/expiry', '/customers', '/sales', '/shifts', '/chat', '/device', '/help'],
  'manager': ['/', '/pos', '/cashier', '/inventory', '/add-stock', '/purchases', '/stock-count', '/expiry', '/reorder', '/customers', '/suppliers', '/sales', '/reports', '/expenses', '/shifts', '/chat', '/device', '/help'],
  'admin': ['/', '/pos', '/cashier', '/inventory', '/add-stock', '/expiry', '/reorder', '/branches', '/customers', '/suppliers', '/expenses', '/cash-book', '/sales', '/reports', '/weekly', '/audit', '/settings', '/users', '/device', '/help'],
};
