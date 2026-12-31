// What today's release notes promise about the look: colours that follow the theme, quiet motion, friendly dates, the
// page's shape while it loads, and keys that close what is open. The three directions of the new look are in test/look.
import 'dart:io';

import 'package:flutter/services.dart' show LogicalKeyboardKey, rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/presentation/app_dialog.dart';
import 'package:rxpos/core/presentation/app_shell.dart' show RxMark;
import 'package:rxpos/core/presentation/nav_history.dart';
import 'package:rxpos/core/presentation/widgets.dart' show PageSkeleton;
import 'package:rxpos/core/rules/permissions.dart';
import 'package:rxpos/core/rules/show_date.dart';
import 'package:rxpos/core/theme/line_colors.dart';
import 'package:rxpos/core/theme/themes.dart';

import '../app_on_screen.dart';
import '../shots.dart';

double contrastOf(Color a, Color b) {
  final x = a.computeLuminance() + .05, y = b.computeLuminance() + .05;
  return x > y ? x / y : y / x;
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Widget app(Widget child, {String palette = 'standard', bool still = false}) => ProviderScope(
      child: MaterialApp(theme: buildTheme(paletteById(palette)), home: MediaQuery(data: MediaQueryData(disableAnimations: still), child: Scaffold(body: Center(child: child)))));

  testWidgets('the RxPOS mark takes the theme\'s colours', (t) async {
    Future<Color> mark(String id) async {
      await t.pumpWidget(app(const RxMark(), palette: id));
      await t.pumpAndSettle();
      final box = t.widget<Container>(find.descendant(of: find.byType(RxMark), matching: find.byType(Container)).first).decoration! as BoxDecoration;
      return (box.gradient! as LinearGradient).colors.first;
    }

    final a = await mark('standard'), b = await mark('ubuntu-yaru');
    expect(a, buildTheme(paletteById('standard')).colorScheme.primary);
    expect(b, buildTheme(paletteById('ubuntu-yaru')).colorScheme.primary);
    expect(a, isNot(b));
  });

  test('every theme: a menu in its own colour with readable words, and the open page a solid pill', () {
    for (final p in palettes) {
      final m = sideColorsOf(p);
      expect(contrastOf(m.text, m.top), greaterThan(4.5), reason: '${p.id}: the menu\'s words');
      expect(contrastOf(m.pillOn, m.pill), greaterThan(4.5), reason: '${p.id}: the open page');
      expect(m.pill.a, 1, reason: p.id);
    }
  });

  test('every theme has a visible ring round the box being typed in, and one set of sizes', () {
    for (final p in palettes) {
      final th = buildTheme(p), ring = (th.inputDecorationTheme.focusedBorder! as OutlineInputBorder).borderSide;
      expect(ring.width, greaterThanOrEqualTo(1.5), reason: p.id);
      expect(contrastOf(ring.color, th.colorScheme.surface), greaterThan(3), reason: '${p.id}: the ring');
      final tk = th.extension<DesignTokens>()!;
      expect((tk.radius, tk.controlRadius, tk.chipRadius), (18, 12, 8), reason: p.id);
    }
  });

  test('lines and headings: eight colours one after another, white reads on each; a line keeps its own', () {
    expect({for (var i = 0; i < 8; i++) lineColor(null, i)}.length, 8);
    expect(lineColor(3, 0), lineColor(3, 7));
    for (final c in [...lineColors, ...columnColors.values]) {
      expect(contrastOf(Colors.white, c), greaterThan(4.5));
    }
  });

  testWidgets('motion: pop-ups within a quarter of a second; none when the phone asks for reduced motion', (t) async {
    for (final still in [false, true]) {
      await t.pumpWidget(app(Builder(builder: (c) => TextButton(onPressed: () => showAppDialog<void>(context: c, builder: (_) => const AlertDialog(title: Text('Hello')))
          , child: const Text('Open'))), still: still));
      await t.pumpAndSettle();
      await t.tap(find.text('Open'));
      await t.pump();
      await t.pump(const Duration(milliseconds: 250));
      expect(find.text('Hello'), findsOneWidget);
      expect(ModalRoute.of(t.element(find.text('Hello')))!.animation!.isCompleted, isTrue, reason: 'open within 0.25 s');
      await t.sendKeyEvent(LogicalKeyboardKey.escape); // 1.46: Escape closes what is open
      await t.pumpAndSettle();
      expect(find.text('Hello'), findsNothing);
    }
    for (final m in NavMotion.values) {
      expect(navDuration(m), lessThanOrEqualTo(const Duration(milliseconds: 450)), reason: '$m');
    }
  });

  testWidgets('a page shows its shape while it loads, not a spinner; still when motion is reduced', (t) async {
    await t.pumpWidget(app(const PageSkeleton(), still: true));
    await t.pump();
    expect(find.byKey(const Key('page-skeleton')), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    await t.pumpWidget(const SizedBox());
  });

  test('friendly dates: Today, Yesterday, Tomorrow; else the date', () {
    final now = DateTime(2026, 11, 15, 12);
    expect([for (final d in ['2026-11-15', '2026-11-14', '2026-11-16', '2026-11-12']) friendlyWord(d, now: now)], ['Today', 'Yesterday', 'Tomorrow', '']);
  });

  test('high-accuracy reading (aiPremium) is the cloud\'s to decide: the app passes the switch on and hides nothing by it', () {
    expect((featureSet(null)['aiPremium'], featureSet({'aiPremium': false})['aiPremium']), (true, false));
    final uses = [for (final f in Directory('lib').listSync(recursive: true).whereType<File>()) if (f.path.endsWith('.dart') && f.readAsStringSync().contains('aiPremium')) f.path];
    expect(uses, ['lib/core/rules/permissions.dart']);
  });

  test('Android 7.0 or newer, built for Android 16', () {
    final g = File('android/app/build.gradle.kts').readAsStringSync();
    for (final x in ['minSdk = 24', 'targetSdk = 36', 'compileSdk = 36']) {
      expect(g, contains(x));
    }
  });

  testWidgets('Clinic is the look of a device that never chose; the other themes and the accents stay to choose', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/appearance', size: const Size(1280, 900));
    ThemeData th() => Theme.of(tester.element(find.byKey(const Key('high-contrast'))));
    expect(th().colorScheme.primary.toARGB32(), paletteById('standard').primary);
    expect(palettes.length, greaterThan(20));
    await a.close();
  });
}
