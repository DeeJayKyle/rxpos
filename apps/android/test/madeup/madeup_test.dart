// "Try with made-up data": opens without a password, adds up, sells, and leaves nothing behind.
import 'dart:convert';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/features/auth/data/auth_repository.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/madeup/madeup.dart';

import '../sync/fake_cloud.dart';

void main() {
  final asset = File(madeUpAsset).readAsStringSync();
  late AppDatabase db;
  late RecordStore store;
  late FakeCloud cloud;
  late AuthRepository auth;
  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    store = RecordStore(db);
    cloud = FakeCloud();
    auth = AuthRepository(dio: cloud.dio(), db: db, cloudUrl: 'http://127.0.0.1:1');
  });
  tearDown(() => db.close());

  test('a full pharmacy opens, dated up to yesterday, with nothing waiting to be sent', () async {
    final s = await openMadeUp(db, asset);
    expect((s.madeUp, s.role, s.pharmacy), (true, 'admin', 'Made-up Pharmacy'));
    expect((await auth.restore(appStart: true))?.madeUp, isTrue, reason: 'still open after a restart');
    expect((await store.rows('products')).length, 300);
    expect((await store.rows('sales')).length, greaterThan(500));
    final days = [for (final x in await store.rows('sales')) dayOf('${x['date']}')]..sort();
    expect(days.last, today(DateTime.now().subtract(const Duration(days: 1))));
    expect(await db.select(db.outbox).get(), isEmpty);
    expect(cloud.requests, isEmpty);
  });

  test('its figures add up: every sale line left stock, no batch is below zero, shifts match their cash', () async {
    await openMadeUp(db, asset);
    final stock = <String, num>{}, sold = <String, num>{};
    for (final m in await store.rows('movements')) {
      stock['${m['batchId']}'] = (stock['${m['batchId']}'] ?? 0) + (m['qty'] as num);
      if (m['type'] == 'Sale') sold['${m['ref']}|${m['batchId']}'] = -(m['qty'] as num);
    }
    expect(stock.values.every((q) => q >= 0), isTrue);
    final cash = <String, num>{};
    for (final s in await store.rows('sales')) {
      final items = (s['items'] as List).cast<Map>();
      expect(items.fold<num>(0, (a, i) => a + (i['price'] as num) * (i['qty'] as num)), s['total']);
      for (final i in items) {
        for (final a in (i['alloc'] as List).cast<Map>()) {
          expect(sold.remove('${s['number']}|${a['batchId']}'), a['qty']);
        }
      }
      if (s['payment'] == 'Cash') cash['${s['date']}'.substring(0, 10)] = (cash['${s['date']}'.substring(0, 10)] ?? 0) + (s['total'] as num);
    }
    expect(sold, isEmpty);
    for (final h in await store.rows('shifts')) {
      expect(h['expected'], (h['float'] as num) + (cash['${h['openedAt']}'.substring(0, 10)] ?? 0));
      expect(h['variance'], (h['counted'] as num) - (h['expected'] as num));
    }
  });

  test('leaving it empties the phone; coming back carries on until then', () async {
    await openMadeUp(db, asset);
    await store.update((d) => d.put('customers', {'id': 'mine', 'name': 'Added Here'}));
    await openMadeUp(db, asset);
    expect((await store.rows('customers')).any((c) => c['id'] == 'mine'), isTrue);
    expect(await auth.unsent(), 0);
    await auth.signOut();
    expect(await auth.restore(), isNull);
    expect(await auth.link(), isNull);
    expect(await store.rows('products'), isEmpty);
    expect(await db.select(db.outbox).get(), isEmpty, reason: 'made-up changes can never reach a real pharmacy');
  });

  test('never over a real pharmacy', () async {
    cloud.login = (_) => (200, {'token': 'u.x', 'tenant': 't1', 'slug': 't1', 'pharmacy': 'Sample', 'user': {'id': 'u1', 'name': 'Tia', 'email': 't@test.rx', 'role': 'admin'}});
    expect(await auth.signIn(email: 't@test.rx', password: 'p'), isA<SignedIn>());
    await expectLater(openMadeUp(db, asset), throwsA(isA<StoreRefused>()));
  });

  test('dates move by whole days, whatever field they are in; other text stays', () {
    expect(jsonEncode(shiftDates({'a': '2026-01-31', 'b': [{'c': '2025-12-31T21:30:00.000Z'}], 'd': 'INV-2026-01-31', 'n': 3}, 1)),
        jsonEncode({'a': '2026-02-01', 'b': [{'c': '2026-01-01T21:30:00.000Z'}], 'd': 'INV-2026-01-31', 'n': 3}));
  });
}
