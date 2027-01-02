import 'pharmacy_logo.dart' show PharmacyLogo;
import 'dart:ui' show ImageFilter;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/rendering.dart' show OverflowBoxFit;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/branches/presentation/working_branch.dart';
import '../../features/auth/presentation/idle_sign_out_guard.dart';
import '../../features/auth/application/session_controller.dart';
import '../../features/auth/presentation/account_menu.dart';
import '../../features/auth/presentation/person_guard.dart';
import '../network/cloud_api.dart' show personGuard;
import '../../features/alerts/application/alerts_provider.dart';
import '../../features/alerts/presentation/notification_bell.dart';
import '../data/device_settings.dart';
import '../layout/layouts.dart';
import '../data/pharmacy_providers.dart';
import '../crash/crash_reports.dart';
import '../crash/crash_screen.dart';
import '../../features/sync_status/application/sync_controller.dart';
import '../../features/engage/application/popups.dart';
import '../../features/engage/presentation/spotlight.dart';
import '../../features/engage/presentation/watchers.dart';
import 'backdrop.dart';
import 'edge_swipe.dart';
import 'hardware_hud.dart';
import 'keymap.dart';
import 'keys_host.dart';
import 'menu_finder.dart';
import 'nav.dart';
import 'nav_history.dart';
import 'hub_tabs.dart';
import 'screens.dart';
import 'side_menu.dart';
import '../speed/speed_log.dart';
import '../rules/landing.dart';
import '../rules/menu.dart';
import '../rules/seen.dart';
import '../../features/sales_pos/application/efris_queue.dart';
import '../../features/shifts/presentation/shift_dialogs.dart' show NextShiftNotes;
import '../../features/shifts/presentation/shift_prompts.dart' show ShiftOnSignIn;
import 'page_menu.dart' show PageOptions;
import 'theme_menu.dart';
import '../theme/behaviour.dart';
import '../theme/themes.dart';
import '../../features/settings/presentation/plan_card.dart' show PlanNotice;
import 'top_bar.dart';
import '../update/update_pill.dart';
import 'control_centre.dart';
import '../../theme/rxpos_theme.dart' show WindowClass, windowClass;
import 'widgets.dart' show badgeCount;
import 'widgets.dart' show pageSearches;
import '../../features/search/presentation/search_window.dart' show openSearch;

/// The frame around every screen: the side menu on tablets, a drawer on phones; the pharmacy, who is signed in, the sync status, the Premium UI
/// switch; the shortcut keys (F2 retail, F3 wholesale, F4 Add Stock, F6 Sales History, F7 Inventory).
class AppShell extends ConsumerWidget {
  const AppShell({super.key, required this.location, required this.child});

