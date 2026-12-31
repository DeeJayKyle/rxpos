// 1.18.0 (the owner's choice, iPhone-style; as the web app's ControlCentre.jsx and AppLibrary.jsx):
//   Control Centre  the device's quick switches in one panel from the top bar: dark mode, the gradient, Dynamic Island,
//                   sheets, sync and the App Library
//   App Library     every page this person may open as app icons in folders by menu group, with a search A to Z
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/sync_status/application/sync_controller.dart';
import '../data/pharmacy_providers.dart';
import '../theme/behaviour.dart';
import '../theme/theme_choice.dart';
import '../theme/themes.dart';
import 'app_dialog.dart';
import 'nav.dart';
import 'theme_menu.dart';

class ControlCentreButton extends ConsumerWidget {
  const ControlCentreButton({super.key, required this.screens});
  final List<Screen> screens;
  @override
  Widget build(BuildContext context, WidgetRef ref) => IconButton(
        key: const Key('control-centre'),
        tooltip: 'Control Centre',
        icon: const Icon(Icons.tune),
        onPressed: () => showAppDialog<void>(context: context, builder: (_) => ControlCentre(screens: screens)),
      );
}

class ControlCentre extends ConsumerWidget {
  const ControlCentre({super.key, required this.screens});
  final List<Screen> screens;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context);
    final look = ref.watch(lookProvider).value ?? const Look();
    final b = ref.watch(behaviourProvider);
    final ctl = ref.read(lookProvider.notifier);
    final dark = paletteById(look.theme).dark;
    final branding = ref.watch(brandingProvider);
    const grads = ['off', 'soft', 'bold'];
    void close() => Navigator.of(context).pop();
    Widget tile(String key, IconData icon, String label, {bool on = false, String? sub, required VoidCallback onTap, bool big = false, bool ink = false}) {
      final bg = on ? t.colorScheme.primary : ink ? t.colorScheme.onSurface : t.colorScheme.surfaceContainerHighest;
      final fg = on ? t.colorScheme.onPrimary : ink ? t.colorScheme.surface : t.colorScheme.onSurface;
      return Semantics(
        button: true,
        toggled: big || on ? on : null,
        child: Material(
          color: bg,
          borderRadius: BorderRadius.circular(18),
          child: InkWell(
            key: Key('cc-$key'),
            borderRadius: BorderRadius.circular(18),
            onTap: onTap,
            child: Padding(
              padding: big ? const EdgeInsets.symmetric(horizontal: 12, vertical: 6) : const EdgeInsets.all(8),
              child: big
                  ? Row(children: [
                      Icon(icon, color: fg),
                      const SizedBox(width: 10),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                        Text(label, style: t.textTheme.labelLarge?.copyWith(color: fg, fontWeight: FontWeight.w700)),
                        if (sub != null) Text(sub, style: t.textTheme.bodySmall?.copyWith(color: fg)),
                      ])),
                    ])
                  : Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(icon, color: fg, size: 22),
                      const SizedBox(height: 6),
                      Text(label, textAlign: TextAlign.center, maxLines: 2, style: t.textTheme.labelSmall?.copyWith(color: fg)),
                    ]),
            ),
          ),
        ),
      );
    }

    return Dialog(
      key: const Key('control-centre-panel'),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(26)),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 380),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 14),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(child: Text('Control Centre', style: t.textTheme.titleMedium)),
              if (MediaQuery.sizeOf(context).width < 600) const ThemeMenuButton(), // on wider screens it is in the top bar
              IconButton(tooltip: 'Close', onPressed: close, icon: const Icon(Icons.close)),
            ]),
            Row(children: [
              Expanded(child: SizedBox(height: 72, child: tile('dark', dark ? Icons.dark_mode : Icons.light_mode_outlined, 'Dark mode', sub: dark ? 'On' : 'Off', on: dark, big: true,
                  onTap: () => ctl.base(!dark, allowedPalettes(branding), preferred: '${branding?['defaultTheme'] ?? ''}')))),
              const SizedBox(width: 10),
              Expanded(child: SizedBox(height: 72, child: tile('gradient', Icons.gradient, 'Gradient', sub: '${look.gradient[0].toUpperCase()}${look.gradient.substring(1)}', on: look.gradient != 'off', big: true,
                  onTap: () => ctl.change((l) => l.copyWith(gradient: grads[(grads.indexOf(l.gradient) + 1) % grads.length]))))),
            ]),
            const SizedBox(height: 10),
            GridView.count(
              crossAxisCount: 4,
              shrinkWrap: true,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: .8,
              physics: const NeverScrollableScrollPhysics(),
              children: [
                tile('sheets', Icons.view_agenda_outlined, 'Sheets & gestures', on: b.sheets, onTap: () => updateBehaviour(ref, (x) => x.copyWith(sheets: !x.sheets))),
                tile('island', Icons.sms_outlined, 'Dynamic Island', on: b.island, onTap: () => updateBehaviour(ref, (x) => x.copyWith(island: !x.island))),
                tile('home', Icons.widgets_outlined, 'Home screen', on: b.home, onTap: () => updateBehaviour(ref, (x) => x.copyWith(home: !x.home))),
                tile('sync', Icons.sync, 'Sync now', onTap: () {
                  close();
                  ref.read(syncControllerProvider.notifier).runNow();
                }),
                if (b.library)
                  tile('library', Icons.apps, 'App Library', onTap: () {
                  close();
                  showAppDialog<void>(context: context, builder: (_) => AppLibrary(screens: screens));
                }),
              ],
            ),
          ]),
        ),
      ),
    );
  }
}

