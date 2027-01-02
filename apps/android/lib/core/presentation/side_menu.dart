// The side menu (src/App.tsx .sidebar), by the rules in core/rules/menu.dart: pinned pages, small headings with the pages
// this person uses every day, "More pages" for the rest, and Settings, This Device and the shift at the foot.
import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/alerts/application/alerts_provider.dart';
import '../../features/auth/application/session_controller.dart';
import '../../features/shifts/presentation/shift_prompts.dart' show openShiftOf;
import '../data/device_settings.dart';
import '../data/record_store.dart' show recordStoreProvider;
import '../data/pharmacy_providers.dart';
import '../rules/dates.dart';
import '../rules/menu.dart';
import '../rules/seen.dart';
import '../theme/meaning.dart';
import '../theme/themes.dart';
import 'app_shell.dart' show sideColors;
import 'keymap.dart';
import 'keys_host.dart';
import 'nav.dart';
import 'widgets.dart' show badgeCount;

/// The device key holding which headings are folded away ({"People": true, ...}), when an administrator lets them fold.
const navCollapsedKey = 'navCollapsed';

/// The device key that folds the menu to a rail of icons ('1').
const navRailKey = 'navRail';

/// The device key for "More pages" ('1': every page this person may open)
const navAllKey = 'navAll';

/// The pages with a number, and which number (alerts_provider.dart navCountsProvider)
const menuBadges = {'/chat': 'chat', '/cashier': 'desk', '/inventory': 'low', '/expiry': 'expiry', '/kits': 'kits', '/transfers': 'transfers'};

/// The pharmacy's settings record: the menu an administrator set for everyone (hiddenMenu, roleMenus, menuGroups)
final menuSettingsProvider = StreamProvider<Map<String, Object?>>((ref) => ref.watch(recordStoreProvider).watchSettingsRecord());

/// The menu as this person sees it
class SideMenuModel {
  SideMenuModel({required this.main, required this.foot, required this.hidden, required this.short, required this.folds});
  final List<MenuGroup> main;
  final List<MenuItem> foot;
  /// entries behind "More pages"
  final int hidden;
  /// this person has a short menu
  final bool short;
  /// headings open and close (settings.menuGroups)
  final bool folds;

  factory SideMenuModel.of(List<Screen> screens, String here, {required Set<String> can, required Map<String, Object?> settings, required String role, required bool manyBranches, bool all = false}) {
    final groups = [
      for (final g in navGroups)
        if (screens.any((s) => s.group == g)) MenuGroup(g, [for (final s in screens.where((s) => s.group == g)) MenuItem(s.path, s.label, badge: menuBadges[s.path])]),
    ];
    final hidden = settings['hiddenMenu'] is List ? {for (final p in settings['hiddenMenu']! as List) '$p'} : const <String>{};
    final folded = foldMenu(menuPages(groups, manyBranches: manyBranches, hidden: hidden, here: here), can.contains);
    final folds = settings['menuGroups'] == true;
    final first = firstPages(role, settings);
    final cut = shortMenu(folds ? folded : officeMenu(folded), all ? null : first, here);
    return SideMenuModel(
      main: cut.menu.where((g) => g.name != 'Settings').toList(),
      foot: [for (final g in cut.menu) if (g.name == 'Settings') ...g.items],
      hidden: cut.hidden,
      short: first != null,
      folds: folds,
    );
  }
}