  final String location;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(layoutSyncProvider); // tables and tabs as this person arranged them, on every device
    speedLog
      ..started()
      ..shown(location);
    ref.read(crashReportsProvider).page = location.split('?').first; // never the query (receipt numbers, ids)
    // audit P2-7: a borrowed sign-in confirms with its own password before a personal cloud call (person_guard.dart)
    personGuard = () => confirmPersonIfBorrowed(context, ref);
    ref.listen(efrisQueueProvider, (_, _) {}); // URA EFRIS: kept working while someone is signed in
    final session = ref.watch(sessionControllerProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final pharmacy = ref.watch(pharmacyProvider).value;
    final features = pharmacy == null ? const {'cashierDesk': false, 'homeDeliveries': false} : menuFeatures(pharmacy.features, pharmacy.settings.raw, pharmacy.branch);
    final visible = screens.where((s) => s.allowed(can, features)).toList();
    final size = windowClass(context);
    final wide = size == WindowClass.expanded;
    // portrait tablets (600-900 dp): a rail of icons at the side in place of the phone's bottom bar
    final medium = size == WindowClass.medium;
    final aurora = auroraOn(context);
    // the sidebar folds down to a rail of icons (kept on this device)
    final rail = wide && ref.watch(deviceValueProvider(navRailKey)).value == '1';
    void toggleRail() => ref.read(deviceValueProvider(navRailKey).notifier).set(rail ? null : '1');
    final nav = SideMenu(screens: visible, location: location, rail: rail, onGo: (p) {
      if (!wide) Navigator.of(context).maybePop();
      context.go(p);
    });
    final history = ref.read(navHistoryProvider);
    final home = location == '/';
    // Back: to the previous page of this session (or the dashboard); on every page but the dashboard
    void back([double from = 0]) => history.back(GoRouter.of(context), from: from);
    final backButton = IconButton(
      key: const Key('nav-back'),
      tooltip: 'Back',
      onPressed: back,
      icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
    );
    final glassBar = Theme.of(context).appBarTheme.backgroundColor ?? Theme.of(context).colorScheme.surface;
    final bar = AppBar(
      // the pharmacy, then where you are (group › page) with the page's pin and the ? sheet; the title area shrinks first
      title: wide
          // wide screens (as the React app): the search box, then where you are; the pharmacy is at the top of the menu
          ? Row(children: [
              Flexible(flex: 2, child: _SearchBox(onTap: () => openSearch(context, visible))),
              const SizedBox(width: 16),
              Flexible(flex: 3, child: _Crumbs(screens: visible, location: location)),
            ])
          : Row(children: [
        Expanded(child: _PageName(name: screens.where((x) => x.path == location).firstOrNull?.label ?? 'RxPOS', pharmacy: session?.pharmacy ?? '')),
      ]),
      // phones: Back on the left (the menu is the More tab at the bottom); the sidebar's own button on wide screens
      automaticallyImplyLeading: false,
      titleSpacing: (wide || home) ? 16 : null,
      leading: home ? null : backButton,
      // frosted glass: the bar lets the page's colours through, blurred, under a hairline
      backgroundColor: glassBar.withValues(alpha: glassBar.a * .82),
      flexibleSpace: ClipRect(child: BackdropFilter(filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18), child: const SizedBox.expand())),
      actions: [
        if (!wide)
          IconButton(key: const Key('search-trigger'), tooltip: 'Search or ask AI (Ctrl+K)', onPressed: () => openSearch(context, visible), icon: const Icon(Icons.search)),
        if (wide) const BranchPill(),
        const SizedBox(width: 6),
        ClockPill(compact: !wide, date: MediaQuery.sizeOf(context).width >= 1280),
        const UpdatePill(),
        const NotificationBell(),
        // 1.16.0 (the owner's clean-up): no Premium UI switch; Navy Teal is one of the themes in the theme menu
        // 1.18.0: Control Centre (the device's quick switches, the App Library)
        if (ref.watch(behaviourProvider).cc) ControlCentreButton(screens: visible),
        // phones: the themes are in Control Centre, so the page's name keeps its room
        if (MediaQuery.sizeOf(context).width >= 600) const ThemeMenuButton(),
        // the signed-in person: top right beside the theme, a drop-down (the owner's request, 17 Nov 2026)
        if (session != null) AccountMenu(session: session, showName: false, card: wide),
        const SizedBox(width: 8),
      ],
    );
    final body0 = Stack(children: [
      // the Hardware Diagnostic HUD design: a status bar (printer, scanner, connection, alerts) over every page
      Column(children: [
        if (tokensOf(context).hud) const HardwareHud(),
        const PlanNotice(),
        const OfflineBanner(),
        const RefusedNotice(),
        HubTabs(location: location, screens: visible),
        // a finger from the screen's left edge pulls the page back (not on the dashboard, where it opens the menu)
        Expanded(child: EdgeSwipeBack(enabled: !wide && !home, onBack: (f) => history.back(GoRouter.of(context), from: f), child: CrashGuard(location: location, child: ShiftOnSignIn(child: NextShiftNotes(child: PageOptions(location: location, screens: visible, child: child)))))),
      ]),
      const BranchQuestion(),
      const FirstDownload(),
      const HistoryLoading(),
      PopupHost(location: location),
      EngageWatchers(location: location),
    ]);
    final body = body0;
    return IdleSignOutGuard(location: location, child: CallbackShortcuts(
      bindings: {
        // the page keys, Ctrl+K, ?, back / forward and pin are the keyboard map's (keys_host.dart), changeable per device
        if (wide) const SingleActivator(LogicalKeyboardKey.keyB, control: true): toggleRail,
        // F5 / Ctrl+R: send and fetch now (the page updates in place); Ctrl+Shift+R reloads the whole app
        const SingleActivator(LogicalKeyboardKey.f5): () => refreshNow(context, ref),
        const SingleActivator(LogicalKeyboardKey.keyR, control: true): () => refreshNow(context, ref),
        const SingleActivator(LogicalKeyboardKey.keyR, control: true, shift: true): () => ref.read(appCrashProvider.notifier).reload(),
      },
      // the idle screen covers the whole window
      child: KeysHost(
        location: location,
        screens: visible,
        onPalette: () => openSearch(context, visible),
        child: Spotlight(
        onTill: location.startsWith('/pos'),
        child: AuroraBackground(
          // on a phone's till a message sits above the sale bar, on a wide screen in the middle: never over Charge
          child: Theme(
          data: wide ? _inTheMiddle(context) : location.startsWith('/pos') ? _aboveSaleBar(context) : Theme.of(context),
          child: Scaffold(
          backgroundColor: aurora ? Colors.transparent : null,
          appBar: wide ? null : bar,
          drawer: wide ? null : Drawer(child: _SidebarSurface(aurora: aurora, header: SafeArea(bottom: false, child: _SideHeader(pharmacy: session?.pharmacy ?? '', rail: false)),
              child: MenuFinder(screens: visible, onBar: medium || !visible.any((s) => s.path == '/appearance') ? null : () {
                Navigator.of(context).maybePop();
                context.go('/appearance?bar=1');
              }, child: nav, onGo: (p) {
                Navigator.of(context).maybePop();
                context.go(p);
              }))),
          // the left edge swipes back on the other pages; on the dashboard it opens the menu
          drawerEnableOpenDragGesture: home,
          // phones and tablets: the main pages at the thumb (Home · Stock · Sell · Sales · More), on every page
          bottomNavigationBar: wide || medium ? null : TabBarBottom(screens: visible, location: location),
          body: Builder(
            // Android's back button: closes the menu or what is open on the page, else goes back a page; the app is
            // left only from the dashboard
            builder: (ctx) => BackButtonListener(onBackButtonPressed: () async => _systemBack(ctx, home: home, back: () => history.back(GoRouter.of(ctx))), child: wide
              ? Row(children: [
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 200),
                    curve: Curves.easeOutCubic,
                    width: rail ? 72 : 236,
                    child: _SidebarSurface(
                      aurora: aurora,
                      // at the width the menu is going to, so that nothing is squeezed while it slides
                      header: _AtWidth(rail ? 72 : 236, tall: false, child: _SideHeader(pharmacy: session?.pharmacy ?? '', rail: rail, onToggle: toggleRail)),
                      child: _AtWidth(rail ? 72 : 236, child: nav),
                    ),
                  ),
                  // the top bar over the page only, beside the full-height menu (src/styles.css .main > .topbar)
                  Expanded(child: Column(children: [SizedBox(height: bar.preferredSize.height, child: bar), Expanded(child: body)])),
                ])
              : medium
              ? Row(children: [
                  SizedBox(
                    width: 72,
                    child: _SidebarSurface(
                      aurora: aurora,
                      // the menu button opens the full menu (pins, groups) in the drawer
                      header: _SideHeader(pharmacy: session?.pharmacy ?? '', rail: true, onToggle: () => Scaffold.of(ctx).openDrawer()),
                      child: SideMenu(screens: visible, location: location, rail: true, onGo: (p) => context.go(p)),
                    ),
                  ),
                  Expanded(child: body),
                ])
              : body),
          ),
          )),
        ),
      ),
      ),
    ));
  }
}

