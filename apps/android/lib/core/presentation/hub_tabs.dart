// Pages that share one menu entry, as tabs in one row at the top of the page (HubTabs in src/App.tsx; the rules are in
// core/rules/menu.dart). Money's three sets are a button at the start of the row; a page's other views follow its tab.
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../layout/layouts.dart';
import '../rules/js.dart' show Rec;
import '../rules/menu.dart';
import '../theme/meaning.dart';
import '../theme/themes.dart';
import 'nav.dart';
import 'nav_history.dart';

class HubTabs extends ConsumerStatefulWidget {
  const HubTabs({super.key, required this.location, required this.screens});
  final String location;
  final List<Screen> screens;
  @override
  ConsumerState<HubTabs> createState() => _HubTabsState();
}

class _HubTabsState extends ConsumerState<HubTabs> {
  final _open = GlobalKey();

  void _show() => WidgetsBinding.instance.addPostFrameCallback((_) {
        final c = _open.currentContext;
        if (c != null && mounted) Scrollable.ensureVisible(c, alignment: .5);
      });

  @override
  void initState() {
    super.initState();
    _show();
  }

  @override
  void didUpdateWidget(HubTabs old) {
    super.didUpdateWidget(old);
    if (old.location != widget.location) _show();
  }

  @override
  Widget build(BuildContext context) {
    final here = widget.location;
    final byPath = {for (final s in widget.screens) s.path: s};
    final hub = hubTabs(here, byPath.keys.toSet());
    if (hub == null) return const SizedBox();
    final t = Theme.of(context), cs = t.colorScheme;
    final k = Coded.meant(context), sec = sectionColour(here); // the open tab in its page's colour
    void go(String p) {
      if (p != here) ref.read(navHistoryProvider).go(GoRouter.of(context), p, how: NavMotion.fade);
    }

    Offset at = Offset.zero;
    Widget tab(String p, {required bool on, bool view = false, ValueChanged<Offset>? hold}) => Semantics(
          key: on ? _open : null,
          selected: on,
          button: true,
          child: InkWell(
            key: ValueKey('hub-$p'),
            onTap: () => go(p),
            // held down, or right-clicked: the menu there
            onTapDown: (d) => at = d.globalPosition,
            onLongPress: hold == null ? null : () => hold(at),
            onSecondaryTapUp: hold == null ? null : (d) => hold(d.globalPosition),
            child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              padding: EdgeInsets.symmetric(horizontal: view ? 8 : 12),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(width: 3, color: !on ? Colors.transparent : k == null ? cs.primary : Color(sec)))),
              alignment: Alignment.center,
              child: Text(byPath[p]!.label, style: (view ? t.textTheme.bodyMedium : t.textTheme.titleSmall)?.copyWith(
                  color: !on ? cs.onSurfaceVariant : k == null ? cs.onSurface : Color(k.words(sec, .52)), fontWeight: on ? FontWeight.w700 : FontWeight.w500)),
            ),
          ),
        );

    // the tabs in this person's order, without those they hid: hold a tab for the menu (useTabOrder in src/tablekit.tsx)
    final open = hub.tabs.where((p) => p == hub.under).firstOrNull ?? here;
    final id = 'hub:${hub.set >= 0 ? hub.sets[hub.set].$1 : hub.name}', saved = ref.watch(layoutProvider(('tabs', id)));
    final tabs = orderedTabs(saved, hub.tabs, open);
    void arrange(Rec v) => unawaited(ref.read(layoutsProvider.notifier).change('tabs', id, v));
    Future<void> menu(String p, Offset at) async {
      final i = tabs.shown.indexOf(p), size = MediaQuery.sizeOf(context), label = byPath[p]!.label;
      void to(int by) => arrange({...saved, 'order': moved([...tabs.shown, ...hub.tabs.where((k) => !tabs.shown.contains(k))], p, tabs.shown[i + by])});
      final hidden = [for (final x in (saved['hidden'] as List?) ?? const []) '$x'];
      final pick = await showMenu<VoidCallback>(context: context, position: RelativeRect.fromLTRB(at.dx, at.dy, size.width - at.dx, size.height - at.dy), items: [
        PopupMenuItem(value: () => to(-1), enabled: i > 0, child: const Text('Move left')),
        PopupMenuItem(value: () => to(1), enabled: i < tabs.shown.length - 1, child: const Text('Move right')),
        PopupMenuItem(value: () => arrange({...saved, 'hidden': [...hidden, p]}), enabled: p != open && tabs.shown.length > 1, child: Text('Hide $label')),
        if (tabs.hidden > 0) PopupMenuItem(value: () => arrange({...saved, 'hidden': <String>[]}), child: Text('Show hidden tabs (${tabs.hidden})')),
        PopupMenuItem(value: () => arrange(const {}), enabled: tabs.changed, child: const Text('Standard order')),
      ]);
      pick?.call();
    }

    final row = <Widget>[
      if (hub.set >= 0)
        PopupMenuButton<String>(
          key: const Key('hub-sets'),
          tooltip: 'Other money pages',
          onSelected: go,
          itemBuilder: (_) => [for (final (name, pages) in hub.sets) PopupMenuItem(key: ValueKey('hub-set-$name'), value: pages.contains(here) ? here : pages.first, child: Text(name))],
          child: Padding(
            padding: const EdgeInsets.only(right: 8),
            child: Container(
              height: 40,
              padding: const EdgeInsets.only(left: 12, right: 6),
              decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(tokensOf(context).radius)),
              child: Row(children: [Text(hub.sets[hub.set].$1, style: t.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)), const Icon(Icons.arrow_drop_down)]),
            ),
          ),
        ),
      for (final p in tabs.shown) ...[
        tab(p, hold: (at) => menu(p, at), on: p == here || (p == hub.under && (p == '/inventory' || !byPath.containsKey(here)))),
        // (Medicines has its own switch between its three views: medicine_views.dart)
        if (p == hub.under && p != '/inventory')
          for (final e in viewOf.entries)
            if (e.value == p && byPath.containsKey(e.key)) tab(e.key, on: e.key == here, view: true),
      ],
    ];
    return DecoratedBox(
      decoration: BoxDecoration(color: cs.surface, border: Border(bottom: BorderSide(color: t.dividerColor))),
      child: SizedBox(
        width: double.infinity,
        child: SingleChildScrollView(
          key: const Key('hub-tabs'),
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Row(children: row),
        ),
      ),
    );
  }
}