class SideMenu extends ConsumerWidget {
  const SideMenu({super.key, required this.screens, required this.location, required this.onGo, this.rail = false});
  final List<Screen> screens;
  final String location;
  final ValueChanged<String> onGo;
  /// only the icons (the name on hover)
  final bool rail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context);
    final session = ref.watch(sessionControllerProvider).value;
    final counts = ref.watch(navCountsProvider);
    final all = ref.watch(deviceValueProvider(navAllKey)).value == '1';
    final m = SideMenuModel.of(screens, location,
        can: ref.watch(permissionsProvider).value ?? const {}, settings: ref.watch(menuSettingsProvider).value ?? const {}, role: session?.role ?? '',
        manyBranches: (ref.watch(tableProvider('branches')).value?.length ?? 0) > 1, all: all);
    final byPath = {for (final s in screens) s.path: s};
    final keys = ref.watch(keyMapProvider);
    String keyFor(String path) => keys.keyOf('go:$path').isEmpty ? '' : showKey(keys.keyOf('go:$path'));

    // counts already seen on this device (core/rules/seen.dart): the page open now marks its count read; a higher count
    // shows again
    final seen = seenOf(ref.watch(deviceValueProvider(navSeenKey)).value);
    final upd = nextSeen(seen, {for (final b in menuBadges.values) b: counts[b] ?? 0}, read: byPath.containsKey(location) ? menuBadges[location] : null);
    if (upd != null) WidgetsBinding.instance.addPostFrameCallback((_) => ref.read(deviceValueProvider(navSeenKey).notifier).set(jsonEncode(upd)));
    int fresh(String? badge) => badge == null ? 0 : unreadCount(counts[badge] ?? 0, seen[badge]);

    if (rail) {
      Widget icon(MenuItem it) {
        final on = it.all.contains(location), n = fresh(it.badge), key = keyFor(it.path);
        return Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
          child: Tooltip(
            message: '${it.label}${key.isEmpty ? '' : '  $key'}${n == 0 ? '' : '\n${countText(it.badge!, counts[it.badge] ?? 0, counts)}'}',
            preferBelow: false,
            waitDuration: const Duration(milliseconds: 300),
            child: Material(
              color: on ? t.colorScheme.primaryContainer : Colors.transparent,
              borderRadius: BorderRadius.circular(tokensOf(context).radius),
              child: InkWell(
                key: ValueKey('rail-${it.path}'),
                borderRadius: BorderRadius.circular(tokensOf(context).radius),
                onTap: () => onGo(it.path),
                child: SizedBox(
                  height: 48,
                  child: Center(
                    child: Badge(
                      isLabelVisible: n > 0,
                      label: badgeCount('${counts[it.badge]}'),
                      backgroundColor: isUrgent(it.badge ?? '', counts) ? const Color(0xFFB42318) : t.colorScheme.primary,
                      child: MenuIcon(byPath[it.path]!.icon, path: it.path, size: 22, open: on, color: on ? t.colorScheme.onPrimaryContainer : t.colorScheme.onSurfaceVariant, label: it.label),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      }

      return ListView(key: const Key('sidebar'), padding: const EdgeInsets.symmetric(vertical: 8), children: [
        for (final g in [...m.main, if (m.foot.isNotEmpty) MenuGroup('Settings', m.foot)]) ...[
          if (g.name.isNotEmpty) const Divider(indent: 16, endIndent: 16, height: 12),
          for (final it in g.items) icon(it),
        ],
      ]);
    }

    // headings that open and close, when the pharmacy has them so: at first every one but Sell is folded
    Map<String, bool> shut;
    try {
      final saved = ref.watch(deviceValueProvider(navCollapsedKey)).value;
      shut = saved == null ? {for (final g in navGroups) if (g != 'Sell') g: true} : (jsonDecode(saved) as Map).map((k, v) => MapEntry('$k', v == true));
    } catch (_) {
      shut = const {};
    }
    // one heading open at a time; Pinned folds on its own
    void toggle(String g) {
      final opening = shut[g] ?? false;
      final next = g == 'Pinned' || !opening ? {...shut, g: !opening} : {for (final x in navGroups) x: x != g, 'Pinned': shut['Pinned'] ?? false};
      ref.read(deviceValueProvider(navCollapsedKey).notifier).set(jsonEncode(next));
    }

    Widget heading(String g, {required bool folds}) {
      if (!folds) return MenuHeading(title: g, folds: false);
      final closed = shut[g] ?? false;
      return Semantics(
        button: true,
        expanded: !closed,
        child: InkWell(key: ValueKey('nav-group-$g'), borderRadius: BorderRadius.circular(8), onTap: () => toggle(g), child: MenuHeading(title: g, shut: closed)),
      );
    }

    Widget entry(MenuItem it) => MenuEntry(
          key: ValueKey('nav-${it.path}'),
          path: it.path,
          icon: byPath[it.path]!.icon,
          label: it.label,
          selected: it.all.contains(location),
          count: fresh(it.badge) > 0 ? counts[it.badge]! : 0,
          countText: countText(it.badge ?? '', counts[it.badge] ?? 0, counts),
          urgent: isUrgent(it.badge ?? '', counts),
          countKey: ValueKey('count-${it.path}'),
          shortcut: keyFor(it.path),
          onTap: () => onGo(it.path),
        );

    // (the dashboard is always the first line: pinned, it would be there twice)
    final pinned = [for (final p in ref.watch(navPinsProvider)) if (p != '/') ?byPath[p]];
    final list = [
      if (pinned.isNotEmpty) ...[
        heading('Pinned', folds: true),
        for (final s in pinned)
          if (!(shut['Pinned'] ?? false) || s.path == location)
            MenuEntry(key: ValueKey('nav-pin-${s.path}'), path: s.path, icon: s.icon, label: s.label, selected: false, onTap: () => onGo(s.path)),
      ],
      for (final g in m.main) ...[
        if (g.name.isNotEmpty) heading(g.name, folds: m.folds),
        for (final it in g.items)
          // a folded heading still shows the page open now and any page with a number
          if (!m.folds || !(shut[g.name] ?? false) || it.all.contains(location) || fresh(it.badge) > 0) entry(it),
      ],
      if (m.short)
        MenuEntry(
          key: const Key('nav-more'),
          icon: all ? Icons.expand_less : Icons.expand_more,
          label: all ? 'Fewer pages' : 'More pages (${m.hidden})',
          selected: false,
          onTap: () => ref.read(deviceValueProvider(navAllKey).notifier).set(all ? null : '1'),
        ),
    ];
    final foot = [
      _ShiftLine(screens: screens, onGo: onGo),
      for (final it in m.foot) entry(it),
    ];
    return LayoutBuilder(
      key: const Key('sidebar'),
      builder: (context, box) {
        // a low window (a phone on its side) scrolls everything together, or the foot would leave no room for the pages
        final low = box.maxHeight < 440 * MediaQuery.textScalerOf(context).scale(1);
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [...list, if (low) ...foot]),
            ),
          ),
          if (!low)
            DecoratedBox(
              decoration: BoxDecoration(border: Border(top: BorderSide(color: t.dividerColor))),
              child: SafeArea(top: false, child: Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: foot))),
            ),
        ]);
      },
    );
  }
}

