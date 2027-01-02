// 1.61 and 1.62 on a phone: what a hand does to the lists, the reports, the till's filters and the bottom bar, and what
// must be readable at the top, at the bottom and in the pop-ups. Made-up pharmacy only.
import 'package:flutter/rendering.dart' show RenderParagraph;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/layout/layouts.dart';
import 'package:rxpos/core/presentation/medicine_look.dart';
import 'package:rxpos/core/presentation/record_table.dart';
import 'package:rxpos/core/presentation/screens.dart';
import 'package:rxpos/core/presentation/table_kit.dart';
import 'package:rxpos/core/presentation/widgets.dart';
import 'package:rxpos/core/theme/theme_choice.dart';
import 'package:rxpos/core/theme/themes.dart';
import 'package:rxpos/features/alerts/presentation/notification_bell.dart';
import 'package:rxpos/features/reports/presentation/report_table.dart';

import '../accessibility/contrast.dart';
import '../app_on_screen.dart';
import '../shots.dart';

const phone = Size(360, 740);

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('a long report starts with five rows; the PDF has them all', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reports', size: phone);
    await tester.tap(find.text('Sales by Product'));
    await a.settle();
    final short = find.byKey(const Key('report-short')), full = find.byKey(const Key('report-full'));
    await a.until(short);
    final table = tester.widget<ReportTable<dynamic>>(find.ancestor(of: short, matching: find.byWidgetPredicate((w) => w is ReportTable)).first);
    final n = table.data.rows.length;
    expect(n, greaterThan(5));
    expect(find.descendant(of: short, matching: find.byType(Divider)), findsNWidgets(5));
    expect(find.text('Show the full table ($n)'), findsOneWidget);
    expect(table.data.pdf().body.length, n);
    expect(table.data.csv().length, n);
    await tester.ensureVisible(full);
    await a.settle(3);
    await shot(tester, 'touch-report');
    await tester.tap(full);
    await a.settle();
    expect(short, findsNothing);
    await tester.ensureVisible(find.byKey(const Key('report-less')));
    await a.settle(2);
    await tester.tap(find.byKey(const Key('report-less')));
    await a.settle();
    expect(short, findsOneWidget);
    await a.close();
  });

  testWidgets('the till: one line of filters that slides, pressed again shows all; one medicine per row with its price', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', size: phone);
    final line = find.byKey(const Key('pos-filters'));
    Finder chip(String s) => find.descendant(of: line, matching: find.widgetWithText(ChoiceChip, s));
    bool on(String s) => tester.widget<ChoiceChip>(chip(s)).selected;
    expect(tester.widget<ListView>(line).scrollDirection, Axis.horizontal);
    expect(on('In stock'), isTrue);
    await tester.tap(chip('Heart'));
    await a.settle();
    expect(on('Heart'), isTrue);
    await tester.tap(chip('Heart'));
    await a.settle();
    expect(on('Heart'), isFalse);
    expect(on('All'), isTrue);
    // one under the other, with the search still there after scrolling
    await tester.tap(chip('In stock'));
    await a.settle();
    final list = find.byKey(const Key('till-list'));
    final x = {for (final e in find.descendant(of: list, matching: find.byType(PriceLabel)).evaluate()) tester.getTopRight(find.byWidget(e.widget)).dx.round()};
    expect(x.length, 1, reason: 'the prices stand in one column');
    final search = find.byType(TextField).first, at = tester.getTopLeft(search);
    await tester.drag(find.byType(CustomScrollView).last, const Offset(0, -900));
    await a.settle();
    expect(tester.getTopLeft(search), at);
    await a.close();
  });

  testWidgets('the search box stays in view while a list scrolls', (tester) async {
    final a = AppOnScreen(tester), wrong = <String>[];
    await a.open('/expense-categories', size: const Size(360, 560));
    for (final p in ['/expense-categories', '/sales', '/medicines', '/inventory', '/customers', '/purchases', '/debtors', '/shelves']) {
      await a.goTo(p);
      final box = find.byWidgetPredicate((w) => w is TextField && w.decoration?.prefixIcon is Icon).hitTestable();
      await a.until(box, p);
      final was = tester.getTopLeft(box.first);
      await tester.dragFrom(const Offset(180, 440), const Offset(0, -260));
      await a.settle(6);
      if (box.evaluate().isEmpty) {
        wrong.add('$p: gone');
      } else if (tester.getTopLeft(box.first).dy > was.dy + 1) {
        wrong.add('$p: moved down');
      }
    }
    expect(wrong, isEmpty);
    await a.close();
  });

  testWidgets('a swiped row opens: left View or Edit, right its second choice; a scroll, a short swipe and the edge do nothing', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/purchases', size: phone);
    final row = find.byType(SwipeOpen).first;
    Future<void> swipe(Finder f, double dx, {double dy = 0, double from = .5}) async {
      final r = tester.getRect(f);
      await tester.dragFrom(Offset(r.left + r.width * from, r.center.dy), Offset(dx, dy));
      await a.settle(6);
    }

    Future<void> shut() async {
      tester.state<NavigatorState>(find.byType(Navigator).first).pop();
      await a.settle(6);
    }

    final open = find.byType(Dialog, skipOffstage: false), alert = find.byType(AlertDialog, skipOffstage: false);
    bool isOpen() => open.evaluate().isNotEmpty || alert.evaluate().isNotEmpty;
    await a.until(row);
    await swipe(row, -50);
    expect(isOpen(), isFalse, reason: 'too short');
    await swipe(row, 20, dy: -60);
    expect(isOpen(), isFalse, reason: 'a scroll');
    await a.goTo('/purchases');
    // while the finger is down the row says where it goes
    final g = await tester.startGesture(tester.getCenter(row));
    for (var i = 0; i < 10; i++) {
      await g.moveBy(const Offset(-10, 0));
      await tester.pump();
    }
    expect(tester.widget<Text>(find.byKey(const Key('swipe-to'))).data, 'View');
    await shot(tester, 'touch-swipe');
    await g.up();
    await a.settle(6);
    expect(isOpen(), isTrue);
    await shut();
    await swipe(row, 120);
    expect(isOpen(), isTrue);
    expect(find.textContaining('Edit'), findsWidgets);
    await shut();
    // from the very edge it is Android's Back, not the row
    await tester.dragFrom(Offset(355, tester.getCenter(row).dy), const Offset(-120, 0));
    await a.settle(6);
    expect(isOpen(), isFalse);

    // the sales keep Print and Refund on the left; the right opens the sale and refunds nothing
    await a.goTo('/sales');
    final sale = find.byType(SwipeRow).first;
    await a.until(sale);
    await swipe(sale, -120, from: .7);
    expect(find.byKey(const Key('swipe-actions')), findsOneWidget);
    await swipe(sale, 120);
    expect(find.byKey(const Key('swipe-actions')), findsNothing);
    expect(isOpen(), isFalse);
    final before = (await a.rows('sales')).where((s) => s['status'] == 'refunded').length;
    await swipe(sale, 120);
    expect(isOpen(), isTrue);
    expect((await a.rows('sales')).where((s) => s['status'] == 'refunded').length, before);
    await shut();
    await a.goTo('/customers');
    await a.until(find.byType(SwipeRow));
    await swipe(find.byType(SwipeRow).first, 120);
    expect(isOpen(), isTrue);
    expect(find.textContaining('Edit'), findsWidgets);
    await a.close();
  });

  testWidgets('More, Choose the buttons at the bottom: kept with the person, and a choice from another phone shows here', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/', size: phone);
    await tester.tap(find.byKey(const Key('tab-more')));
    await a.settle();
    await shot(tester, 'touch-more');
    await tester.tap(find.byKey(const Key('choose-bar')));
    await a.settle(20);
    final expiry = find.byKey(const ValueKey('bar-/expiry'));
    expect(expiry.hitTestable(), findsOneWidget, reason: 'it opens at the buttons');
    await shot(tester, 'touch-bar');
    await tester.tap(expiry);
    await a.settle();
    expect(find.byKey(const ValueKey('tab-/expiry')), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 3100));
    await a.settle();
    final mine = (await a.rows('prefs')).firstWhere((x) => x['id'] == 'u:mu-u1');
    expect(mine['bottomBar'], ['/expiry']);
    await a.live(() => a.store.update((d) async => d.put('prefs', {...mine, 'bottomBar': ['/customers', '/sales'], 'layoutAt': (mine['layoutAt']! as num) + 5000})));
    await a.settle();
    expect(find.byKey(const ValueKey('tab-/customers')), findsOneWidget);
    expect(find.byKey(const ValueKey('tab-/expiry')), findsNothing);
    await a.close();
  });

  test('a record from an older version says nothing of the bottom bar: this phone keeps its own', () {
    const here = Layouts({'bottomBar': ['/chat'], 'layoutAt': 10}), old = Layouts({'columns': {'sales': {'hidden': ['phone']}}, 'layoutAt': 20});
    expect(layoutStep(here, old), LayoutStep.take);
    expect(old.knowing(here).bar, ['/chat']);
    expect(layoutStep(here, const Layouts({'layoutAt': 20})), LayoutStep.nothing);
    expect(const Layouts({'bottomBar': null, 'layoutAt': 20}).knowing(here).bar, isEmpty, reason: 'back to the standard bar on the other phone');
    expect(here.withBar(const [], now: 5).at, 11);
  });

  for (final text in const [1.0, 2.0]) {
    testWidgets('every page says its whole name at the top, and the solid menu stays at the bottom (text $text)', (tester) async {
      final a = AppOnScreen(tester), wrong = <String>[];
      tester.platformDispatcher.textScaleFactorTestValue = text;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await a.open('/', size: phone);
      final bar = tester.getRect(find.byType(AppBar).first).inflate(.5);
      for (final s in screens) {
        await a.goTo(s.path);
        tester.takeException();
        if (text == 2 && s.path == '/controlled') await shot(tester, 'touch-large');
        final f = find.byKey(const Key('appbar-page'));
        final p = tester.renderObject<RenderParagraph>(find.descendant(of: f, matching: find.byType(RichText)));
        final box = tester.renderObject<RenderBox>(f), r = Rect.fromPoints(box.localToGlobal(Offset.zero), box.localToGlobal(box.size.bottomRight(Offset.zero)));
        if (tester.widget<Text>(f).data != s.label || p.didExceedMaxLines) wrong.add('${s.path}: cut');
        if (r.top < bar.top || r.bottom > bar.bottom) wrong.add('${s.path}: outside the bar ($r in $bar)');
        final nav = find.byKey(const Key('bottom-nav')), n = tester.getRect(nav);
        if (n.bottom > phone.height || n.bottom < phone.height - 24) wrong.add('${s.path}: the menu is at ${n.bottom}');
        final c = (tester.widget<DecoratedBox>(nav).decoration as BoxDecoration).color!;
        if (c.a < 1) wrong.add('${s.path}: the menu is see-through');
      }
      expect(wrong, isEmpty);
      await a.close();
    }, timeout: const Timeout(Duration(minutes: 5)));
  }

  testWidgets('with branches the top says which one; pressed, it asks where you work', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/controlled', size: phone, change: (d) => d.put('branches', {'id': 'b2', 'name': 'Second branch'}));
    await a.until(find.byKey(const Key('appbar-branch')));
    expect(tester.widget<Text>(find.byKey(const Key('appbar-pharmacy'))).data, 'Main branch');
    await shot(tester, 'touch-top');
    await tester.tap(find.byKey(const Key('appbar-branch')));
    await a.settle();
    await tester.tap(find.byKey(const Key('work-at-b2')));
    await a.settle(20);
    expect(tester.widget<Text>(find.byKey(const Key('appbar-pharmacy'))).data, 'Second branch');
    await a.close();
  });

  testWidgets('on a phone no list is a table that slides sideways; only reports are tables', (tester) async {
    final a = AppOnScreen(tester), wrong = <String>[];
    await a.open('/', size: phone);
    for (final s in screens) {
      if (s.path == '/reports' || s.path == '/weekly') continue;
      await a.goTo(s.path);
      tester.takeException();
      if (find.byWidgetPredicate((w) => w is RecordTable || w is DataTable || w is TableHead).evaluate().isNotEmpty) wrong.add(s.path);
    }
    expect(wrong, isEmpty);
    await a.close();
  }, timeout: const Timeout(Duration(minutes: 5)));

  testWidgets('a sale line on a small phone: its total doesn’t cover its price box', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', size: const Size(360, 640));
    final first = find.textContaining('Amlodora Baobab 10mg').first;
    await a.until(first);
    await tester.tap(first);
    await a.settle();
    await tester.tap(find.text('1 item'));
    await a.settle();
    final price = find.textContaining('@ UGX');
    await tester.ensureVisible(price);
    await a.settle(3);
    await shot(tester, 'touch-sale');
    final at = tester.getRect(price.hitTestable());
    expect(at.right, lessThanOrEqualTo(360));
    for (final e in find.textContaining('500').hitTestable().evaluate()) {
      if (e.widget == tester.widget(price)) continue;
      final box = e.renderObject! as RenderBox, r = box.localToGlobal(Offset.zero) & box.size;
      expect(r.overlaps(at), isFalse, reason: '${(e.widget as Text).data} covers the price');
    }
    await a.close();
  });

  testWidgets('pop-ups are solid, their yes button is readable in every look, and they fit a phone', (tester) async {
    final a = AppOnScreen(tester), wrong = <String>[];
    await a.open('/', size: phone);
    // the bell's list, then Selling units: inside the screen (an overflow fails the test by itself)
    await tester.tap(find.byType(NotificationBell));
    await a.settle();
    await shot(tester, 'touch-bell');
    for (final e in find.byType(Text).hitTestable().evaluate()) {
      final r = tester.getRect(find.byWidget(e.widget));
      if (r.left < 0 || r.right > phone.width) wrong.add('the bell: "${(e.widget as Text).data}" runs off');
    }
    tester.state<NavigatorState>(find.byType(Navigator).first).maybePop();
    await a.settle();
    await a.goTo('/medicines');
    await tester.tap(find.text('Units').hitTestable().first);
    await a.settle();
    await shot(tester, 'touch-units');
    final units = find.byType(AlertDialog);
    expect(units, findsOneWidget);
    for (final e in find.descendant(of: units, matching: find.byType(TextField)).hitTestable().evaluate()) {
      final r = tester.getRect(find.byWidget(e.widget));
      if (r.left < 0 || r.right > phone.width || r.width < 48) wrong.add('Selling units: a box at $r');
    }
    tester.state<NavigatorState>(find.byType(Navigator).first).pop();
    await a.settle();
    for (final theme in allowedPalettes(null)) {
      await a.live(() => a.container.read(lookProvider.notifier).change((l) => l.copyWith(theme: theme.id)));
      await a.settle(4);
      final c = tester.element(find.byKey(const Key('appbar-page'))), t = Theme.of(c);
      if ((t.dialogTheme.backgroundColor?.a ?? 1) < 1) wrong.add('${theme.id}: a pop-up is see-through');
      if ((t.popupMenuTheme.color?.a ?? 1) < 1) wrong.add('${theme.id}: a menu is see-through');
      for (final danger in [false, true]) {
        confirmAction(c, 'Put the stock back?', 'Are you sure?', 'Put the stock back', danger: danger).ignore();
        await a.settle(4);
        final yes = tester.getRect(find.byKey(const Key('confirm-yes')));
        if (yes.left < 0 || yes.right > phone.width) wrong.add('${theme.id}: the button runs off');
        wrong.addAll([for (final x in await lowContrast(tester)) if (x.contains('Put the stock back') || x.contains('sure')) '${theme.id}: $x']);
        tester.state<NavigatorState>(find.byType(Navigator).first).pop();
        await a.settle(4);
      }
    }
    expect(wrong, isEmpty);
    await a.close();
  }, timeout: const Timeout(Duration(minutes: 5)));

  testWidgets('a tablet: Back in view beside the search, words whole, Edit in view, and the handle beside the card’s name', (tester) async {
    final a = AppOnScreen(tester);
    for (final (i, size) in const [Size(800, 1280), Size(1280, 800)].indexed) {
      if (i == 0) {
        await a.open('/', size: size);
      } else {
        tester.view.physicalSize = size;
        await a.goTo('/');
      }
      for (final e in find.byKey(const Key('grip-bar')).hitTestable().evaluate()) {
        final box = e.renderObject! as RenderBox, h = box.localToGlobal(Offset.zero) & box.size;
        for (final t in find.byType(Text).hitTestable().evaluate()) {
          final words = t.renderObject! as RenderBox;
          expect((words.localToGlobal(Offset.zero) & words.size).overlaps(h), isFalse, reason: 'the handle covers "${(t.widget as Text).data}" at $size');
        }
      }
      await a.goTo('/medicines');
      expect(find.byKey(const Key('nav-back')).hitTestable(), findsOneWidget);
      await a.goTo('/purchases');
      await shot(tester, 'touch-tablet-$i');
      expect(find.text('Edit').hitTestable(), findsWidgets);
      for (final w in ['Edit', 'View']) {
        for (final e in find.text(w).hitTestable().evaluate()) {
          final box = e.renderObject! as RenderBox, r = box.localToGlobal(Offset.zero) & box.size;
          expect(r.right, lessThanOrEqualTo(size.width));
          expect(r.height, lessThan(30), reason: '$w is broken over two lines');
        }
      }
    }
    await a.close();
  });
}
