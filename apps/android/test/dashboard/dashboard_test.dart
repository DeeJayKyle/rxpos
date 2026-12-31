// The dashboard for each role (src/pages/Dashboard.tsx): which cards show, what stays hidden, the stock warnings, older
// history from the cloud and the reorder levels someone approves. Fictional pharmacy. With RXPOS_SHOTS=<folder> the
// pages with every card are saved as pictures.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/app.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/core/sync/older_history.dart';
import 'package:rxpos/core/sync/sync_config.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/dashboard/application/stock_watch.dart';
import 'package:rxpos/features/dashboard/presentation/clean_parts.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/madeup/madeup.dart';
import 'package:rxpos/features/storage/application/weather_controller.dart';

import '../shots.dart';
import '../pretend_net.dart';

class _Silent extends Sounds {
  _Silent(super.ref);
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async {}
}

void main() {
  setUp(pretendNet);
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  late AppDatabase db;
  setUp(() => db = AppDatabase(NativeDatabase.memory()));

  Future<void> settle(WidgetTester tester, [int n = 10]) async {
    for (var i = 0; i < n; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
      await tester.pump(const Duration(milliseconds: 150));
    }
  }

  /// The made-up pharmacy, opened by someone with exactly [can] (null: the administrator).
  Future<ProviderContainer> open(WidgetTester tester, {Set<String>? can, Size size = const Size(1280, 6000), Map<String, Object?>? dash, FutureOr<void> Function(Edit d)? change}) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final asset = File(madeUpAsset).readAsStringSync();
    await tester.pumpWidget(ProviderScope(overrides: [
      appDatabaseProvider.overrideWithValue(db),
      madeUpAssetProvider.overrideWithValue(() async => asset),
      soundsProvider.overrideWith(_Silent.new),
      engageOnProvider.overrideWithValue(false),
      gpsPositionProvider.overrideWithValue(() async => null),
      if (can != null) permissionsProvider.overrideWith((ref) => Stream.value(can)),
    ], child: const RxposApp()));
    for (var i = 0; i < 200 && find.byKey(const Key('made-up')).evaluate().isEmpty; i++) {
      await settle(tester, 1);
    }
    await tester.tap(find.byKey(const Key('made-up')));
    for (var i = 0; i < 200 && find.byKey(const Key('greeting')).evaluate().isEmpty; i++) {
      await settle(tester, 1);
    }
    final box = ProviderScope.containerOf(tester.element(find.byKey(const Key('greeting'))));
    // written while the app keeps running: its own reads and these writes take turns on the one database
    var saved = false;
    unawaited(() async {
      if (change != null) await RecordStore(db).update(change);
      if (dash != null) await box.read(deviceValueProvider('dash').notifier).set(jsonEncode(dash));
      saved = true;
    }());
    for (var i = 0; i < 100 && !saved; i++) {
      await settle(tester, 1);
    }
    expect(saved, isTrue);
    await settle(tester);
    return box;
  }

  Future<void> close(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));
    await tester.runAsync(db.close);
  }

  Finder card(String id) => find.byKey(ValueKey('widget-$id'));

  for (final (name, size) in [('phone', const Size(360, 9500)), ('tablet', const Size(1280, 4200))]) {
    testWidgets('every card fits a $name, with its own figures', (tester) async {
      final day = DateTime.now().toUtc(), at = day.toIso8601String();
      await open(tester, size: size, dash: {'period': '1m', 'shown': [for (final w in dashWidgets) w.$1]}, change: (d) {
        d.put('shifts', {'id': 'sh1', 'user': 'Ben Counter', 'openedAt': at, 'branchId': 'main'});
        d.put('sales', {'id': 'z1', 'number': 'R-900', 'date': at, 'branchId': 'main', 'cashier': 'Ben Counter', 'payment': 'MTN Mobile Money', 'momo': {'txid': 'TX-77'}, 'total': 42000, 'subtotal': 42000, 'paid': 42000, 'status': 'completed', 'items': <Object>[]});
        d.put('sales', {'id': 'z2', 'number': 'R-901', 'date': at, 'branchId': 'main', 'cashier': 'Ben Counter', 'returnOf': 'z1', 'payment': 'Cash', 'total': -2000, 'subtotal': -2000, 'paid': -2000, 'status': 'completed', 'items': <Object>[]});
        d.put('anomalies', {'id': 'a1', 'kind': 'stock-loss', 'saleNumber': 'ADJ-4', 'saleDate': at, 'detail': '40 taken off by hand', 'amount': 90000, 'cashier': 'Ben Counter', 'branchId': 'main'});
      });
      expect(tester.takeException(), isNull);
      for (final w in dashWidgets) {
        if (!const {'promote', 'weather'}.contains(w.$1)) expect(card(w.$1), findsOneWidget, reason: w.$1);
      }
      expect(find.text('Big stock loss by hand', findRichText: true).evaluate().length + find.textContaining('Big stock loss by hand').evaluate().length, greaterThan(0));
      expect(find.descendant(of: card('whosin'), matching: find.text('Ben Counter')), findsOneWidget);
      expect(find.descendant(of: card('momo'), matching: find.textContaining('TX-77')), findsOneWidget);
      // a part return is not another sale
      expect(find.descendant(of: card('staffboard'), matching: find.textContaining('Ben Counter  1 sale', findRichText: true)), findsOneWidget);
      expect(find.byKey(const Key('shrinkage')), findsOneWidget);
      await shot(tester, 'cards-$name');
      await close(tester);
    });
  }

  testWidgets('the owner’s six cards at first, on a phone too; a phone hides nothing behind them', (tester) async {
    await open(tester);
    for (final w in dashWidgets) {
      expect(card(w.$1), w.$4 && w.$1 != 'checks' ? findsOneWidget : findsNothing, reason: w.$1);
    }
    expect(find.byKey(const Key('period-chips')), findsOneWidget);
    await close(tester);
  });

  testWidgets('without sales and money: no money anywhere, stock cards instead; only what they may do', (tester) async {
    await open(tester, can: {'dashboard', 'pos.sell', 'inventory.view'}, dash: {'period': '1m'});
    expect(find.byKey(const Key('period-chips')), findsNothing);
    for (final id in ['health', 'alertcentre', 'sellfirst', 'alerts', 'totals']) {
      expect(card(id), findsOneWidget, reason: id);
    }
    salesCards.map(card).forEach((f) => expect(f, findsNothing));
    expect(find.descendant(of: find.byType(DashCard), matching: find.textContaining('UGX', findRichText: true)), findsNothing, reason: 'no amounts');
    expect(find.text('Out of stock (medicines you keep)'), findsNothing, reason: 'ordering is not theirs');
    // Choose cards offers no sales card either
    await tester.tap(find.byKey(const Key('choose-cards')));
    await settle(tester);
    expect(find.byKey(const ValueKey('w-health')), findsOneWidget);
    expect(find.byKey(const ValueKey('w-figures')), findsNothing);
    await close(tester);
  });

  testWidgets('a saved choice from someone with the right shows no sales to someone without it', (tester) async {
    await open(tester, can: {'dashboard'}, dash: {'shown': ['figures', 'momo', 'health'], 'order': ['figures', 'momo', 'health']});
    expect(card('figures'), findsNothing);
    expect(card('momo'), findsNothing);
    expect(card('health'), findsOneWidget);
    await close(tester);
  });

  testWidgets('without the Dashboard: a greeting and the pages this person may open', (tester) async {
    await open(tester, can: {'pos.sell', 'shifts'}, size: const Size(360, 740));
    // a seller lands on the till; Home is still there
    expect(find.byType(DashCard), findsNothing);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/');
    await settle(tester);
    expect(find.byKey(const ValueKey('home-/pos')), findsOneWidget);
    expect(find.byKey(const ValueKey('home-/shifts')), findsOneWidget);
    expect(find.byKey(const ValueKey('home-/customers')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('home-/shifts')));
    await settle(tester);
    expect(tester.takeException(), isNull);
    await close(tester);
  });

  testWidgets('sold below zero on two devices: said on a dashboard that never chose its cards, with who sold it', (tester) async {
    final now = DateTime.now().toUtc();
    final box = await open(tester, change: (d) {
      d.put('products', {'id': 'zz', 'name': 'Testamol 10mg', 'price': 100, 'cost': 60, 'reorder': 0});
      for (final (i, (type, qty, who, ref)) in [('Purchase', 5, 'Tia', 'P-1'), ('Sale', -4, 'Ben Counter', 'R-1'), ('Sale', -3, 'Cara Counter', 'R-2')].indexed) {
        d.put('movements', {'id': 'zm$i', 'productId': 'zz', 'batchId': null, 'type': type, 'qty': qty, 'user': who, 'ref': ref, 'branchId': 'main', 'date': now.subtract(Duration(hours: 9 - i)).toIso8601String()});
      }
    });
    expect(find.textContaining('Testamol 10mg is at -2: Ben Counter (R-1) and Cara Counter (R-2)'), findsOneWidget);
    expect(box.read(stockWatchProvider).value!.gap, isNull, reason: 'a delivery came in today');
    expect(find.byKey(const Key('shrinkage')), findsNothing, reason: 'only the notices, not the card');
    await close(tester);
  });

  testWidgets('reorder levels: nothing changes until someone approves; an unticked one stays; Not this week waits', (tester) async {
    final box = await open(tester);
    final before = {for (final p in (await tester.runAsync(() => RecordStore(db).rows('products')))!) '${p['id']}': p['reorder']};
    GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/reorder');
    await settle(tester, 20);
    expect(find.byKey(const Key('levels-due')), findsOneWidget);
    await tester.tap(find.descendant(of: find.byKey(const Key('levels-due')), matching: find.text('Review')));
    await settle(tester);
    final ticks = find.byType(CheckboxListTile);
    final keep = (tester.widget<CheckboxListTile>(ticks.first).key! as ValueKey<String>).value.substring(6), other = (tester.widget<CheckboxListTile>(ticks.at(1)).key! as ValueKey<String>).value.substring(6);
    Future<Map<String, Object?>> levels() async => {for (final p in (await tester.runAsync(() => RecordStore(db).rows('products')))!) '${p['id']}': p['reorder']};
    expect(await levels(), before);
    await tester.tap(ticks.first);
    await settle(tester, 2);
    await tester.tap(find.textContaining('Apply '));
    await settle(tester);
    final after = await levels();
    expect(after[keep], before[keep]);
    expect(after[other], isNot(before[other]));
    expect((await tester.runAsync(() => RecordStore(db).rows('audit')))!.map((a) => a['action']), contains('Reorder levels updated from sales'));
    expect(find.byKey(const Key('levels-due')), findsNothing, reason: 'offered again in a week');
    expect(box.read(settingsProvider).value!.raw['autoReorderAt'], isNotNull);
    await close(tester);
  });

  group('older history', () {
    ProviderContainer container(_History api) => ProviderContainer(overrides: [appDatabaseProvider.overrideWithValue(db), cloudApiProvider.overrideWithValue(api)]);
    setUp(() async {
      final cfg = await SyncConfig.load(db);
      await cfg.copyWith(window: '2026-06-01', balances: {'W': '2026-06-01', 'asOf': 1, 'stock': <Object>[]}).save(db);
      await RecordStore(db).update((d) => d.put('sales', {'id': 's2', 'date': '2026-05-20T08:00:00Z', 'total': 999}));
    });
    Future<({OlderState state, String window, Map<String, List<Rec>> records})> ask(ProviderContainer c, String from) async {
      final sub = c.listen(olderHistoryProvider((from: from, tables: 'sales,expenses', has: '')), (_, _) {});
      for (var i = 0; i < 40; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
      }
      final r = sub.read();
      sub.close();
      return r;
    }

    test('dates inside this device’s window ask the cloud nothing', () async {
      final api = _History(), c = container(api);
      expect((await ask(c, '2026-06-01')).state, OlderState.local);
      expect(api.asked, isEmpty);
      c.dispose();
      await db.close();
    });

    test('older sales come page by page; this device’s own record wins; asked once in ten minutes; nothing is stored', () async {
      final api = _History(), c = container(api);
      final r = await ask(c, '2026-01-01');
      expect(r.state, OlderState.cloud);
      expect([for (final x in r.records['sales']!) x['id']], ['s1', 's3']);
      expect(api.asked, hasLength(3), reason: 'two pages of sales, one of expenses');
      expect(api.asked.every((a) => a['from'] == '2026-01-01' && a['to'] == '2026-06-01' && '${a['deviceId']}'.startsWith('dev-')), isTrue);
      await ask(c, '2026-01-01');
      expect(api.asked, hasLength(3));
      expect(await RecordStore(db).rows('sales'), hasLength(1));
      c.dispose();
      await db.close();
    });

    test('no connection: said, not shown as complete, and not tried again by itself', () async {
      final api = _History()..down = true, c = container(api);
      final r = await ask(c, '2026-01-01');
      expect(r.state, OlderState.offline);
      expect(olderNote(r.state, r.window), contains('connect to the internet'));
      expect(api.asked.length, lessThanOrEqualTo(2));
      c.dispose();
      await db.close();
    });
  });
}

/// A cloud that answers /api/history: two pages of sales, one page of expenses.
class _History implements CloudApi {
  final asked = <Map<String, Object?>>[];
  bool down = false;
  @override
  Future<Map<String, Object?>> post(String path, Object body, {Duration timeout = const Duration(seconds: 60)}) async {
    expect(path, '/api/history');
    final b = (body as Map).cast<String, Object?>();
    asked.add(b);
    if (down) throw Exception('No connection to the RxPOS cloud.');
    if (b['t'] != 'sales') return {'records': <Object>[], 'more': false, 'after': 0};
    return b['after'] == 0
        ? {'records': [{'id': 's1', 'date': '2026-02-01', 'total': 5}, {'id': 's2', 'date': '2026-05-20', 'total': 1}], 'more': true, 'after': 9}
        : {'records': [{'id': 's3', 'date': '2026-03-01', 'total': 7}], 'more': false, 'after': 12};
  }

  @override
  dynamic noSuchMethod(Invocation i) => super.noSuchMethod(i);
}
