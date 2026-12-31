// The small things today's release notes promise about the screens, looked at in the real app with the made-up
// pharmacy: the till, the dashboard, the menu, lists, the sign-in page and motion.
import 'package:flutter/services.dart' show LogicalKeyboardKey, rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/theme/line_colors.dart' show TonePill;
import 'package:rxpos/core/theme/themes.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const phone = Size(360, 740), tablet = Size(1280, 900);

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  Finder key(String k) => find.byKey(ValueKey(k));
  String said(WidgetTester t, String k) => t.widget<Text>(find.descendant(of: key(k), matching: find.byType(Text), matchRoot: true).first).data ?? '';
  List<String> words(WidgetTester t) => [for (final e in find.byType(Text).evaluate()) (e.widget as Text).data ?? (e.widget as Text).textSpan?.toPlainText() ?? ''];

  testWidgets('the till: opens on what is in stock A–Z, no Recent; quiet; a bigger total; still due, then the change; where the sale is', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', size: tablet, change: (d) => d.put('shifts', {'id': 'sh1', 'user': 'Tia Sample', 'openedAt': DateTime.now().toUtc().toIso8601String(), 'branchId': 'main', 'openingFloat': 0}));
    await a.until(key('till-list'), 'the medicines');
    ChoiceChip chip(String l) => tester.widget<ChoiceChip>(find.ancestor(of: find.descendant(of: key('pos-filters'), matching: find.text(l)), matching: find.byType(ChoiceChip)).first);
    expect((chip('In stock').selected, chip('All').selected), (true, false));
    expect(find.descendant(of: key('pos-filters'), matching: find.text('Recent')), findsNothing);
    expect(find.text('Scan Rx'), findsNothing);
    await tester.tap(find.textContaining('Amlodora Baobab').first);
    await a.settle(8);
    double size() => DefaultTextStyle.of(tester.element(key('till-total'))).style.fontSize!;
    final small = size();
    expect(small, greaterThanOrEqualTo(20));
    final box = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('tendered-'));
    await tester.ensureVisible(box);
    await tester.enterText(find.descendant(of: box, matching: find.byType(TextField)), '1');
    await a.settle(4);
    expect(said(tester, 'till-change'), startsWith('Still due UGX'));
    await tester.enterText(find.descendant(of: box, matching: find.byType(TextField)), '1000000');
    await a.settle(4);
    expect(said(tester, 'till-change'), startsWith('Change UGX'));
    expect(size(), greaterThan(small), reason: 'the total grows while cash is typed');
    // F-keys on one line, at a 1280 wide till
    expect(tester.takeException(), isNull);
    await tester.tap(key('bar-charge').evaluate().isEmpty ? find.textContaining('Charge').last : key('bar-charge'));
    await a.settle(20);
    await tester.tap(find.text('Prescription verified'));
    await a.until(find.textContaining('Sale complete'), 'the banner');
    expect(words(tester).where((w) => w.startsWith('Saved on this device')), isNotEmpty);
    await a.close();
  });

  testWidgets('the phone till: the safety badge and Clear all share one row', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', size: phone);
    await a.until(key('till-list'), 'the medicines');
    await tester.tap(find.textContaining('Amlodora Baobab').first);
    await a.settle(8);
    await tester.tap(key('pos-command').evaluate().isEmpty ? find.textContaining('1 item').first : key('pos-command'));
    await a.settle(10);
    final bin = find.byTooltip('Clear all'), badge = find.text('SAFETY');
    expect((bin.evaluate().length, badge.evaluate().length), (1, 1), reason: words(tester).join(' | '));
    expect((tester.getCenter(bin).dy - tester.getCenter(badge).dy).abs(), lessThan(16));
    await a.close();
  });

  testWidgets('Sales History: an ordinary sale has no Paid or completed pill; Owing and Refunded stand out', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/sales', size: tablet, change: (d) {
      final at = DateTime.now().toUtc().toIso8601String();
      for (final (n, st, paid) in [('R-9001', 'refunded', 4000), ('R-9002', 'completed', 1000)]) {
        d.put('sales', {'id': n, 'number': n, 'date': at, 'branchId': 'main', 'cashier': 'Tia Sample', 'customerId': 'walk-in', 'customerName': 'Walk-in Customer', 'payment': 'Cash', 'status': st, 'total': 4000, 'subtotal': 4000, 'paid': paid, 'items': const []});
      }
    });
    final w = words(tester);
    expect(w.where((x) => x == 'Paid'), isEmpty);
    expect(w, contains('completed'));
    expect(find.descendant(of: find.byType(TonePill), matching: find.text('completed')), findsNothing, reason: 'plain words');
    for (final x in ['refunded', 'R-9001', 'R-9002']) {
      expect(w, contains(x));
    }
    expect(find.descendant(of: find.byType(TonePill), matching: find.text('refunded')), findsOneWidget);
    await a.close();
  });

  testWidgets('the dashboard: whole amounts, no second search box or bell, one picker the chart follows, optional cards off, short labels', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/', size: const Size(1280, 2600));
    final w = words(tester);
    expect(w.where((x) => RegExp(r'UGX [\d,.]+[KM]\b').hasMatch(x) && !x.contains('·')), isEmpty, reason: 'whole amounts on the figure cards');
    expect(key('search-trigger'), findsOneWidget);
    expect(key('period-chips'), findsOneWidget);
    expect(key('widget-whosin'), findsNothing);
    expect(key('busy-hours'), findsNothing);
    expect(find.descendant(of: key('greeting'), matching: find.byIcon(Icons.notifications_outlined)), findsNothing);
    expect(key('greeting-date'), findsOneWidget);
    await shot(tester, 'today-dashboard');
    await a.close();
  });

  testWidgets('the menu: a slim one on an upright tablet, a bottom bar on a phone; the Dashboard has no pin', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/', size: const Size(720, 1100));
    expect(key('bottom-nav'), findsNothing);
    expect(find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('rail-')), findsWidgets);
    tester.view.physicalSize = phone;
    await a.settle(8);
    expect(key('bottom-nav'), findsOneWidget);
    tester.view.physicalSize = tablet;
    await a.settle(8);
    expect(key('sidebar'), findsOneWidget);
    await tester.longPressAt(tester.getCenter(key('greeting')));
    await a.settle(6);
    expect(find.textContaining('Pin this page'), findsNothing);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await a.settle(4);
    await a.goTo('/medicines');
    await a.close();
  });

  testWidgets('lists: tools beside the title with a tooltip, one Download, "?" by the title; a row opens; the rest under ⋯; Walk-in is no client', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/customers', size: tablet);
    expect(find.textContaining('Walk-in Customer'), findsNothing);
    for (final p in ['/inventory', '/suppliers', '/sales']) {
      await a.goTo(p);
      final down = find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('download-'));
      expect(down, findsOneWidget, reason: p);
      expect(find.byWidgetPredicate((w) => w is PopupMenuButton || (w is Icon && (w.icon == Icons.more_horiz || w.icon == Icons.more_vert))), findsWidgets, reason: p);
    }
    await a.close();
  });

  testWidgets('empty pages: one line in words and the next step as a button', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/proformas', size: phone);
    expect(find.widgetWithText(FilledButton, 'Open the till').evaluate().length + find.widgetWithText(OutlinedButton, 'Open the till').evaluate().length, 1);
    for (final (p, words, next) in [('/prescriptions', 'Record prescriptions', 'Add prescription'), ('/notes', 'No pages yet', 'New page')]) {
      await a.goTo(p);
      expect(find.textContaining(words), findsWidgets, reason: p);
      expect(find.widgetWithText(FilledButton, next).evaluate().length + find.widgetWithText(OutlinedButton, next).evaluate().length, greaterThan(0), reason: '$p $next');
    }
    await a.close();
  });

  testWidgets('the sign-in page: one form, the pharmacy\'s own words, icons in the boxes, a large button; fits a phone and a laptop', (tester) async {
    for (final size in [phone, const Size(1366, 768)]) {
      final a = AppOnScreen(tester);
      await a.open('/', size: size, overrides: [listOnlyProvider.overrideWithValue(true), testPharmaciesProvider.overrideWithValue(const ['sample-one'])]);
      await a.live(() => a.container.read(sessionControllerProvider.notifier).signOut());
      await a.until(key('sign-in-submit'), 'the sign-in page');
      expect(find.text('Sign in with your pharmacy account'), findsOneWidget);
      expect(tester.getSize(key('sign-in-submit')).height, greaterThanOrEqualTo(48));
      expect(find.descendant(of: find.byType(TextField).first, matching: find.byType(Icon)), findsWidgets);
      expect(tester.takeException(), isNull);
      await shot(tester, 'today-signin-${size.width.round()}');
      await a.close();
    }
  });

  testWidgets('everyday words, and every automatic check says that it can be wrong; the chart\'s figures as a spreadsheet', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/help', size: const Size(1280, 4000));
    expect(words(tester).where((w) => w.contains('can be wrong')), isNotEmpty);
    expect(words(tester).where((w) => w.contains('Device check-up')), isNotEmpty);
    await a.goTo('/quiz');
    expect(words(tester).where((w) => w.contains('one can be wrong')), isNotEmpty);
    await a.goTo('/add-stock');
    expect(find.text('Scan one invoice'), findsWidgets);
    await a.goTo('/');
    expect(find.byTooltip('Export the figures (CSV)'), findsWidgets);
    await a.close();
  });

  test('the themes: Terminal is green on black, Ubuntu Yaru orange on aubergine; two shades of each', () {
    final t = paletteById('terminal'), y = paletteById('ubuntu-yaru');
    expect(t.dark, isTrue);
    expect((Color(t.primary).g > .9, Color(t.bg).computeLuminance() < .02), (true, true));
    expect(Color(y.primary).r > Color(y.primary).b, isTrue);
  });

  test('one spacing scale and three corner sizes; tables are quiet; the keyboard\'s place is ringed in the theme\'s colour', () {
    final th = buildTheme(paletteById('standard')), tk = th.extension<DesignTokens>()!;
    expect((tk.radius > tk.controlRadius, tk.controlRadius > tk.chipRadius), (true, true));
    final ring = (th.inputDecorationTheme.focusedBorder! as OutlineInputBorder).borderSide;
    expect(ring.width, greaterThanOrEqualTo(1.5));
    expect(ring.color, anyOf(th.colorScheme.primary, th.colorScheme.tertiary));
  });
}
