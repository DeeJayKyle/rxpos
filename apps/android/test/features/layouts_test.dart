// Each person's table and tab layouts (core/layout/layouts.dart): the rules, and the real pages arranged by hand.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/layout/layouts.dart';
import 'package:rxpos/core/presentation/table_kit.dart';
import 'package:rxpos/core/rules/js.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  group('which layout wins', () {
    const a = Layouts({'columns': {'sales': {'hidden': ['phone']}}, 'layoutAt': 100});
    test('the newest, and nothing is sent when they are the same or there is nothing yet', () {
      expect(layoutStep(const Layouts(), null), LayoutStep.nothing);
      expect(layoutStep(a, null), LayoutStep.send);
      expect(layoutStep(a, Layouts({...a.all, 'layoutAt': 900})), LayoutStep.nothing);
      expect(layoutStep(a, const Layouts({'columns': <String, Object?>{}, 'layoutAt': 50})), LayoutStep.send);
      expect(layoutStep(a, const Layouts({'columns': <String, Object?>{}, 'layoutAt': 100})), LayoutStep.take);
      expect(layoutStep(const Layouts(), a), LayoutStep.take);
    });
    test('a change is newer than what it changes, even with a clock that is behind; tables this app does not know stay', () {
      const there = Layouts({'columns': {'addstock': {'order': ['x']}}, 'layoutAt': 5000});
      final here = there.put('sorts', 'sales', {'by': 'total', 'dir': -1}, now: 10);
      expect(here.at, 5001);
      expect(here.of('columns', 'addstock'), {'order': ['x']});
      expect(layoutStep(here, there), LayoutStep.send);
    });
  });

  test('moving: a column dropped on another takes its place, from either side', () {
    expect(moved(['a', 'b', 'c', 'd'], 'a', 'c'), ['b', 'c', 'a', 'd']);
    expect(moved(['a', 'b', 'c', 'd'], 'd', 'b'), ['a', 'd', 'b', 'c']);
    expect(moved(['a', 'b'], 'x', 'b'), ['a', 'b']);
  });

  test('tabs: the saved order, new tabs at the end, the open one never hidden', () {
    final t = orderedTabs({'order': ['c', 'gone', 'a'], 'hidden': ['a', 'b']}, ['a', 'b', 'c', 'd'], 'b');
    expect(t.shown, ['c', 'b', 'd']);
    expect(t.hidden, 1);
  });

  Future<Rec?> kept(AppOnScreen a) async => (await a.rows('prefs')).where((x) => x['id'] == 'u:mu-u1').firstOrNull;
  List<String> heads(WidgetTester t) => [for (final c in t.widget<TableHead>(find.byType(TableHead)).cols.shown) c.id];

  testWidgets('Sales History: a column hidden, moved, widened and sorted is kept with the person', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/sales', size: const Size(1400, 900));
    await a.until(find.byType(TableHead));
    expect(heads(tester), ['number', 'date', 'customer', 'phone', 'payment', 'status', 'total', 'cashier']);
    expect(await kept(a), isNull);
    await tester.tap(find.byKey(const Key('columns-sales')));
    await a.settle();
    await tester.tap(find.descendant(of: find.byKey(const Key('col-Phone')), matching: find.byType(Checkbox)));
    await a.settle();
    await shot(tester, 'columns-dialog');
    await tester.tap(find.text('Done'));
    await a.settle();
    expect(heads(tester), ['number', 'date', 'customer', 'payment', 'status', 'total', 'cashier']);

    Rect head(String id) {
      final h = tester.widget<TableHead>(find.byType(TableHead)).cols.shown.firstWhere((c) => c.id == id).title;
      return tester.getRect(find.byKey(ValueKey('resize-$h')));
    }

    // hold "Total" and drop it on "Date"
    final from = head('total').centerLeft - const Offset(40, 0), to = head('date').centerLeft - const Offset(40, 0);
    final g = await tester.startGesture(from);
    await tester.pump(const Duration(milliseconds: 700));
    await g.moveTo(Offset.lerp(from, to, .5)!);
    await tester.pump();
    await g.moveTo(to);
    await tester.pump();
    await g.up();
    await a.settle();
    expect(heads(tester), ['number', 'total', 'date', 'customer', 'payment', 'status', 'cashier']);

    // drag the right edge of "Customer" 60 px
    final edge = head('customer');
    await tester.dragFrom(edge.center, const Offset(60, 0));
    await a.settle();
    expect(head('customer').right - head('date').right, closeTo(edge.right - head('date').right + 60, 45));

    // a tap on the heading still sorts
    await tester.tapAt(head('total').centerLeft - const Offset(40, 0));
    await a.settle();
    await shot(tester, 'columns-arranged');
    for (var i = 0; i < 3 && await kept(a) == null; i++) {
      await tester.pump(const Duration(milliseconds: 1600));
      await a.settle();
    }
    await tester.pump(const Duration(milliseconds: 3100));
    await a.settle();
    final r = (await kept(a))!;
    expect(r['userId'], 'mu-u1');
    expect(rec(rec(r['columns'])['sales'])['hidden'], ['phone']);
    expect((rec(rec(r['columns'])['sales'])['order'] as List).take(3), ['number', 'total', 'date']);
    expect(rec(rec(r['sorts'])['sales']), {'by': 'total', 'dir': 1});
    await a.close();
  });

  testWidgets('a layout from the person’s other device shows here at once; someone else’s does not', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/sales', size: const Size(1400, 900));
    await a.until(find.byType(TableHead));
    await a.live(() => a.store.update((d) async => d.put('prefs', {'id': 'u:mu-u2', 'userId': 'mu-u2', 'columns': {'sales': {'hidden': ['cashier']}}, 'layoutAt': 9})));
    await a.settle();
    expect(heads(tester), contains('cashier'));
    await a.live(() => a.store.update((d) async => d.put('prefs', {
          'id': 'u:mu-u1', 'userId': 'mu-u1', 'columns': {'sales': {'order': ['number', 'cashier', 'date'], 'hidden': ['phone', 'status']}, 'addstock': {'hidden': ['x']}},
          'sorts': {'sales': {'by': 'cashier', 'dir': -1}}, 'tabs': <String, Object?>{}, 'layoutAt': 9,
        })));
    await a.settle();
    expect(heads(tester), ['number', 'cashier', 'date', 'customer', 'payment', 'total']);
    // nothing is written back
    await tester.pump(const Duration(seconds: 4));
    await a.settle();
    expect((await kept(a))!['layoutAt'], 9);
    await a.close();
  });

  testWidgets('a held tab can be hidden and brought back; the open tab cannot be hidden', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/expenses', size: const Size(400, 860));
    await a.until(find.byKey(const Key('hub-tabs')));
    final tabs = find.byWidgetPredicate((w) => w.key is ValueKey<String> && RegExp(r'^hub-/').hasMatch((w.key! as ValueKey<String>).value));
    final before = tabs.evaluate().length, other = 'hub-/payroll';
    await tester.longPress(find.byKey(const ValueKey('hub-/expenses')));
    await a.settle();
    expect(tester.widget<PopupMenuItem<VoidCallback>>(find.ancestor(of: find.text('Hide Expenses'), matching: find.byType(PopupMenuItem<VoidCallback>))).enabled, isFalse);
    await shot(tester, 'tab-menu');
    await tester.tapAt(const Offset(200, 700));
    await a.settle();
    await tester.ensureVisible(find.byKey(ValueKey(other)));
    await a.settle();
    await tester.longPress(find.byKey(ValueKey(other)));
    await a.settle();
    await tester.tap(find.textContaining('Hide '));
    await a.settle();
    expect(tabs.evaluate().length, before - 1);
    await tester.ensureVisible(find.byKey(const ValueKey('hub-/expenses')));
    await a.settle();
    await tester.longPress(find.byKey(const ValueKey('hub-/expenses')));
    await a.settle();
    await tester.tap(find.text('Show hidden tabs (1)'));
    await a.settle();
    expect(tabs.evaluate().length, before);
    await a.close();
  });

  for (final page in ['/medicines', '/inventory', '/customers', '/suppliers', '/purchases', '/stock-card', '/quick-edit']) {
    testWidgets('$page draws its table with every column shown and with the second one hidden', (tester) async {
      final a = AppOnScreen(tester);
      await a.open(page, size: const Size(1400, 900));
      if (page != '/quick-edit') {
        await a.until(find.byType(TableHead));
        final c = tester.widget<TableHead>(find.byType(TableHead)).cols, n = c.shown.length;
        c.toggle(c.order[1]);
        await a.settle();
        expect(heads(tester).length, n - 1);
      }
      expect(tester.takeException(), isNull);
      await a.close();
    });
  }
}
