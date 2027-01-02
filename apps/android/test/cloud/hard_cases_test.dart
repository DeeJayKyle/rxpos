// Stage 8, the hard cases between devices, against today's cloud code run on this machine (tool/cloud-tests.mjs):
// two devices with no connection, the same refund twice, clocks days wrong, a closed day and a locked month, and a
// cloud put back from its backup. Made-up pharmacy only; never the live cloud.
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/batch.dart';
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/day_close.dart';
import 'package:rxpos/core/rules/stock.dart';
import 'package:rxpos/core/sync/sync_engine.dart';
import 'package:rxpos/features/sales_history/domain/sale_edit.dart';
import 'package:rxpos/features/auth/data/auth_repository.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/sales_history/domain/refund.dart';
import 'package:rxpos/features/sales_pos/domain/cart.dart';

final base = Platform.environment['RXPOS_CLOUD'], ownerKey = Platform.environment['RXPOS_OWNER_KEY'];
const email = 'hana@test.rx', password = 'hana-pass-1234', settings = PharmacySettings();
const cash = PaymentMethod(id: 'cash', name: 'Cash', type: 'cash');

/// The day it is on the phone (the gate runs in Uganda's time, as the cloud counts days)
String localDay(String at) => '${DateTime.parse(at).toLocal()}'.substring(0, 10);

/// A phone of the pharmacy, whose clock is [off] from the right time.
class Phone {
  Phone(this.name) : db = AppDatabase(NativeDatabase.memory()) {
    store = RecordStore(db, clock: () => DateTime.now().toUtc().add(off).toIso8601String());
  }
  final String name;
  final AppDatabase db;
  late final RecordStore store;
  Duration off = Duration.zero;
  late Dio dio;

  Future<void> signIn([String email = email, String? at]) async {
    final out = await AuthRepository(dio: Dio(BaseOptions(baseUrl: base!)), db: db, cloudUrl: base!).signIn(email: email, password: password, pharmacy: at, allowSwitch: at != null);
    dio = Dio(BaseOptions(baseUrl: base!, headers: {'Authorization': 'Bearer ${(out as SignedIn).session.token}'}));
  }

  /// Until nothing is waiting and everything is here
  Future<int> sync() async {
    var refused = 0;
    for (var i = 0; i < 8; i++) {
      final r = await SyncEngine(dio: dio, db: db, cloudUrl: base!).run();
      refused += r.refused;
      if (r.complete && r.sent == 0 && await waiting() == 0) break;
    }
    return refused;
  }

  Future<int> waiting() async => (await db.select(db.outbox).get()).length;
  Future<StockView> view() async => StockView(products: [Product.fromRecord((await store.get('products', 'h1'))!)],
      batches: (await store.rows('batches')).map(Batch.fromRecord), index: StockIndex.of((await store.rows('movements')).map(Movement.fromRecord)));
  Future<double> stock() async => (await view()).index.ofProduct(mainBranch, 'h1');
  Future<Object?> price() async => (await store.get('products', 'h1'))?['price'];
  Future<void> setPrice(int p) => store.update((d) async => d.put('products', {...?await store.get('products', 'h1'), 'price': p}));
  Future<Map<String, Object?>> sell(double qty) async {
    final v = await view();
    return completeSale(store, cart: [CartLine(id: 'h1', name: 'Amoxa 500mg Caps', price: 500, cost: 300, qty: qty, max: v.stockOf('h1'))],
        c: const Checkout(method: cash), settings: settings, stock: v, wholesale: false, cashier: 'Hana Admin');
  }
}