/// Whether this person's shift is open here, and since when (src/components/ShiftLine.tsx)
class _ShiftLine extends ConsumerWidget {
  const _ShiftLine({required this.screens, required this.onGo});
  final List<Screen> screens;
  final ValueChanged<String> onGo;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!screens.any((s) => s.path == '/shifts')) return const SizedBox();
    final me = ref.watch(sessionControllerProvider).value;
    final branch = ref.watch(pharmacyProvider).value?.branch ?? 'main';
    final open = me == null ? null : openShiftOf(ref.watch(tableProvider('shifts')).value ?? const [], me.userId, branch);
    final at = DateTime.tryParse(open?.openedAt ?? '')?.toLocal();
    final since = at == null ? '' : '${localDate(at) == today() ? '' : '${localDate(at)} '}${TimeOfDay.fromDateTime(at).format(context)}';
    return MenuEntry(
      key: const Key('shift-line'),
      icon: open == null ? Icons.schedule_outlined : Icons.schedule,
      label: open == null ? 'No shift open' : 'Shift open since $since',
      selected: false,
      onTap: () => onGo('/shifts'),
    );
  }
}

/// A group's heading in the menu: the fold arrow, or a plain name when the headings are always open.
class MenuHeading extends StatelessWidget {
  const MenuHeading({super.key, required this.title, this.shut = false, this.folds = true});
  final String title;
  final bool shut;
  /// opens and closes (with the small arrow); else a plain heading that is always open
  final bool folds;
  @override
  Widget build(BuildContext context) {
    final sc = sideColors(context);
    final dim = sc.text.withValues(alpha: .9);
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 14, 12, 6),
      child: Row(children: [
        if (folds) AnimatedRotation(
          turns: shut ? -0.25 : 0,
          duration: const Duration(milliseconds: 150),
          child: Icon(Icons.expand_more, size: 15, color: dim, semanticLabel: shut ? 'Show $title' : 'Hide $title'),
        ),
        if (folds) const SizedBox(width: 6),
        Flexible(child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: dim))),
        // 1.16.0 (the owner's clean-up): no page counts on the group titles; alert counts stay on the pages
        const Spacer(),
      ]),
    );
  }
}

