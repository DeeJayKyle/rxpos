// The dashboard as a home screen (src/components/HomeScreen.tsx): its rules, and the real page arranged by hand.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/theme/behaviour.dart';
import 'package:rxpos/features/dashboard/domain/home_layout.dart';
import 'package:rxpos/features/dashboard/presentation/clean_parts.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const seller = {'dashboard', 'pos.sell', 'inventory.view'};

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  List<HomeWidget> catalogue(bool money) => homeCatalogue([for (final w in dashWidgets) (w.$1, w.$2)], money: money, sales: salesCards);

  test('the widgets a person starts with: today’s, and none about sales or money without that right', () {
    expect(HomeLayout.of(catalogue(true), const {}).order, ['clock', 'w-sales', 'w-low', 'w-expiry', 'chart', 'top', 'health', 'recent']);
    expect(HomeLayout.of(catalogue(false), const {}).order, ['clock', 'w-low', 'w-expiry', 'health']);
    // a saved sales widget does not come back through the saved order
    expect(HomeLayout.of(catalogue(false), const {'order': ['w-sales', 'chart', 'clock', 'gone', 'clock']}).order, ['clock']);
    // someone who took every widget off keeps an empty screen
    expect(HomeLayout.of(catalogue(true), const {'order': <String>[]}).order, isEmpty);
  });

  test('sizes: the starting ones, a saved one, and an unknown one put right; the button goes S, M, L, S', () {
    final l = HomeLayout.of(catalogue(true), const {'sizes': {'chart': 's', 'top': 'huge'}});
    expect([l.sizes['chart'], l.sizes['top'], l.sizes['clock'], l.sizes['figures']], ['s', 'm', 's', 'l']);
    expect([l.next('chart')['chart'], l.next('top')['top'], l.next('figures')['figures']], ['m', 'l', 's']);
  });

  test('moving and the grid without holes', () {
    const l = HomeLayout(['a', 'b', 'c'], {});
    expect(l.step('a', 1), ['b', 'a', 'c']);
    expect(l.step('a', -1), ['a', 'b', 'c']);
    expect(l.dropOn('c', 'a'), ['c', 'a', 'b']);
    expect(l.dropOn('a', 'c'), ['b', 'a', 'c']);
    expect(denseRows(['s1', 'l1', 's2', 'm1'], (x) => const {'s': 3, 'm': 6, 'l': 12}[x[0]]!, 12), [['s1', 's2', 'm1'], ['l1']]);
  });

  Future<void> open(AppOnScreen a, Size size, {Map<String, Object?>? home, Set<String>? can}) async {
    await a.open('/', size: size, can: can);
    if (home != null) await a.live(() => a.container.read(deviceValueProvider('dash').notifier).set(jsonEncode({'home': home})));
    await a.live(() => a.container.read(deviceValueProvider(behaviourKey).notifier).set(jsonEncode({'home': true})));
    await a.settle();
  }

  Finder widgets() => find.byWidgetPredicate((w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('home-') && !(w.key! as ValueKey<String>).value.contains('do'));
  List<String> order(WidgetTester t) => [for (final e in widgets().evaluate()) (e.widget.key! as ValueKey<String>).value.substring(5)];

  testWidgets('arranging on a phone: hold, take off, add back, move and drag; it stays after opening again', (tester) async {
    final a = AppOnScreen(tester);
    await open(a, const Size(400, 860));
    await a.until(find.byKey(const Key('edit-home')));
    expect(find.byKey(const Key('choose-cards')), findsNothing);
    expect(find.byKey(const Key('home-dock')), findsNothing, reason: 'a phone has its bottom bar');
    await shot(tester, 'home-phone');
    await tester.ensureVisible(find.byKey(const ValueKey('home-clock')));
    await a.settle();
    await tester.longPress(find.byKey(const ValueKey('home-clock')));
    await a.settle();
    expect(find.byKey(const Key('home-done')), findsOneWidget);
    await shot(tester, 'home-phone-edit');
    expect(find.byKey(const Key('size-clock')), findsOneWidget);
    expect(find.byKey(const Key('size-chart')), findsNothing, reason: 'a chart is always the whole width of a phone');
    await tester.tap(find.byKey(const Key('remove-clock')));
    await a.settle();
    expect(find.byKey(const ValueKey('home-clock')), findsNothing);
    await tester.tap(find.byKey(const Key('later-w-sales')));
    await a.settle();
    expect(order(tester).take(2), ['w-low', 'w-sales']);
    final from = tester.getCenter(find.byKey(const ValueKey('home-w-sales'))), to = tester.getCenter(find.byKey(const ValueKey('home-w-low')));
    final g = await tester.startGesture(from + const Offset(0, 40));
    await tester.pump(const Duration(milliseconds: 300));
    await g.moveTo(Offset.lerp(from, to, .5)!);
    await tester.pump();
    await g.moveTo(to);
    await tester.pump();
    await g.up();
    await a.settle();
    expect(order(tester).take(2), ['w-sales', 'w-low']);
    await tester.ensureVisible(find.byKey(const Key('add-widget')));
    await a.settle();
    await tester.tap(find.byKey(const Key('add-widget')));
    await a.settle();
    await tester.tap(find.byKey(const Key('add-clock')));
    await a.settle();
    await tester.tap(find.byKey(const Key('home-done')));
    await a.settle();
    final saved = (jsonDecode(a.container.read(deviceValueProvider('dash')).value!) as Map)['home'] as Map;
    expect((saved['order'] as List).last, 'clock');
    expect((saved['order'] as List).take(2), ['w-sales', 'w-low']);
    await a.close();
  });

  testWidgets('a tablet has the dock, with only the pages the person may open', (tester) async {
    final a = AppOnScreen(tester);
    await open(a, const Size(1400, 900), can: seller);
    await a.until(find.byKey(const Key('home-dock')));
    expect(find.byKey(const Key('dock-/pos')), findsOneWidget);
    expect(find.byKey(const Key('dock-/reports')), findsNothing);
    expect(find.byKey(const Key('period-chips')), findsNothing);
    expect(order(tester), ['clock', 'w-low', 'w-expiry', 'health']);
    await tester.tap(find.byKey(const Key('dock-/inventory')));
    await a.settle();
    expect(GoRouter.of(tester.element(find.byType(Scaffold).first)).state.uri.path, '/inventory');
    await a.close();
  });

  testWidgets('the whole home screen on a tablet', (tester) async {
    final a = AppOnScreen(tester);
    await open(a, const Size(1400, 1000));
    await a.until(find.byKey(const Key('home-dock')));
    await shot(tester, 'home-tablet');
    await tester.tap(find.byKey(const Key('edit-home')));
    await a.settle();
    await shot(tester, 'home-tablet-edit');
    await a.close();
  });

  for (final (name, size) in const [('small phone', Size(360, 640)), ('phone on its side', Size(860, 400)), ('tablet', Size(1340, 900))]) {
    for (final s in homeSizes) {
      testWidgets('every widget fits in size $s on a $name', (tester) async {
        final a = AppOnScreen(tester), all = catalogue(true);
        await open(a, size, home: {'order': [for (final w in all) w.$1], 'sizes': {for (final w in all) w.$1: s}});
        await a.until(find.byKey(const Key('edit-home')));
        for (var i = 0; i < 14; i++) {
          await tester.drag(find.byType(Scrollable).last, const Offset(0, -500), warnIfMissed: false);
          await a.settle(2);
        }
        expect(tester.takeException(), isNull);
        await tester.pump();
        await a.close();
      });
    }
  }
}