/// Every page as app icons in folders by menu group, with a search that lists pages A to Z.
class AppLibrary extends StatefulWidget {
  const AppLibrary({super.key, required this.screens});
  final List<Screen> screens;
  @override
  State<AppLibrary> createState() => _AppLibraryState();
}

class _AppLibraryState extends State<AppLibrary> {
  String _q = '';
  String _open = '';

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    void go(Screen s) {
      Navigator.of(context).pop();
      context.go(s.path);
    }

    Widget app(Screen s, {bool big = true}) => InkWell(
          key: ValueKey('lib-${s.path}'),
          borderRadius: BorderRadius.circular(14),
          onTap: () => go(s),
          child: Padding(
            padding: const EdgeInsets.all(4),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Container(
                width: big ? 52 : 34,
                height: big ? 52 : 34,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(big ? 14 : 9),
                  gradient: LinearGradient(colors: [t.colorScheme.primary, t.colorScheme.secondary], begin: Alignment.topLeft, end: Alignment.bottomRight),
                ),
                child: Icon(s.icon, color: t.colorScheme.onPrimary, size: big ? 24 : 18),
              ),
              const SizedBox(height: 4),
              Text(s.label, maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: t.textTheme.labelSmall),
            ]),
          ),
        );
    final q = _q.trim().toLowerCase();
    final found = q.isEmpty ? null : (widget.screens.where((s) => s.label.toLowerCase().contains(q)).toList()..sort((a, b) => a.label.compareTo(b.label)));
    final groups = [for (final g in ['Home', ...navGroups.skip(1)]) if (widget.screens.any((s) => (s.group.isEmpty ? 'Home' : s.group) == g)) g];
    List<Screen> of(String g) => widget.screens.where((s) => (s.group.isEmpty ? 'Home' : s.group) == g).toList();
    return Dialog(
      key: const Key('app-library'),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: 820, maxHeight: MediaQuery.sizeOf(context).height * .88),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Row(children: [
              Expanded(
                child: TextField(
                  key: const Key('lib-search'),
                  decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'App Library', isDense: true),
                  onChanged: (v) => setState(() => _q = v),
                ),
              ),
              IconButton(tooltip: 'Close', onPressed: () => Navigator.of(context).pop(), icon: const Icon(Icons.close)),
            ]),
            const SizedBox(height: 12),
            Flexible(
              child: found != null
                  ? ListView(shrinkWrap: true, children: [
                      for (final s in found) ListTile(key: ValueKey('lib-row-${s.path}'), leading: Icon(s.icon), title: Text(s.label), subtitle: Text(s.group.isEmpty ? 'Home' : s.group), onTap: () => go(s)),
                      if (found.isEmpty) Padding(padding: const EdgeInsets.all(12), child: Text('No page called “${_q.trim()}”', style: t.textTheme.bodySmall)),
                    ])
                  : _open.isNotEmpty
                      ? ListView(shrinkWrap: true, children: [
                          Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _open = ''), icon: const Icon(Icons.chevron_left), label: const Text('All folders'))),
                          Text(_open, style: t.textTheme.titleMedium),
                          const SizedBox(height: 8),
                          Wrap(spacing: 8, runSpacing: 8, children: [for (final s in of(_open)) SizedBox(width: 92, child: app(s))]),
                        ])
                      : GridView.extent(
                          shrinkWrap: true,
                          maxCrossAxisExtent: 200,
                          mainAxisSpacing: 12,
                          crossAxisSpacing: 12,
                          childAspectRatio: .86,
                          children: [
                            for (final g in groups)
                              Card(
                                key: ValueKey('lib-folder-$g'),
                                margin: EdgeInsets.zero,
                                child: Padding(
                                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
                                  child: Column(children: [
                                    Expanded(
                                      child: GridView.count(crossAxisCount: 2, physics: const NeverScrollableScrollPhysics(), childAspectRatio: .9, children: [
                                        for (final s in of(g).take(of(g).length > 4 ? 3 : 4)) app(s, big: false),
                                        if (of(g).length > 4)
                                          InkWell(
                                            key: ValueKey('lib-more-$g'),
                                            borderRadius: BorderRadius.circular(12),
                                            onTap: () => setState(() => _open = g),
                                            child: Center(child: Wrap(spacing: 2, runSpacing: 2, children: [for (final s in of(g).skip(3).take(4)) Icon(s.icon, size: 14, color: t.colorScheme.tertiary)])),
                                          ),
                                      ]),
                                    ),
                                    TextButton(onPressed: () => setState(() => _open = g), child: Text(g, style: t.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w700))),
                                  ]),
                                ),
                              ),
                          ],
                        ),
            ),
          ]),
        ),
      ),
    );
  }
}