/// One page in the menu (src/styles.css .sidebar nav a): 13.5 px, the page you are on lit in the brand colour with a bar
/// on its left, its count in amber and its shortcut key in a small key cap.
class MenuEntry extends StatelessWidget {
  const MenuEntry({super.key, required this.icon, required this.label, required this.selected, required this.onTap, this.count = 0, this.countText = '', this.urgent = false, this.countKey, this.shortcut = '', this.path = ''});
  final IconData icon;
  /// [path]: the page it opens, for its section's colour
  final String label, shortcut, path;
  final bool selected;
  final int count;
  /// what the number counts, in words; red only for what can't wait
  final String countText;
  final bool urgent;
  final Key? countKey;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final sc = sideColors(context);
    final touch = tokensOf(context).touch;
    final coded = path.isNotEmpty && Coded.meant(context) != null, pillOn = coded ? Colors.white : sc.pillOn;
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 2, 10, 2),
      child: Semantics(
        selected: selected,
        button: true,
        // the open page is a solid pill in the theme's bright colour
        child: Material(
          color: !selected ? Colors.transparent : coded ? Color(sectionColour(path)) : sc.pill,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(tokensOf(context).radius)),
          child: InkWell(
            borderRadius: BorderRadius.circular(tokensOf(context).radius),
            hoverColor: Colors.white.withValues(alpha: sc.dark ? .08 : .2),
            onTap: onTap,
            child: Stack(children: [
              SizedBox(
                height: touch ? 48 : 34,
                child: Row(children: [
                  SizedBox(width: coded ? 7 : 10),
                  MenuIcon(icon, path: path, size: 18, open: selected, color: selected ? pillOn : sc.text),
                  SizedBox(width: coded ? 8 : 11),
                  Expanded(
                    child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13.5, fontWeight: selected ? FontWeight.w700 : FontWeight.w500, color: selected ? pillOn : sc.text)),
                  ),
                  if (count > 0)
                    Container(
                      key: countKey,
                      margin: const EdgeInsets.only(left: 6),
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
                      decoration: BoxDecoration(color: urgent ? const Color(0xFFB42318) : const Color(0xFFF59E0B), borderRadius: BorderRadius.circular(99)),
                      child: Text('$count', semanticsLabel: countText, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: urgent ? Colors.white : const Color(0xFF1F1300))),
                    ),
                  if (shortcut.isNotEmpty)
                    Container(
                      margin: const EdgeInsets.only(left: 6),
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                      decoration: BoxDecoration(border: Border.all(color: (selected ? pillOn : sc.text).withValues(alpha: .28)), borderRadius: BorderRadius.circular(5)),
                      child: Text(shortcut, style: TextStyle(fontSize: 10, color: selected ? pillOn : sc.text)),
                    ),
                  const SizedBox(width: 8),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// A page's icon in the menu: on a small square of its section's colour (1.53), else the icon alone
class MenuIcon extends StatelessWidget {
  const MenuIcon(this.icon, {super.key, required this.path, required this.size, required this.color, this.open = false, this.label});
  final IconData icon;
  final String path;
  final double size;
  final Color color;
  final bool open;
  final String? label;
  @override
  Widget build(BuildContext context) {
    if (path.isEmpty || Coded.meant(context) == null) return Icon(icon, size: size, color: color, semanticLabel: label);
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: open && size < 20 ? Colors.white.withValues(alpha: .2) : Color(sectionColour(path)), borderRadius: BorderRadius.circular(6),
          border: Border.all(color: Colors.white.withValues(alpha: .18))),
      child: Icon(icon, size: size - 2, color: Colors.white, semanticLabel: label),
    );
  }
}