/// A phone's top bar: the page's whole name, on two lines when it is long, and under it the branch (press it to work at
/// another one) or, with one branch, the pharmacy (1.61).
class _PageName extends ConsumerWidget {
  const _PageName({required this.name, required this.pharmacy});
  final String name, pharmacy;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context), branches = ref.watch(tableProvider('branches')).value ?? const [];
    final branch = branches.length < 2 ? null : branches.where((b) => b['id'] == ref.watch(deviceBranchProvider).value).firstOrNull?['name'];
    final change = branch != null && ref.watch(myBranchesProvider).length > 1;
    final quiet = t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant, height: 1.15);
    final under = Row(mainAxisSize: MainAxisSize.min, children: [
      Flexible(child: Text('${branch ?? (pharmacy.isEmpty ? 'RxPOS' : pharmacy)}', key: const Key('appbar-pharmacy'), maxLines: 1, overflow: TextOverflow.ellipsis, style: quiet)),
      if (change) Icon(Icons.arrow_drop_down, size: 16, color: t.colorScheme.onSurfaceVariant),
    ]);
    final title = t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, height: 1.1);
    final all = ConstrainedBox(constraints: const BoxConstraints(maxHeight: kToolbarHeight - 4), child: LayoutBuilder(builder: (context, box) {
      final one = TextPainter(text: TextSpan(text: name, style: title), textDirection: TextDirection.ltr, textScaler: MediaQuery.textScalerOf(context), maxLines: 1)..layout();
      final long = one.width > box.maxWidth;
      one.dispose();
      // never cut: a long name takes two smaller lines, and with very large text the whole is drawn to fit
      return FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: SizedBox(
          width: box.maxWidth,
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, key: const Key('appbar-page'), softWrap: true, overflow: TextOverflow.visible, style: long ? title?.copyWith(fontSize: (title.fontSize ?? 16) * .86, height: 1) : title),
            under,
          ]),
        ),
      );
    }));
    return !change
        ? all
        : Tooltip(
            message: 'The branch you are working at: tap to change',
            child: InkWell(key: const Key('appbar-branch'), borderRadius: BorderRadius.circular(8), onTap: () => chooseBranch(context), child: SizedBox(height: kToolbarHeight, child: Align(alignment: Alignment.centerLeft, child: all))),
          );
  }
}