void main() {
  final skip = base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null;
  late Dio owner;
  late String tenantId, slug;
  late Phone a, b;

  Future<Map<String, Object?>> own(String path, [Map<String, Object?>? body]) async =>
      ((await (body == null ? owner.get<Object?>(path) : owner.post<Object?>(path, data: body))).data as Map).cast<String, Object?>();
  Future<List<Map>> cloud(String table) async => ((await own('/tenants/$tenantId/export'))[table] as List? ?? const []).cast<Map>();
  num sum(Iterable<Map> moves) => moves.where((m) => m['productId'] == 'h1').fold<num>(0, (x, m) => x + (m['qty'] as num));

  setUp(() async {
    if (skip != null) return;
    owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    final t = (await own('/tenants', {'name': 'Hard Cases Pharmacy', 'admin': {'name': 'Hana Admin', 'email': email, 'password': password}}))['tenant']! as Map;
    tenantId = '${t['id']}';
    slug = '${t['slug']}';
    await own('/tenants/$tenantId', {'features': {'catalog': false, 'weather': false, 'promos': false}});
    await own('/tenants/$tenantId/records', {'records': [
      {'t': 'products', 'id': 'h1', 'rec': {'name': 'Amoxa 500mg Caps', 'unit': 'Capsule', 'price': 500, 'cost': 300, 'reorder': 0}},
      {'t': 'batches', 'id': 'hb', 'rec': {'productId': 'h1', 'batch': 'H1', 'expiry': '2031-01-31', 'cost': 300, 'received': '2026-11-01'}},
      {'t': 'movements', 'id': 'hm', 'rec': {'productId': 'h1', 'batchId': 'hb', 'qty': 10, 'type': 'Opening stock', 'date': '2026-11-01T08:00:00.000Z', 'branchId': 'main', 'user': 'Hana Admin'}},
    ]});
    a = Phone('A');
    b = Phone('B');
    for (final p in [a, b]) {
      await p.signIn();
      await p.sync();
    }
    expect((await a.stock(), await b.stock()), (10, 10));
  });

  tearDown(() async {
    if (skip != null) return;
    await own('/tenants/$tenantId/delete', {'confirm': slug});
    await a.db.close();
    await b.db.close();
  });

  // 1.63.1: today's Windows app, changed to another pharmacy and back, missed the sales and staff it had sent itself
  test('a phone that changes pharmacy and back has its own earlier sales and staff again', () async {
    await a.sell(2);
    await a.store.update((d) => d.put('users', {'id': 'own-user', 'name': 'Ben Added Here', 'email': 'ben@hard.rx', 'role': 'cashier', 'active': true}));
    await a.sync();
    await b.sell(1);
    await b.sync();
    final other = (await own('/tenants', {'name': 'Second Hard Pharmacy', 'admin': {'name': 'Hana Admin', 'email': email, 'password': password}}))['tenant']! as Map;
    addTearDown(() => own('/tenants/${other['id']}/delete', {'confirm': '${other['slug']}'}));
    await a.signIn(email, '${other['slug']}');
    await a.sync();
    expect(await a.store.rows('sales'), isEmpty, reason: 'nothing of the first pharmacy in the second');
    expect(await a.store.get('users', 'own-user'), isNull);
    await a.signIn(email, slug);
    await a.sync();
    expect((await a.store.rows('sales')).length, 2, reason: 'its own sale and the other phone\'s');
    expect(await a.store.get('users', 'own-user'), isNotNull);
    expect(await a.stock(), 7);
  }, skip: skip);

  Future<void> both() async {
    for (final p in [a, b, a, b]) {
      await p.sync();
    }
  }

  test('both offline sell the last pack: both sales stay, and both phones and the cloud show the same stock below zero', () async {
    final one = await a.sell(10), two = await b.sell(10);
    expect(one['number'], isNot(two['number']), reason: 'each phone numbers its own receipts');
    await both();
    expect((await a.stock(), await b.stock(), sum(await cloud('movements'))), (-10, -10, -10));
    for (final p in [a, b]) {
      expect({for (final s in await p.store.rows('sales')) s['id']}, {one['id'], two['id']});
    }
  }, skip: skip);

  test('both offline refund the same sale: refunded once in money, the same stock everywhere, and the owner is told of the extra stock', () async {
    final sold = await a.sell(4);
    await both();
    for (final p in [a, b]) {
      await refundSale(p.store, Sale.fromRecord((await p.store.get('sales', '${sold['id']}'))!), user: 'Hana Admin', settings: settings, reason: 'Wrong medicine');
    }
    await both();
    final sales = await cloud('sales');
    expect((sales.length, sales.single['status']), (1, 'refunded'));
    // as with today's app: each phone put the packs back, so the count is 4 too high until someone corrects it
    expect((await a.stock(), await b.stock(), sum(await cloud('movements'))), (14, 14, 14));
    expect((await cloud('anomalies')).where((x) => x['saleNumber'] == sold['number'] && x['table'] == 'movements'), isNotEmpty);
    await expectLater(refundSale(a.store, Sale.fromRecord(sold), user: 'Hana Admin', settings: settings), throwsA(isA<RefundProblem>()));
  }, skip: skip);

  test('a phone whose clock is 3 days ahead does not win for good: a later change elsewhere reaches it too', () async {
    a.off = const Duration(days: 3);
    await a.setPrice(800);
    await a.sell(1);
    await both();
    expect((await a.price(), await b.price()), (800, 800));
    b.off = const Duration(minutes: 6); // six minutes later
    await b.setPrice(650);
    await b.sell(1);
    await both();
    expect((await cloud('products')).single['price'], 650);
    expect((await a.price(), await b.price()), (650, 650));
    expect((await a.stock(), await b.stock()), (8, 8));
  }, skip: skip);

  test('a phone whose clock is 3 days behind: its sale counts, its older price change is kept for review and the right price comes back', () async {
    await b.setPrice(700);
    await b.sync();
    a.off = const Duration(days: -3);
    await a.setPrice(400);
    await a.sell(2);
    await a.sync();
    await both();
    expect((await a.price(), await b.price()), (700, 700));
    expect((await a.stock(), await b.stock()), (8, 8));
    expect((await a.db.select(a.db.rejectedOps).get()).map((x) => x.t), ['products']);
  }, skip: skip);

  test('two different fields of one medicine changed offline both stay; for the same field the later one wins', () async {
    await a.setPrice(610);
    await b.store.update((d) async => d.put('products', {...?await b.store.get('products', 'h1'), 'reorder': 25}));
    await both();
    for (final p in [a, b]) {
      final m = (await p.store.get('products', 'h1'))!;
      expect((m['price'], m['reorder']), (610, 25), reason: p.name);
    }
    await a.setPrice(620);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    await b.setPrice(630);
    await both();
    expect((await a.price(), await b.price()), (630, 630));
  }, skip: skip);

  for (final (what, key) in [('closed day', (String day) => day), ('locked month', (String day) => day.substring(0, 7))]) {
    test('a $what: a sale from an offline phone is kept and flagged; a changed or refunded old sale is refused', () async {
      const back = Duration(days: -40);
      b.off = back;
      final old = await b.sell(1);
      final other = await b.sell(1);
      await both();
      final day = localDay('${old['date']}');
      await a.store.update((d) => d.put('dayCloses', {'id': closeId('main', key(day)), 'branchId': 'main', 'day': key(day), 'open': false, 'closedBy': 'Hana Admin', 'closedAt': d.now}));
      await a.sync();
      // B was offline and does not know
      final late = await b.sell(2);
      b.off = Duration.zero;
      await b.store.update((d) => d.put('sales', {...old, 'total': 1, 'paid': 1}));
      await refundSale(b.store, Sale.fromRecord(other), user: 'Hana Admin', settings: settings, reason: 'Wrong medicine');
      final r = await b.sync();
      expect(r, 2, reason: 'the changed sale and the refund');
      await both();
      final sales = {for (final s in await cloud('sales')) s['id']: s};
      expect(sales[old['id']]!['total'], 500);
      expect(sales[other['id']]!['status'], isNot('refunded'));
      expect(sales[late['id']], isNotNull);
      // the phone goes back to the sale as it is in the cloud and everywhere else, and says why
      final why = await b.db.select(b.db.rejectedOps).get();
      expect(why.map((x) => x.id).toSet(), {old['id'], other['id']});
      expect(why.map((x) => x.reason), everyElement(contains('is closed')));
      for (final p in [a, b]) {
        expect((await p.store.get('sales', '${old['id']}'))!['total'], 500, reason: p.name);
      }
      expect(await b.waiting(), 0);
      expect((await a.stock(), await b.stock(), sum(await cloud('movements'))), (6, 6, 6));
      expect((await cloud('anomalies')).map((x) => x['saleId']), contains(late['id']));
    }, skip: skip);
  }

  Future<Map<String, Object?>> halve(Phone p, Map<String, Object?> sale) async {
    final s = Sale.fromRecord((await p.store.get('sales', '${sale['id']}'))!), i = s.items.single;
    return editSale(p.store, s, lines: [EditLine(id: i.id, name: i.name, price: i.price, qty: i.qty / 2, cost: i.cost, original: i)], customerId: '', customerName: '',
        payment: 'Cash', methodType: 'cash', discount: 0, reason: 'Counted wrong', user: 'Hana Admin', stock: await p.view(), settings: settings);
  }

  Future<void> closeToday() => a.store.update((d) => d.put('dayCloses', {'id': closeId('main', localDay(d.now)), 'branchId': 'main', 'day': localDay(d.now), 'open': false, 'closedBy': 'Hana Admin', 'closedAt': d.now}));

  test('the owner\'s case: a sale edited on an offline phone after the day was closed elsewhere: sale, history and stock go back', () async {
    final sold = await b.sell(4);
    await both();
    await closeToday();
    await a.sync();
    await halve(b, sold);
    expect(((await b.store.get('sales', '${sold['id']}'))!['total'], await b.stock()), (1000, 8), reason: 'offline, B shows its own edit');
    expect(await b.sync(), 1);
    await both();
    for (final p in [a, b]) {
      final s = (await p.store.get('sales', '${sold['id']}'))!;
      expect((s['total'], (s['edits'] as List?)?.length ?? 0, await p.stock()), (2000, 0, 6), reason: p.name);
      expect((await p.store.rows('audit')).where((x) => x['action'] == 'Sale edited'), isEmpty, reason: p.name);
    }
    expect(sum(await cloud('movements')), 6, reason: 'the stock of the refused edit never reached the cloud');
    expect((await b.db.select(b.db.rejectedOps).get()).single.reason, allOf(contains('is closed'), contains('2,000'), contains('1,000')));
  }, skip: skip);

  for (final what in ['refund', 'part return']) {
    test('a $what made offline of a day closed elsewhere is undone: both phones, the stock and the closed day stay as they were', () async {
      final sold = await b.sell(4);
      await both();
      await closeToday();
      await a.sync();
      final s = Sale.fromRecord((await b.store.get('sales', '${sold['id']}'))!);
      what == 'refund' ? await refundSale(b.store, s, user: 'Hana Admin', settings: settings) : await returnPart(b.store, s, [(line: 0, qty: 2)], user: 'Hana Admin', settings: settings);
      expect(await b.stock(), what == 'refund' ? 10 : 8, reason: 'offline, B shows its own');
      expect(await b.sync(), 1);
      await both();
      for (final p in [a, b]) {
        final sales = await p.store.rows('sales');
        expect((sales.single['total'], sales.single['status'] == 'refunded', await p.stock()), (2000, false, 6), reason: p.name);
        expect((await p.store.rows('audit')).where((x) => x['action'] == 'Refund' || x['action'] == 'Return'), isEmpty, reason: p.name);
      }
      expect(sum(await cloud('movements')), 6);
      expect((await b.db.select(b.db.rejectedOps).get()).single.reason, allOf(contains('is closed'), contains('reopens the day')));
      // tried again with the closed day known: said at once, nothing saved
      await expectLater(refundSale(b.store, s, user: 'Hana Admin', settings: settings), throwsA(isA<RefundProblem>().having((e) => e.message, 'message', contains('closed day'))));
      // reopened by an administrator: it goes through
      await a.store.update((d) async => d.put('dayCloses', {...(await a.store.rows('dayCloses')).single, 'open': true, 'reopenedBy': 'Hana Admin', 'reason': 'customer brought it back'}));
      await both();
      await refundSale(b.store, s, user: 'Hana Admin', settings: settings);
      await both();
      expect((await a.stock(), await b.stock(), (await a.store.rows('sales')).single['status']), (10, 10, 'refunded'));
    }, skip: skip);
  }

  test('each change is judged by who made it: another person sends a sale made offline; a refund of another branch goes back whole', () async {
    await own('/tenants/$tenantId/records', {'records': [
      {'t': 'branches', 'id': 'main', 'rec': {'name': 'Hill Road'}}, {'t': 'branches', 'id': 'b2', 'rec': {'name': 'Lake Road'}},
    ]});
    final ids = <String, String>{};
    for (final (name, branch) in [('sara', 'main'), ('john', 'b2')]) {
      await own('/tenants/$tenantId/users', {'user': {'name': name, 'email': '$name@hard.test', 'role': 'manager', 'password': password}});
      await both();
      final u = (await a.store.rows('users')).firstWhere((u) => u['name'] == name);
      ids[name] = '${u['id']}';
      await a.store.update((d) => d.put('users', {...u, 'branchIds': [branch]}));
    }
    await both();
    // Sara sells with no internet and leaves; John signs in on the same phone and the internet returns
    b.store.maker = () => ids['sara'];
    final sold = await b.sell(4);
    b.store.maker = () => ids['john'];
    await b.signIn('john@hard.test');
    expect(await b.sync(), 0);
    expect((await cloud('sales')).length, 1);
    expect((await cloud('anomalies')).where((x) => x['kind'] == 'branch'), isEmpty, reason: 'Sara works there');
    // John changes that sale from Lake Road (the app stops this; here it is past the app)
    await halve(b, sold);
    expect((await b.stock(), (await b.store.get('sales', '${sold['id']}'))!['total']), (8, 1000));
    expect(await b.sync(), greaterThan(0));
    await both();
    for (final p in [a, b]) {
      expect(((await p.store.get('sales', '${sold['id']}'))!['total'], await p.stock()), (2000, 6), reason: p.name);
      expect((await p.store.rows('audit')).where((x) => x['action'] == 'Sale edited'), isEmpty, reason: p.name);
    }
    expect(sum(await cloud('movements')), 6);
    expect([for (final r in await b.db.select(b.db.rejectedOps).get()) r.reason], contains(allOf(contains('Hill Road'), contains("doesn't work"))));
  }, skip: skip);

  test('a phone left with its own version by an older build takes the cloud\'s copy back, once', () async {
    final sold = await b.sell(4);
    await both();
    await b.store.update((d) => d.put('sales', {...sold, 'total': 1, 'paid': 1}));
    await b.db.delete(b.db.outbox).go();
    await b.db.customStatement("DELETE FROM kv WHERE k LIKE 'before|%' OR k = 'refused-repaired'");
    await b.db.into(b.db.rejectedOps).insert(RejectedOpsCompanion.insert(op: 'old-op', t: 'sales', id: '${sold['id']}', at: DateTime.now().toUtc().toIso8601String(),
        reason: const Value('Refused by the cloud: no permission for this change, or it is too large.')));
    await b.sync();
    expect(((await b.store.get('sales', '${sold['id']}'))!['total'], await b.stock()), (2000, 6));
  }, skip: skip);

  test('a cloud put back from last night\'s backup gets back what the phones made since, once', () async {
    await a.sell(1);
    await both();
    final backup = ((await own('/backup?part=records&after=0'))['rows'] as List).cast<Map>().where((r) => r['tenant'] == tenantId).toList();
    final tenant = ((await own('/backup?part=meta'))['tenants'] as List).cast<Map>().where((r) => r['id'] == tenantId).toList();
    await a.setPrice(900);
    await a.sell(2);
    await both();
    final unsent = await b.sell(3); // still waiting when the cloud is put back
    await own('/tenants/$tenantId/delete', {'confirm': slug});
    await own('/restore', {'confirm': 'RESTORE', 'part': 'tenants', 'rows': tenant});
    await own('/restore', {'confirm': 'RESTORE', 'part': 'records', 'rows': backup});
    expect((await cloud('sales')).length, 1, reason: 'the backup knows one sale');
    for (final p in [a, b]) {
      await p.signIn();
    }
    await both();
    await both();
    expect((await cloud('sales')).length, 3);
    expect((await cloud('sales')).map((s) => s['id']), contains(unsent['id']));
    expect((await cloud('products')).single['price'], 900);
    expect((await a.stock(), await b.stock(), sum(await cloud('movements'))), (4, 4, 4));
    expect((await a.waiting(), await b.waiting()), (0, 0));
  }, skip: skip);
}
