import 'core/rules/show_date.dart';
import 'core/data/catalog.dart' show isCatalogId;
import 'core/rules/price_log.dart' show howOf;
import 'core/rules/stock.dart' show mainBranch;
import 'core/data/record_store.dart' show recordStoreProvider;
import 'core/presentation/pharmacy_logo.dart' show PharmacyLogo;
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rxpos/core/platform.dart';

import 'core/data/device_settings.dart';
import 'core/theme/line_colors.dart' show TableDensity;
import 'core/router/app_router.dart';
import 'core/crash/crash_screen.dart';
import 'core/live/live_connection.dart';
import 'core/data/pharmacy_providers.dart';
import 'core/theme/themes.dart';
import 'core/theme/fonts.dart';
import 'core/theme/look.dart';
import 'core/theme/theme_choice.dart';
import 'core/theme/behaviour.dart';
import 'features/sync_status/application/sync_controller.dart';
import 'features/auth/application/session_controller.dart';
import 'features/calls/presentation/call_overlay.dart';
import 'features/madeup/madeup.dart';
import 'core/presentation/test_mark.dart';

class RxposApp extends ConsumerWidget {
  const RxposApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(syncControllerProvider); // sync runs while the app is open
    ref.watch(liveProvider); // and the live line brings other devices' changes at once
    // who changes a price, where and from which page: noted with every change (price_log.dart)
    ref.watch(recordStoreProvider).who = () => (
          by: ref.read(sessionControllerProvider).value?.userName ?? '',
          how: howOf(ref.read(appRouterProvider).state.uri.path),
          branch: ref.read(deviceBranchProvider).value ?? mainBranch,
        );
    ref.watch(recordStoreProvider).shipped = (id) => isCatalogId(id) ? ref.read(catalogProvider).value?.where((p) => p.id == id).firstOrNull?.raw : null;
    dateOrder = ref.watch(deviceValueProvider('dateFormat')).value ?? 'dmy';
    final look = ref.watch(lookProvider).value ?? const Look();
    final allowed = allowedPalettes(ref.watch(brandingProvider));
    final preview = ref.watch(themePreviewProvider);
    final chosen = preview != null && allowed.any((p) => p.id == preview) ? preview : allowed.any((p) => p.id == look.theme || '${p.id}-dark' == look.theme) ? look.theme : (allowed.firstOrNull ?? palettes.first).id; // a twin is allowed with its theme
    final zoom = double.tryParse(ref.watch(deviceValueProvider(zoomKey)).value ?? '') ?? 1;
    final rotation = ref.watch(deviceValueProvider(rotationKey)).value ?? 'auto';
    if (!kIsWeb && onAndroid) {
      SystemChrome.setPreferredOrientations(switch (rotation) {
        'portrait' => const [DeviceOrientation.portraitUp],
        'landscape' => const [DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight],
        _ => const <DeviceOrientation>[],
      });
    }
    final crash = ref.watch(appCrashProvider);
    // 1.18.0 behaviours on this device (behaviour.dart): the island's messages, sheets for the pop-ups
    final behaviour = ref.watch(behaviourProvider);
    sheetsOn.value = behaviour.sheets;
    // a design system's palette is always allowed with it; the layout fits the device: a finger on Android, a mouse on Windows
    final design = look.designSystem;
    // this device's fonts (This device → Fonts), used once they are ready
    final (headingFont, bodyFont) = fontsInUse(ref.watch(fontsProvider).value ?? const FontChoice(), ref.watch(loadedFontsProvider));
    // a finger on a phone or tablet, including the web app opened on one (there the browser reports the device's platform)
    final touch = kIsWeb
        ? defaultTargetPlatform == TargetPlatform.android || defaultTargetPlatform == TargetPlatform.iOS
        : onAndroid || Platform.isIOS;
    // the app's look (look.dart): its corners, spacing, text and layout everywhere; its colours until a theme is chosen
    final style = ref.watch(appLookProvider);
    final own = preview == null && look.system && chosen == const Look().theme && look.accent.isEmpty;
    var theme = design != null
        ? buildTheme(paletteById(design.palette), surface: design.surface, vivid: look.level == 'vivid', tokens: design.tokens, island: behaviour.island, touch: touch, headingFont: headingFont, bodyFont: bodyFont)
        : buildTheme(own ? style.light : paletteById(look.system && preview == null ? (twinOf(chosen, false) ?? paletteFor(false, allowed)) : chosen), look: style, accent: look.accent, surface: look.surface, vivid: look.level == 'vivid', gradient: look.gradient, gradAccents: look.gradAccents, preset: look.preset, island: behaviour.island, touch: touch,
            headingFont: headingFont, bodyFont: bodyFont);
    // compact tables (This device): 36 px rows in lists and tables
    final compact = ref.watch(deviceValueProvider(compactTablesKey)).value == '1';
    ThemeData dense(ThemeData t) => !compact ? t : t.copyWith(extensions: [...t.extensions.values, const TableDensity(compact: true)], listTileTheme: t.listTileTheme.copyWith(dense: true, minTileHeight: 36, minVerticalPadding: 2));
    theme = dense(theme);
    // a theme previewed from the theme menu shows whatever the system's mode
    final followSystem = look.system && design == null && preview == null;
    if (crash != null) return MaterialApp(debugShowCheckedModeBanner: false, title: 'RxPOS Test', theme: theme, home: CrashScreen(error: crash));
    return MaterialApp.router(
      key: ValueKey('app-${ref.watch(appRestartProvider)}'),
      // the zoom multiplies the system's text size (accessibility setting) instead of replacing it
      builder: (context, child) {
        final session = ref.watch(sessionControllerProvider);
        final opening = !session.hasValue && !session.hasError;
        // a call covers every page and dialog, so a locked phone shows the call only
        final page = opening ? const OpeningScreen() : CallOverlay(child: child!);
        return TestMark(
          detail: session.value?.madeUp ?? false ? 'made-up data, nothing is sent' : 'RxPOS test app',
          child: opening || zoom == 1 ? page : MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: _zoomed(MediaQuery.textScalerOf(context), zoom)), child: page),
        );
      },
      title: 'RxPOS Test',
      debugShowCheckedModeBanner: false,
      // following the system: its light and dark themes, live when it changes
      theme: theme,
      // 1.17.0: the chosen theme's own dark twin at night, else the pharmacy's dark theme
      darkTheme: followSystem ? dense(buildTheme(own ? style.dark : paletteById(twinOf(chosen, true) ?? paletteFor(true, allowed)), look: style, accent: look.accent, surface: look.surface, vivid: look.level == 'vivid', gradient: look.gradient, gradAccents: look.gradAccents, preset: look.preset, island: behaviour.island, touch: touch,
          headingFont: headingFont, bodyFont: bodyFont)) : null,
      themeMode: followSystem ? ThemeMode.system : ThemeMode.light,
      routerConfig: ref.watch(appRouterProvider),
    );
  }
}

/// The system's text scale times this device's zoom (measured at body size, where Android's scaling is non-linear).
TextScaler _zoomed(TextScaler system, double zoom) => TextScaler.linear(system.scale(_bodySize) / _bodySize * zoom);

const _bodySize = 14.0;

/// E8 (1.13; index.html's splash): while the app opens, the pharmacy's logo and "Getting your pharmacy ready".
class OpeningScreen extends StatelessWidget {
  const OpeningScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Material(
      key: const Key('opening-screen'),
      color: t.colorScheme.surface,
      child: Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          PharmacyLogo(size: 72, fallback: ClipRRect(borderRadius: BorderRadius.circular(18), child: Image.asset('assets/icon.png', width: 72, height: 72))),
          const SizedBox(height: 18),
          Text('Getting your pharmacy ready', style: t.textTheme.titleMedium),
          const SizedBox(height: 14),
          const SizedBox(width: 160, child: LinearProgressIndicator()),
        ]),
      ),
    );
  }
}