/// Lays [child] out [width] wide whatever the space is now, from the left; what doesn't fit yet is cut off.
class _AtWidth extends StatelessWidget {
  const _AtWidth(this.width, {required this.child, this.tall = true});
  final double width;
  final bool tall;
  final Widget child;
  @override
  Widget build(BuildContext context) => ClipRect(
        child: OverflowBox(
          alignment: AlignmentDirectional.topStart,
          fit: tall ? OverflowBoxFit.max : OverflowBoxFit.deferToChild,
          minWidth: width,
          maxWidth: width,
          child: child,
        ),
      );
}

/// F5: sync now and say how it went (src/refresh.jsx).
Future<void> refreshNow(BuildContext context, WidgetRef ref) async {
  final messenger = ScaffoldMessenger.of(context);
  final r = await ref.read(syncControllerProvider.notifier).runNow();
  final text = switch (r.state) {
    SyncState.signedOut => 'This device is not linked to the cloud',
    SyncState.offline => 'Offline: your work is saved and goes up when the internet is back',
    SyncState.needsAttention || SyncState.signInAgain => r.error ?? 'Could not reach the cloud',
    _ => r.pending > 0 ? 'Up to date · ${r.pending} still waiting' : 'Up to date',
  };
  messenger.showSnackBar(SnackBar(content: Text(text)));
}

