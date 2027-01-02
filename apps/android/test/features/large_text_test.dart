// 1.63.1: the cards of a row are equally tall, the dashboard is never in the menu twice, and a role's permissions use the
// screen's width and reach their last line with large text, with whole tick boxes. Made-up pharmacy only.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/presentation/keys_host.dart';
import 'package:rxpos/core/presentation/widgets.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (size, text) in const [(Size(360, 740), 1.0), (Size(412, 915), 1.0), (Size(412, 915), 1.5), (Size(1280, 900), 1.0)]) {
    testWidgets('the figure cards of a row are equally tall at ${size.width.round()} wide, text $text', (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = text;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final a = AppOnScreen(tester);
      await a.open('/', size: size);
      final grids = find.byType(StatGrid);
      expect(grids, findsWidgets);
      await shot(tester, 'cards-${size.width.round()}-$text');
      var rows = 0;
      for (final g in grids.evaluate()) {
        final by = <double, Set<double>>{};
        for (final c in find.descendant(of: find.byWidget(g.widget), matching: find.byType(StatCard)).evaluate()) {
          final r = tester.getRect(find.byWidget(c.widget));
          (by[r.top] ??= {}).add(r.height.roundToDouble());
        }
        for (final h in by.values) {
          expect(h, hasLength(1));
        }
        rows += by.length;
      }
      expect(rows, greaterThan(0));
      expect(tester.takeException(), isNull);
      await a.close();
    });
  }

  testWidgets('a pinned dashboard is not in the menu twice; another pinned page is', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/');
    await a.live(() => a.container.read(deviceValueProvider(navPinsKey).notifier).set(jsonEncode(['/', '/customers'])));
    await a.settle();
    expect(find.byKey(const ValueKey('nav-pin-/customers')), findsOneWidget);
    expect(find.byKey(const ValueKey('nav-pin-/')), findsNothing);
    await a.close();
  });

  for (final (size, text, columns) in const [(Size(360, 740), 1.0, 1), (Size(360, 740), 2.0, 1), (Size(1280, 800), 1.3, 3)]) {
    testWidgets('a role\'s permissions at ${size.width.round()} wide, text $text: to the last line', (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = text;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final a = AppOnScreen(tester);
      await a.open('/users', size: size);
      await tester.tap(find.textContaining('Roles & permissions').first);
      await a.settle();
      // further down the page when the text is large
      for (var i = 0; i < 20 && find.text('Edit permissions').evaluate().isEmpty; i++) {
        await tester.drag(find.byType(Scrollable).hitTestable().last, const Offset(0, -250));
        await a.settle(2);
      }
      final edit = find.text('Edit permissions').first;
      await tester.ensureVisible(edit);
      await a.settle(2);
      await tester.tap(edit);
      await a.until(find.byKey(const Key('role-name')));
      await a.settle(6); // the pop-up has come up
      await shot(tester, 'role-${size.width.round()}-$text');
      final dialog = find.byType(AlertDialog), save = find.text('Save role');
      expect(tester.getRect(save).bottom, lessThanOrEqualTo(size.height));
      expect(tester.getRect(find.descendant(of: dialog, matching: find.byType(ListView))).bottom, lessThanOrEqualTo(tester.getRect(save).top));
      final cards = find.descendant(of: dialog, matching: find.byType(Card));
      final top = tester.getRect(cards.first).top;
      expect({for (final c in cards.evaluate()) if ((tester.getRect(find.byWidget(c.widget)).top - top).abs() < 1) tester.getRect(find.byWidget(c.widget)).left}, hasLength(greaterThanOrEqualTo(columns)));
      final last = find.descendant(of: dialog, matching: find.text('Restore default settings'));
      await tester.dragUntilVisible(last, find.descendant(of: dialog, matching: find.byType(ListView)), const Offset(0, -300), maxIteration: 80);
      await a.settle(2);
      final ticks = {for (final c in find.descendant(of: dialog, matching: find.byType(Checkbox)).evaluate()) tester.getSize(find.byWidget(c.widget))};
      expect(ticks, hasLength(1));
      expect(tester.takeException(), isNull);
      await a.close();
    });
  }
}
