// The menu's rules (src/hubs.ts, src/sidemenu.ts, menuOf in src/App.tsx, shortMenu in src/landing.ts): related pages
// share one entry and show as tabs, a role sees its everyday pages first, an administrator hides pages for everyone.
// No widgets here; app_shell.dart draws it.
import 'landing.dart';
import 'permissions.dart' show roleIds;

/// Pages that share one menu entry and show as tabs at the top of the page
const hubs = <(String, List<String>)>[
  ('Prescriptions', ['/prescriptions', '/scan']),
  ('Drug Information', ['/drug-info', '/quiz']),
  ('Medicines', ['/inventory', '/medicines', '/quick-edit', '/stock-card', '/formulations', '/kits', '/import']),
  ('Buying', ['/add-stock', '/purchases', '/returns', '/reorder', '/suppliers']),
  ('Expiry & Checks', ['/expiry', '/stock-count', '/controlled', '/storage']),
  ('Shelves & Labels', ['/shelves', '/labels']),
  ('Branches', ['/branches', '/transfers']),
  ('Customers', ['/customers', '/insurers', '/loyalty']),
  ('Messages', ['/chat', '/messages', '/reminders']),
  ('Notes & Calendar', ['/notes', '/calendar']),
  ('Money', ['/expenses', '/expense-categories', '/payroll', '/cash-book', '/banks', '/bank-tx', '/debtors', '/creditors', '/loans']),
  ('Reports', ['/reports', '/weekly', '/audit']),
  ('Settings', ['/settings', '/users']),
  ('This Device', ['/device', '/appearance', '/sync']), // sync: this app's own page
];

/// Pages that open under another page's tab, with no tab of their own
const viewOf = {'/medicines': '/inventory', '/quick-edit': '/inventory', '/expense-categories': '/expenses'};

/// Money's pages in three sets, each with its own few tabs
const tabSets = <String, List<(String, List<String>)>>{
  'Money': [
    ('Expenses', ['/expenses', '/expense-categories', '/payroll']),
    ('Cash & Banks', ['/cash-book', '/banks', '/bank-tx']),
    ('Debts & Loans', ['/debtors', '/creditors', '/loans']),
  ],
};

/// Pages the menu lists only for someone who may change the pharmacy's settings (the account menu has them for everyone)
const _accountOnly = {'/device', '/appearance', '/sync'};
const _branchPages = {'/branches', '/transfers'};

/// A page of the menu, or several folded into one entry ([pages], the entry opens the first)
class MenuItem {
  const MenuItem(this.path, this.label, {this.badge, this.pages = const []});
  final String path, label;
  final String? badge;
  final List<String> pages;
  List<String> get all => pages.isEmpty ? [path] : pages;
}

class MenuGroup {
  const MenuGroup(this.name, this.items);
  /// empty: the dashboard, above the headings
  final String name;
  final List<MenuItem> items;
}

(String, List<String>)? hubOf(String path) => hubs.where((h) => h.$2.contains(path)).firstOrNull;

/// The menu: each hub folded into one entry, in the place of its first page
List<MenuGroup> foldMenu(List<MenuGroup> groups, May can) => [
      for (final g in groups)
        if ([
          for (final it in g.items)
            if (!(_accountOnly.contains(it.path) && !can('settings.manage')) && !(it.path == '/pos/wholesale' && g.items.any((x) => x.path == '/pos')))
              ...() {
                final hub = hubOf(it.path);
                if (hub == null) return [it];
                final mine = hub.$2.where((p) => g.items.any((x) => x.path == p)).toList();
                if (it.path != mine.first) return const <MenuItem>[];
                if (mine.length == 1) return [it];
                final badge = mine.map((p) => g.items.firstWhere((x) => x.path == p).badge).nonNulls.firstOrNull;
                return [MenuItem(it.path, hub.$1, badge: badge, pages: mine)];
              }(),
        ] case final items when items.isNotEmpty)
          MenuGroup(g.name, items),
    ];

/// Branches only where there is more than one; without the pages an administrator hid. The page open now always stays.
List<MenuGroup> menuPages(List<MenuGroup> groups, {required bool manyBranches, Set<String> hidden = const {}, required String here}) => [
      for (final g in groups)
        if (g.items.where((it) => (manyBranches || _branchPages.contains(here) || !_branchPages.contains(it.path)) && (!hidden.contains(it.path) || it.path == here)).toList()
            case final items when items.isNotEmpty)
          MenuGroup(g.name, items),
    ];

/// Money and Reports under one heading, Office
List<MenuGroup> officeMenu(List<MenuGroup> menu) {
  bool office(MenuGroup g) => g.name == 'Money' || g.name == 'Reports';
  final at = menu.indexWhere(office);
  return [
    for (final (i, g) in menu.indexed)
      if (i == at) MenuGroup('Office', [for (final x in menu.where(office)) ...x.items]) else if (!office(g)) g,
  ];
}