/// Android's back button: whatever is open closes first (the menu, a sheet or menu on the page; a dialog is closed by
/// the router), then back a page; on the dashboard it is not handled, so the app is left.
bool _systemBack(BuildContext context, {required bool home, required bool Function() back}) {
  final route = ModalRoute.of(context);
  if (route != null && !route.isCurrent) return false; // a dialog on top: the router closes it
  final scaffold = Scaffold.maybeOf(context);
  if (scaffold != null && (scaffold.isDrawerOpen || scaffold.isEndDrawerOpen)) {
    scaffold.closeDrawer();
    scaffold.closeEndDrawer();
    return true;
  }
  final pages = shellNavigatorKey.currentState;
  if (pages != null && pages.canPop()) {
    pages.maybePop();
    return true;
  }
  if (home) return false;
  return back();
}

/// The phone's tab bar, on every page: Home, Stock, Sell, Sales (or, for a role without some of them, Clients, Rx or
/// Shift: only pages this person may open) and More (the menu with
/// every page). Frosted glass with a hairline on top, the icons and their names always shown (iOS).
class TabBarBottom extends ConsumerWidget {
  const TabBarBottom({super.key, required this.screens, required this.location});
  final List<Screen> screens;
  final String location;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context);
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final bar = chosenTabs(ref.watch(layoutsProvider).value?.bar ?? const [], can.contains, (p) => screens.any((s) => s.path == p));
    (String, String, IconData, IconData) tab(String p) => (p, p == '/pos' ? 'Sell' : barPages.firstWhere((b) => b.$1 == p).$2, barIcons[p]!.$1, barIcons[p]!.$2);
    final tabs = [for (final p in [...bar.left, if (bar.sell) '/pos', ...bar.right]) tab(p)];
    // the buttons say how many things need attention; More has whatever has no button of its own
    final counts = ref.watch(navCountsProvider), seen = seenOf(ref.watch(deviceValueProvider(navSeenKey)).value);
    final sums = barBadges([...bar.left, ...bar.right], [for (final e in menuBadges.entries) if (screens.any((s) => s.path == e.key)) e.value]);
    ({int n, bool urgent, String words}) badge(String p) {
      final list = (sums[p] ?? const <String>[]).where((b) => unreadCount(counts[b] ?? 0, seen[b]) > 0).toList();
      return (n: list.fold(0, (a, b) => a + (counts[b] ?? 0)), urgent: list.any((b) => isUrgent(b, counts)), words: list.map((b) => countText(b, counts[b] ?? 0, counts)).join(', '));
    }
    final glass = t.appBarTheme.backgroundColor ?? t.colorScheme.surface;
    final on = t.colorScheme.tertiary, off = t.colorScheme.onSurfaceVariant;
    Widget item({required Key key, required String label, required String tip, required IconData icon, required bool selected, required VoidCallback onTap, required ({int n, bool urgent, String words}) count}) => Expanded(
          child: Semantics(
            button: true,
            selected: selected,
            label: count.n == 0 ? label : '$label, ${count.words}',
            excludeSemantics: true,
            child: Tooltip(
              message: tip,
              child: InkResponse(
                key: key,
                onTap: onTap,
                containedInkWell: true,
                highlightShape: BoxShape.rectangle,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 50),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, children: [
                    AnimatedScale(
                      scale: selected ? 1.08 : 1,
                      duration: const Duration(milliseconds: 180),
                      curve: Curves.easeOutBack,
                      child: Badge(
                        isLabelVisible: count.n > 0,
                        label: badgeCount(count.n > 99 ? '99+' : '${count.n}'),
                        backgroundColor: count.urgent ? t.colorScheme.error : const Color(0xFFF59E0B),
                        textColor: count.urgent ? t.colorScheme.onError : const Color(0xFF1F1300),
                        child: Icon(icon, size: 24, color: selected ? on : off),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(label, maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: t.textTheme.labelSmall?.copyWith(fontSize: 11, color: selected ? on : off, fontWeight: selected ? FontWeight.w700 : FontWeight.w500)),
                  ]),
                ),
              ),
            ),
          ),
        );
    // the page's own button, else the button of the entry it shares (menu.dart hubs)
    final selectedTab = tabs.where((x) => x.$1 == location || (x.$1 == '/pos' && location.startsWith('/pos'))).firstOrNull ??
        tabs.where((x) => hubOf(x.$1)?.$2.contains(location) ?? false).firstOrNull;
    return MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.3, // the tab names stay on one line under large text, as iOS does
      // a floating pill above the page (the owner's design references), frosted, with a soft shadow
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
          child: DecoratedBox(
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(32), boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .18), blurRadius: 24, offset: const Offset(0, 10))]),
            child: ClipRRect(
            borderRadius: BorderRadius.circular(32),
            child: DecoratedBox(
            key: const Key('bottom-nav'),
            decoration: BoxDecoration(
              color: Color.alphaBlend(glass, t.colorScheme.surface), // solid (1.61): the page doesn't show through
              borderRadius: BorderRadius.circular(32),
              border: Border.all(color: t.dividerColor.withValues(alpha: .7), width: .5),
            ),
            child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                child: Row(children: [
                  for (final x in tabs)
                    item(
                      key: ValueKey('tab-${x.$1}'),
                      label: x.$2,
                      tip: screens.firstWhere((s) => s.path == x.$1).label,
                      icon: x == selectedTab ? x.$4 : x.$3,
                      selected: x == selectedTab,
                      count: badge(x.$1),
                      onTap: () {
                        if (location == x.$1) return;
                        ref.read(navHistoryProvider).go(GoRouter.of(context), x.$1, how: NavMotion.fade);
                      },
                    ),
                  item(
                    key: const Key('tab-more'),
                    label: 'More',
                    tip: 'Open navigation menu',
                    icon: Icons.menu_rounded,
                    selected: false,
                    count: badge('more'),
                    // the full menu (the "All pages" sheet was taken out, the owner's choice 2026-11-20)
                    onTap: () => Scaffold.of(context).openDrawer(),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
        ),
    );
  }
}

/// The menu's colours where the menu is: the theme's (React's navy menu), or a design's own deep colour.
SideColors sideColors(BuildContext context) {
  final fill = tokensOf(context).sidebarFill;
  final t = Theme.of(context);
  if (fill.isNotEmpty) return SideColors(top: fill.first, bottom: fill.last, text: Colors.white.withValues(alpha: .80), active: Colors.white, dark: true);
  return t.extension<SideColors>() ??
      SideColors(top: t.colorScheme.surfaceContainerLow, bottom: t.colorScheme.surfaceContainerLow, text: t.colorScheme.onSurfaceVariant, active: t.colorScheme.primary, dark: false);
}

/// The sidebar's panel (src/styles.css .sidebar): the palette's menu colours top to bottom, its text colour on them, and
/// the brand header and the signed-in person's card as the React app has them.
class _SidebarSurface extends StatelessWidget {
  const _SidebarSurface({required this.child, required this.aurora, this.header});
  final Widget child;
  final bool aurora;
  final Widget? header;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final sc = sideColors(context);
    final on = sc.dark ? Colors.white : t.colorScheme.onSurface;
    final cs = t.colorScheme.copyWith(
      onSurface: on, onSurfaceVariant: sc.text, primary: sc.active,
      primaryContainer: sc.active.withValues(alpha: .16), onPrimaryContainer: on,
    );
    return DecoratedBox(
      decoration: BoxDecoration(gradient: LinearGradient(colors: [sc.top, sc.bottom], begin: Alignment.topCenter, end: Alignment.bottomCenter)),
      child: Theme(
        data: t.copyWith(
          colorScheme: cs,
          dividerColor: on.withValues(alpha: .10),
          dividerTheme: t.dividerTheme.copyWith(color: on.withValues(alpha: .10)),
          textTheme: t.textTheme.apply(bodyColor: sc.text, displayColor: sc.text),
          listTileTheme: t.listTileTheme.copyWith(iconColor: sc.text, textColor: sc.text, selectedColor: on, selectedTileColor: sc.active.withValues(alpha: .16)),
          iconTheme: IconThemeData(color: sc.text),
          iconButtonTheme: IconButtonThemeData(style: IconButton.styleFrom(foregroundColor: sc.text)),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ?header,
            Expanded(child: child),
          ]),
        ),
      ),
    );
  }
}

