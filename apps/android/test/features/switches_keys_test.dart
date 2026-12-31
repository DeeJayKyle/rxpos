// The switches the RxPOS owner sets for a pharmacy (src/access.ts FEATURES) and every shortcut (src/keymap.ts), each
// tried on the real app.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/presentation/keymap.dart';
import 'package:rxpos/core/presentation/list_controls.dart';
import 'package:rxpos/features/sales_pos/presentation/fkey_bar.dart';
import 'package:rxpos/features/search/presentation/search_window.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  String at(WidgetTester t) => GoRouter.of(t.element(find.byType(Scaffold).first)).routerDelegate.currentConfiguration.uri.path;
  Future<void> go(AppOnScreen a, String to) async {
    GoRouter.of(a.tester.element(find.byType(Scaffold).first)).go(to);
    await a.settle(14);
  }

  final keys = {for (final a in keyActions) a.$1: a.$4};
  LogicalKeyboardKey key(String k) => switch (k) {
        'F2' => LogicalKeyboardKey.f2, 'F3' => LogicalKeyboardKey.f3, 'F4' => LogicalKeyboardKey.f4, 'F6' => LogicalKeyboardKey.f6, 'F7' => LogicalKeyboardKey.f7,
        'ArrowDown' => LogicalKeyboardKey.arrowDown, 'ArrowUp' => LogicalKeyboardKey.arrowUp, 'ArrowLeft' => LogicalKeyboardKey.arrowLeft, 'ArrowRight' => LogicalKeyboardKey.arrowRight,
        'Home' => LogicalKeyboardKey.home, 'End' => LogicalKeyboardKey.end, 'Enter' => LogicalKeyboardKey.enter, 'Delete' => LogicalKeyboardKey.delete, 'Escape' => LogicalKeyboardKey.escape,
        ' ' => LogicalKeyboardKey.space, '/' => LogicalKeyboardKey.slash,
        _ => LogicalKeyboardKey(k.toLowerCase().codeUnitAt(0)),
      };

  /// Presses the default key of an action
  Future<void> press(AppOnScreen a, String id) async {
    final t = a.tester, k = keys[id]!;
    if (k == '?') {
      await t.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
      await t.sendKeyEvent(LogicalKeyboardKey.slash);
      await t.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    } else if (k.contains('+')) {
      final [m, x] = k.split('+');
      final mod = m == 'Alt' ? LogicalKeyboardKey.altLeft : LogicalKeyboardKey.controlLeft;
      await t.sendKeyDownEvent(mod);
      await t.sendKeyEvent(key(x));
      await t.sendKeyUpEvent(mod);
    } else {
      for (final x in k == ' ' ? [k] : k.split(' ')) {
        await t.sendKeyEvent(key(x));
        await t.pump(const Duration(milliseconds: 50));
      }
    }
    await a.settle(14);
  }

  testWidgets('every page shortcut opens its page; search, help, back, forward and pin', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/calendar', size: const Size(1400, 900));
    for (final (id, _, group, _) in keyActions) {
      if (group != 'Pages') continue;
      await go(a, '/calendar');
      await press(a, id);
      expect(at(tester), id.substring(3), reason: '${keys[id]}');
      expect(find.byKey(const Key('no-access')), findsNothing);
    }
    await go(a, '/customers');
    await go(a, '/suppliers');
    await press(a, 'back');
    expect(at(tester), '/customers');
    await press(a, 'forward');
    expect(at(tester), '/suppliers');
    await press(a, 'pin');
    expect(find.byKey(const ValueKey('nav-pin-/suppliers')), findsOneWidget);
    await press(a, 'help');
    expect(find.text('Keyboard and mouse'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Close'));
    await a.settle();
    await press(a, 'palette');
    expect(find.byType(SearchWindow), findsOneWidget);
    await a.close();
  });

  testWidgets('every list shortcut on the clients: move, open, edit, tick, tick all, untick, add, search, delete', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/customers', size: const Size(1400, 900));
    await a.until(find.byType(ListControls));
    final ids = tester.widget<ListControls>(find.byType(ListControls)).ids;
    Finder ticked() => find.byWidgetPredicate((w) => w is Checkbox && w.value == true);
    Future<String> opened(String id) async {
      await press(a, id);
      final title = tester.widget<Text>(find.textContaining(RegExp('^Edit ')).last).data!;
      await tester.tap(find.text('Cancel').last);
      await a.settle();
      return title;
    }

    await press(a, 'list:down');
    final first = await opened('list:open');
    await press(a, 'list:down');
    final second = await opened('list:edit');
    expect(second, isNot(first));
    await press(a, 'list:up');
    expect(await opened('list:open'), first);
    await press(a, 'list:last');
    expect(await opened('list:open'), isNot(first));
    await press(a, 'list:first');
    expect(await opened('list:open'), first);
    await press(a, 'list:tick');
    expect(find.text('1 selected'), findsOneWidget);
    await press(a, 'list:all');
    expect(find.text('${ids.length} selected'), findsOneWidget);
    await press(a, 'list:clear');
    expect(ticked(), findsNothing);
    await press(a, 'list:delete');
    expect(find.byType(Dialog), findsNothing, reason: 'a client can’t be deleted, as in today’s app');
    await press(a, 'list:new');
    expect(find.byType(Dialog), findsWidgets);
    await tester.tap(find.text('Cancel').last);
    await a.settle();
    await press(a, 'list:search');
    expect(tester.widget<ListControls>(find.byType(ListControls)).search!.hasFocus, isTrue);
    await a.close();
  });

  testWidgets('Delete on the loans: the highlighted one, or the ticked ones, after asking', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/loans', size: const Size(1400, 900), change: (d) async {
      for (final n in ['Sample Bank', 'Pretend Sacco', 'Invented Fund']) {
        d.put('loans', {'id': 'l-$n', 'lender': n, 'party': n, 'name': n, 'amount': 1000, 'paid': 0, 'date': '2026-12-01', 'type': 'taken'});
      }
    });
    await a.until(find.byType(ListControls));
    final before = (await a.rows('loans')).length;
    await press(a, 'list:down');
    await press(a, 'list:delete');
    await shot(tester, 'delete-key');
    expect(find.textContaining('Delete this'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Delete'));
    await a.settle();
    expect((await a.rows('loans')).length, before - 1);
    await press(a, 'list:all');
    expect(find.textContaining('${before - 1} ticked'), findsOneWidget);
    await press(a, 'list:clear');
    expect(find.textContaining(' ticked'), findsNothing);
    await a.close();
  });

  // each switch, and the pages it takes away
  const pages = {
    'wholesale': ['/pos/wholesale'], 'proformas': ['/proformas'], 'prescriptions': ['/prescriptions'], 'reminders': ['/reminders', '/messages'], 'chat': ['/chat'],
    'drugInfo': ['/drug-info', '/quiz'], 'ai': ['/scan'],
    'finance': ['/expenses', '/expense-categories', '/banks', '/bank-tx', '/loans', '/debtors', '/creditors', '/cash-book', '/payroll'],
  };
  Future<void> off(AppOnScreen a, String f) async {
    await a.live(() => a.store.update((d) async => d.put('license', {'id': 'license', 'features': {f: false}})));
    await a.settle();
  }

  for (final e in pages.entries) {
    testWidgets('${e.key} switched off: its pages say so, by link too, and are not in the menu; the rest stay', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/calendar', size: const Size(1400, 900));
      await go(a, e.value.first);
      expect(find.byKey(const Key('no-access')), findsNothing);
      await go(a, '/calendar');
      await off(a, e.key);
      for (final p in e.value) {
        await go(a, p);
        expect(find.byKey(const Key('no-access')), findsOneWidget, reason: p);
        expect(find.byKey(ValueKey('nav-$p')), findsNothing);
      }
      if (e.key == 'chat') await shot(tester, 'no-access');
      await go(a, '/customers');
      expect(find.byKey(const Key('no-access')), findsNothing);
      if (e.key == 'wholesale') {
        await go(a, '/pos');
        await press(a, 'go:/pos/wholesale');
        expect(at(tester), '/pos', reason: 'F3 does nothing');
        if (find.byType(FKeyBar).evaluate().isNotEmpty) expect(tester.widget<FKeyBar>(find.byType(FKeyBar)).items.any((x) => x.label == 'Wholesale'), isFalse);
      }
      if (e.key == 'ai') {
        await go(a, '/quiz');
        expect(tester.takeException(), isNull);
      }
      await a.close();
    });
  }

  testWidgets('the built-in catalogue switched off leaves only the pharmacy’s own medicines', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/medicines');
    int count() => a.container.read(medicineListProvider).value!.products.length;
    final own = (await a.rows('products')).where((p) => p['kit'] == null).length, all = count();
    expect(all, greaterThan(9000));
    await off(a, 'catalog');
    expect(count(), lessThanOrEqualTo(own));
    expect(count(), greaterThan(100));
    await a.close();
  });

  testWidgets('a page the role may not open says so when a link leads there; one that may be switched on says where', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/calendar', size: const Size(400, 860), can: const {'dashboard', 'pos.sell'});
    for (final p in ['/users', '/reports', '/expenses', '/settings', '/inventory']) {
      await go(a, p);
      expect(find.byKey(const Key('no-access')), findsOneWidget, reason: p);
    }
    await tester.tap(find.text('Go to the dashboard'));
    await a.settle();
    expect(at(tester), '/');
    await a.close();
    final b = AppOnScreen(tester);
    await b.open('/deliveries');
    await b.live(() => b.store.update((d) async => d.saveSettings({...await b.store.settingsRecord(), 'homeDeliveries': false})));
    await b.settle();
    expect(find.text('Open Settings'), findsOneWidget);
    await b.close();
  });

  test('the till’s key bar shows this device’s keys, and leaves out what is switched off', () {
    List<String> bar(KeyMap m, [Map<String, bool> f = const {}]) => [for (final k in fkeyItems(can: (_) => true, keys: m, features: f)) '${k.key} ${k.label}'];
    expect(bar(KeyMap(null)), ['F3 Wholesale', 'F4 Add stock', 'F6 Sales', 'F7 Inventory', 'F10 Proforma']);
    expect(bar(KeyMap('{"go:/sales":"","go:/inventory":"G I"}'), {'wholesale': false}), ['F4 Add stock', 'G then I Inventory', 'F10 Proforma']);
  });
}