/// The pages a role sees first: chosen by an administrator (settings.roleMenus), else the built-in list; null: every page
Set<String>? firstPages(String? key, Map<String, Object?>? settings) {
  // several roles: the pages of each; one of them with the whole menu has it all
  final each = [for (final r in roleIds(key ?? '')) _firstPagesOf(r, settings)];
  return each.isEmpty || each.contains(null) ? null : {for (final s in each) ...s!};
}

Set<String>? _firstPagesOf(String role, Map<String, Object?>? settings) {
  final menus = settings?['roleMenus'];
  final own = menus is Map ? menus[role] : null;
  if (own is List && own.isNotEmpty) return {for (final p in own) '$p', '/settings', '/help'};
  return everyday[role]?.toSet();
}

/// Settings → Menu, what a role sees first: whether [it] is among [first], and the entries no role loses
bool seesFirst(Set<String>? first, MenuItem it) => first == null || it.all.any(first.contains);
bool keepsAlways(MenuItem it) => it.all.any(const {'/settings', '/help'}.contains);

/// The role's own list after [it] is ticked or unticked; null when that would leave nothing but Settings and Get help
List<String>? flipRolePage(List<MenuGroup> menu, Set<String>? first, MenuItem it) {
  final keep = [for (final g in menu) for (final x in g.items) if (identical(x, it) ? !seesFirst(first, it) : seesFirst(first, x)) x];
  return keep.every(keepsAlways) ? null : [for (final x in keep) ...x.all];
}

/// The menu cut to a role's everyday pages and the page open now; hidden: how many entries were left out
({List<MenuGroup> menu, int hidden}) shortMenu(List<MenuGroup> menu, Set<String>? first, String here) {
  if (first == null) return (menu: menu, hidden: 0);
  var hidden = 0;
  final out = <MenuGroup>[];
  for (final g in menu) {
    final items = g.items.where((it) => it.all.any((p) => first.contains(p) || p == here)).toList();
    hidden += g.items.length - items.length;
    if (items.isNotEmpty) out.add(MenuGroup(g.name, items));
  }
  return (menu: out, hidden: hidden);
}

/// The tabs of the page open now: Money's three sets (when more than one may be opened), the pages, and the lit tab
({String name, List<(String, List<String>)> sets, int set, List<String> tabs, String under})? hubTabs(String here, Set<String> may) {
  final hub = hubOf(here);
  if (hub == null) return null;
  final all = [for (final (n, list) in tabSets[hub.$1] ?? const <(String, List<String>)>[]) if (list.any(may.contains)) (n, list.where(may.contains).toList())];
  final sets = all.length > 1 ? all : const <(String, List<String>)>[];
  final set = sets.indexWhere((s) => s.$2.contains(here));
  final tabs = [for (final p in set >= 0 ? sets[set].$2 : hub.$2) if (may.contains(p) && !(viewOf[p] != null && may.contains(viewOf[p]))) p];
  if (tabs.length < 2 && set < 0) return null;
  return (name: hub.$1, sets: set < 0 ? const [] : sets, set: set, tabs: tabs, under: tabs.contains(here) ? here : viewOf[here] ?? here);
}

String _many(int n, String one, String more) => '$n ${n == 1 ? one : more}';

/// What a menu number counts, in words
String countText(String badge, int n, [Map<String, int> counts = const {}]) {
  if (n == 0) return '';
  final expired = counts['expired'] ?? 0;
  return switch (badge) {
    'expiry' => expired > 0 ? '${_many(n, 'medicine', 'medicines')} expired or expiring soon ($expired expired)' : '${_many(n, 'medicine', 'medicines')} expiring soon',
    'low' => _many(n, 'medicine is running low', 'medicines are running low'),
    'kits' => _many(n, 'kit is running low', 'kits are running low'),
    'transfers' => _many(n, 'transfer or request to answer', 'transfers or requests to answer'),
    'chat' => _many(n, 'unread message', 'unread messages'),
    'desk' => _many(n, 'sale waiting at the cashier desk', 'sales waiting at the cashier desk'),
    'update' => 'An update is ready',
    _ => '',
  };
}

/// Red is kept for what can't wait: expired stock still on the shelf
bool isUrgent(String badge, Map<String, int> counts) => badge == 'expiry' && (counts['expired'] ?? 0) > 0;

/// The numbers on the phone's bottom buttons: per page the badges it adds up; 'more': the rest. Nothing is counted twice.
Map<String, List<String>> barBadges(List<String> bar, Iterable<String> menuBadges) {
  const own = {'/inventory': ['low', 'expiry'], '/expiry': ['expiry'], '/chat': ['chat'], '/branches': ['transfers']};
  final out = <String, List<String>>{}, used = <String>{};
  for (final to in [...bar.where((p) => p != '/inventory'), ...bar.where((p) => p == '/inventory')]) {
    out[to] = [for (final b in own[to] ?? const <String>[]) if (menuBadges.contains(b) && !used.contains(b)) b];
    used.addAll(out[to]!);
  }
  out['more'] = [for (final b in {...menuBadges}) if (!used.contains(b)) b];
  return out;
}