/// The RxPOS mark: a white cross on the brand colours (src/App.jsx .brand-mark).
class RxMark extends StatelessWidget {
  const RxMark({super.key, this.size = 34});
  final double size;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(size * .3),
        gradient: LinearGradient(colors: [cs.primary, cs.secondary], begin: Alignment.topLeft, end: Alignment.bottomRight),
      ),
      child: Icon(Icons.add_rounded, color: Colors.white, size: size * .82, weight: 900),
    );
  }
}

/// The top of the menu: the mark, RxPOS, the pharmacy, and the button that folds the menu to icons.
class _SideHeader extends StatelessWidget {
  const _SideHeader({required this.pharmacy, required this.rail, this.onToggle});
  final String pharmacy;
  final bool rail;
  final VoidCallback? onToggle;
  @override
  Widget build(BuildContext context) {
    final sc = sideColors(context);
    final toggle = onToggle == null
        ? null
        : IconButton(key: const Key('sidebar-toggle'), tooltip: rail ? 'Show the menu (Ctrl+B)' : 'Fold the menu to icons (Ctrl+B)', onPressed: onToggle,
            icon: Icon(rail ? Icons.menu : Icons.view_sidebar_outlined, size: 20, color: sc.text));
    if (rail) return Padding(padding: const EdgeInsets.only(top: 12, bottom: 4), child: Column(children: [const PharmacyLogo(fallback: RxMark()), ?toggle]));
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 6, 10),
      child: Row(children: [
        const PharmacyLogo(fallback: RxMark()), // E6: the pharmacy's logo when it has one
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text.rich(TextSpan(children: [
              TextSpan(text: 'Rx', style: TextStyle(color: sc.text)),
              TextSpan(text: 'POS', style: TextStyle(color: sc.active)),
            ]), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, letterSpacing: -.3, height: 1.2)),
            if (pharmacy.isNotEmpty)
              // bigger (the owner's request, 2026-11-20)
              Text(pharmacy, key: const Key('sidebar-pharmacy'), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: sc.text, height: 1.25)),
          ]),
        ),
        ?toggle,
      ]),
    );
  }
}

