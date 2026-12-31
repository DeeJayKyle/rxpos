// Settings → Menu (MenuSettings in src/pages/Settings.tsx, src/components/RoleMenu.tsx): an administrator hides pages from
// the side menu on every device, folds its headings, and chooses the pages each role sees first, with that role's menu
// beside it before saving. It only tidies: who may open a page is set by their role, and search still finds the rest.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/nav.dart';
import '../../../core/presentation/screens.dart' show screens;
import '../../../core/presentation/side_menu.dart' show menuSettingsProvider;
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/menu.dart';
import '../../../core/rules/permissions.dart';
import '../../../core/entities/people.dart';
import '../../auth/application/session_controller.dart';

/// A page of this app that today's app doesn't have: never written into the pharmacy's settings
const _ownPages = {'/sync'};

class MenuSettings extends ConsumerStatefulWidget {
  const MenuSettings({super.key});
  @override
  ConsumerState<MenuSettings> createState() => _MenuSettingsState();
}

class _MenuSettingsState extends ConsumerState<MenuSettings> {
  /// what was changed here and not saved yet
  final Map<String, Object?> _changed = {};
  String? _role;

  Future<void> _save() async {
    if (_changed.isEmpty) return say(context, 'Nothing changed');
    final store = ref.read(recordStoreProvider), me = ref.read(sessionControllerProvider).value;
    final patch = {..._changed};
    try {
      await store.update((d) async {
        d.saveSettings({...await store.settingsRecord(), ...patch});
        d.audit(me?.userName ?? '', 'Settings changed', 'menu');
      });
      if (!mounted) return;
      setState(_changed.clear);
      say(context, 'Settings saved. Shared preferences sync to other devices.');
    } catch (e) {
      if (mounted) say(context, 'Not saved: $e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kept = ref.watch(menuSettingsProvider).value, d = ref.watch(pharmacyProvider).value;
    if (kept == null || d == null) return const SizedBox.shrink();
    final s = {...kept, ..._changed}, t = Theme.of(context);
    final hidden = s['hiddenMenu'] is List ? {for (final p in s['hiddenMenu']! as List) '$p'} : <String>{};
    final features = menuFeatures(d.features, s, d.branch);
    final groups = [
      for (final g in navGroups)
        if (screens.where((x) => x.group == g && x.path != '/settings' && !_ownPages.contains(x.path) && (x.feature == null || features[x.feature] != false)).toList()
            case final list when list.isNotEmpty)
          (g.isEmpty ? 'Home' : g, list),
    ];
    return Card(
      key: const Key('menu-settings'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [const Icon(Icons.view_sidebar_outlined, size: 18), const SizedBox(width: 8), Expanded(child: Text('Side menu', style: t.textTheme.titleMedium))]),
          SwitchListTile(
            key: const Key('menu-folds'),
            contentPadding: EdgeInsets.zero,
            title: const Text('Fold the menu: only one heading open at a time'),
            value: s['menuGroups'] == true,
            onChanged: (v) => setState(() => _changed['menuGroups'] = v),
          ),
          Text(
              'Untick a page to hide it from the menu on every device. Staff still see only the pages their role allows; a hidden page still opens from search and links. '
              '${hidden.isEmpty ? 'Nothing hidden.' : '${hidden.length} hidden.'}',
              key: const Key('menu-hidden'), style: t.textTheme.bodySmall),
          const SizedBox(height: 8),
          for (final (name, list) in groups)
            _Pick(name, [
              for (final x in list)
                (x.path, x.label, !hidden.contains(x.path), () => setState(() {
                      _changed['hiddenMenu'] = hidden.contains(x.path) ? ({...hidden}..remove(x.path)).toList() : [...hidden, x.path];
                    })),
            ], prefix: 'show'),
          const Divider(height: 32),
          ..._roles(context, s, hidden, features, d),
          const SizedBox(height: 12),
          Wrap(alignment: WrapAlignment.end, spacing: 8, runSpacing: 8, children: [
            if (hidden.isNotEmpty) TextButton(key: const Key('show-every-page'), onPressed: () => setState(() => _changed['hiddenMenu'] = <String>[]), child: const Text('Show every page')),
            FilledButton(key: const Key('menu-save'), onPressed: _save, child: const Text('Save')),
          ]),
        ]),
      ),
    );
  }

  List<Widget> _roles(BuildContext context, Map<String, Object?> s, Set<String> hidden, Map<String, bool> features, PharmacyData d) {
    final t = Theme.of(context), rows = (ref.watch(tableProvider('roles')).value ?? const []).map(Role.fromRecord).toList(), roles = rolesOf(rows);
    if (roles.isEmpty) return const [];
    final role = roles.any((r) => r.id == _role) ? _role! : (roles.where((r) => r.id == 'cashier').firstOrNull ?? roles.first).id;
    final can = permissionsOf(rows, role), branches = ref.watch(tableProvider('branches')).value ?? const [];
    final all = [
      for (final g in navGroups)
        MenuGroup(g, [for (final x in screens.where((x) => x.group == g && !_ownPages.contains(x.path) && x.allowed(can, features))) MenuItem(x.path, x.label)]),
    ];
    final menu = officeMenu(foldMenu(menuPages(all, manyBranches: branches.length > 1, hidden: hidden, here: ''), can.contains));
    final first = firstPages(role, s), name = roles.firstWhere((r) => r.id == role).name;
    final own = s['roleMenus'] is Map ? {...(s['roleMenus']! as Map).cast<String, Object?>()} : <String, Object?>{};
    void keep(List<String>? list) => setState(() {
          list == null ? own.remove(role) : own[role] = list;
          _changed['roleMenus'] = own;
        });
    final seen = shortMenu(menu, first, '');
    final picks = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final g in menu)
        _Pick(g.name.isEmpty ? 'Home' : g.name, [
          for (final it in g.items)
            (it.path, it.label, seesFirst(first, it) || keepsAlways(it), keepsAlways(it)
                ? null
                : () {
                    final next = flipRolePage(menu, first, it);
                    if (next != null) keep(next); // at least one page stays
                  }),
        ], prefix: 'first'),
    ]);
    final preview = Container(
      key: const Key('role-preview'),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: t.colorScheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('$name will see', style: t.textTheme.bodySmall),
        for (final g in seen.menu.where((g) => g.name != 'Settings')) ...[
          if (g.name.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(g.name, style: t.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w800))),
          for (final it in g.items)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(children: [Icon(screens.firstWhere((x) => x.path == it.path).icon, size: 16), const SizedBox(width: 8), Expanded(child: Text(it.label))]),
            ),
        ],
        if (seen.hidden > 0) Padding(padding: const EdgeInsets.only(top: 8), child: Text('More pages (${seen.hidden})', style: t.textTheme.bodySmall)),
        const Divider(),
        Text([for (final g in seen.menu.where((g) => g.name == 'Settings')) for (final it in g.items) it.label].join(', '), style: t.textTheme.bodySmall),
      ]),
    );
    return [
      Text('What each role sees first', style: t.textTheme.titleSmall),
      Text('Tick the pages a role uses every day. The rest stay under More pages, and nobody gets a page their role can’t open.', style: t.textTheme.bodySmall),
      const SizedBox(height: 10),
      DropdownButtonFormField<String>(
        key: const Key('menu-role'),
        initialValue: role,
        isExpanded: true,
        decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder(), isDense: true),
        items: [for (final r in roles) DropdownMenuItem(value: r.id, child: Text(r.name, overflow: TextOverflow.ellipsis))],
        onChanged: (v) => setState(() => _role = v),
      ),
      const SizedBox(height: 10),
      LayoutBuilder(
        builder: (_, box) => box.maxWidth >= 620
            ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: picks), const SizedBox(width: 16), SizedBox(width: 250, child: preview)])
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [preview, const SizedBox(height: 10), picks]),
      ),
      if (own[role] != null)
        Align(alignment: Alignment.centerLeft, child: TextButton(key: const Key('role-standard'), onPressed: () => keep(null), child: Text('Back to the standard menu for $name'))),
    ];
  }
}

/// One heading of the menu with its pages to tick; a page that always stays has no way to untick it
class _Pick extends StatelessWidget {
  const _Pick(this.name, this.items, {required this.prefix});
  final String name, prefix;
  final List<(String, String, bool, VoidCallback?)> items;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(name, style: Theme.of(context).textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final (path, label, on, flip) in items)
              FilterChip(key: ValueKey('$prefix-$path'), showCheckmark: true, label: Text(label), selected: on, onSelected: flip == null ? null : (_) => flip()),
          ]),
        ]),
      );
}