/// The search box at the left of the top bar (src/App.jsx .topbar-search): opens search and Ask AI (Ctrl+K).
class _SearchBox extends StatelessWidget {
  const _SearchBox({required this.onTap});
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final muted = t.colorScheme.onSurfaceVariant;
    return ListenableBuilder(listenable: pageSearches, builder: (context, _) => Material(
      color: t.colorScheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: t.dividerColor)),
      child: Tooltip(message: pageSearches.any ? 'Search or ask AI (Ctrl+K)' : '', child: InkWell(
        key: const Key('search-trigger'),
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: pageSearches.any ? 48 : 226, minHeight: 48, maxHeight: 48),
          // a narrow bar keeps the magnifier only
          child: LayoutBuilder(builder: (context, c) => c.maxWidth < 140 ? Center(child: Icon(Icons.search, size: 18, color: muted)) : Row(children: [
            const SizedBox(width: 12),
            Icon(Icons.search, size: 18, color: muted),
            const SizedBox(width: 8),
            Expanded(child: Text('Search or ask AI…', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.textTheme.bodyMedium?.copyWith(color: muted))),
            // the key cap only when there is room for it (large text, a narrow bar)
            if (c.maxWidth >= 150 * MediaQuery.textScalerOf(context).scale(1)) Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(border: Border.all(color: t.dividerColor), borderRadius: BorderRadius.circular(5)),
              child: Text('Ctrl K', style: t.textTheme.labelSmall?.copyWith(color: muted)),
            ),
            const SizedBox(width: 8),
          ])),
        ),
      )),
    ));
  }
}

/// Where you are (group › page), with the page's pin and the ? sheet, in the top bar.
class _Crumbs extends ConsumerWidget {
  const _Crumbs({required this.screens, required this.location});
  final List<Screen> screens;
  final String location;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = screens.where((x) => x.path == location).firstOrNull;
    if (s == null) return const SizedBox();
    final pinned = ref.watch(navPinsProvider).contains(location);
    final map = ref.watch(keyMapProvider);
    final t = Theme.of(context);
    // shown only when there is room for it (the pharmacy's name, the clock and the menus come first)
    return LayoutBuilder(builder: (context, c) => c.maxWidth < 84 ? const SizedBox() : Row(mainAxisSize: MainAxisSize.min, children: [
      if (c.maxWidth >= 190) ...[
        // as the React app: the group in the brand colour, the page in bold
        if (location != '/') ...[
          Flexible(child: Text(s.group.isEmpty ? 'Home' : s.group, style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.tertiary, fontWeight: FontWeight.w500), overflow: TextOverflow.ellipsis, maxLines: 1)),
          Text('  ›  ', style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
        ],
        Flexible(child: Text(s.label, key: const Key('crumb-page'), style: t.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis, maxLines: 1)),
      ],
      if (location != '/') IconButton(
        key: const Key('pin-page'),
        tooltip: '${pinned ? 'Unpin this page from' : 'Pin this page to'} the top of the menu (${showKey(map.keyOf('pin'))})',
        icon: Icon(pinned ? Icons.push_pin : Icons.push_pin_outlined, size: 18),
        onPressed: () => togglePin(ref, context, location),
      ),
      IconButton(
        key: const Key('keys-help'),
        tooltip: 'Keyboard and mouse (${showKey(map.keyOf('help'))})',
        icon: const Icon(Icons.keyboard_outlined, size: 18),
        onPressed: () => showKeysHelp(context, map, screens),
      ),
    ]));
  }
}

/// Each page's icon in the phone's bottom bar, and the one when it is open (the pages themselves: core/rules/landing.dart)
const barIcons = {
  '/': (Icons.home_outlined, Icons.home_rounded), '/inventory': (Icons.inventory_2_outlined, Icons.inventory_2),
  '/customers': (Icons.people_outline, Icons.people), '/prescriptions': (Icons.medication_outlined, Icons.medication),
  '/sales': (Icons.receipt_long_outlined, Icons.receipt_long), '/shifts': (Icons.schedule_outlined, Icons.schedule),
  '/expiry': (Icons.event_busy_outlined, Icons.event_busy), '/add-stock': (Icons.add_box_outlined, Icons.add_box),
  '/chat': (Icons.forum_outlined, Icons.forum), '/reports': (Icons.insights_outlined, Icons.insights),
  '/expenses': (Icons.account_balance_wallet_outlined, Icons.account_balance_wallet), '/branches': (Icons.store_mall_directory_outlined, Icons.store_mall_directory),
  '/deliveries': (Icons.pedal_bike_outlined, Icons.pedal_bike), '/pos': (Icons.point_of_sale_outlined, Icons.point_of_sale),
};

/// A wide screen: messages in the middle, never over a page's main button at the lower right (Charge, Receive stock)
ThemeData _inTheMiddle(BuildContext context) {
  final t = Theme.of(context);
  return t.copyWith(snackBarTheme: t.snackBarTheme.copyWith(behavior: SnackBarBehavior.floating, width: 520));
}

ThemeData _aboveSaleBar(BuildContext context) {
  final t = Theme.of(context), text = (MediaQuery.textScalerOf(context).scale(14) / 14).clamp(1, 1.8);
  return t.copyWith(snackBarTheme: t.snackBarTheme.copyWith(behavior: SnackBarBehavior.floating, insetPadding: EdgeInsets.fromLTRB(12, 4, 12, 78.0 * text)));
}
