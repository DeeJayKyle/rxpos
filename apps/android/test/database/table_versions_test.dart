// Speed: a watched record type re-reads only when that type changes (core/database/app_database.dart
// createTableVersions), so a synced sale no longer makes every screen re-read its medicines, customers and batches;
// the stock figures are worked out again only when stock movements change. Fictional records.

import 'dart:convert';

import 'package:drift/drift.dart' show BooleanExpressionOperators, InsertMode;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/rules/stock.dart';

void main() {
  late AppDatabase db;
  late RecordStore store;
  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    store = RecordStore(db);
  });
  tearDown(() => db.close());

  Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 60));

  test('customers re-read only when a customer changes, not when a sale is saved', () async {
    final seen = <int>[];
    final sub = store.watch('customers').listen((rows) => seen.add(rows.length));
    await settle();
    final before = seen.length;
    await store.update((d) => d.put('sales', {'id': 's1', 'total': 5000, 'items': <Object?>[]}));
    await store.update((d) => d.put('sales', {'id': 's2', 'total': 7000, 'items': <Object?>[]}));
    await settle();
    expect(seen.length, before, reason: 'two sales saved: the customers list was not read again');
    await store.update((d) => d.put('customers', {'id': 'c1', 'name': 'Test Client'}));
    await settle();
    expect(seen.length, before + 1);
    expect(seen.last, greaterThanOrEqualTo(1));
    await store.update((d) => d.put('customers', {'id': 'c1', 'name': 'Test Client Renamed'}));
    await settle();
    expect(seen.length, before + 2, reason: 'an edit to a customer (same count) is still seen');
    await store.update((d) => d.del('customers', 'c1'));
    await settle();
    expect(seen.length, before + 3, reason: 'a deletion is seen');
    await sub.cancel();
  });

  test('stock is worked out again only when movements change', () async {
    final seen = <double>[];
    final sub = store.watchStock().listen((s) => seen.add(s.ofBatch('main', 'b1')));
    await settle();
    final before = seen.length;
    await store.update((d) => d.put('customers', {'id': 'c2', 'name': 'Another Client'}));
    await settle();
    expect(seen.length, before, reason: 'a customer saved: stock not recounted');
    await store.update((d) => d.put('movements', {'id': 'm1', 'productId': 'p1', 'batchId': 'b1', 'qty': 12, 'branchId': 'main', 'date': '2026-11-01'}));
    await settle();
    expect(seen.length, before + 1);
    expect(seen.last, 12);
    await sub.cancel();
  });

  test('a followed list says the same as reading it all, whatever happened', () async {
    List<Map<String, Object?>> all = const [], recent = const [];
    StockIndex? stock;
    final subs = [store.watch('sales').listen((l) => all = l), store.watchSalesFrom('2026-11-10').listen((l) => recent = l), store.watchStock().listen((s) => stock = s)];
    Map<String, Object?> sale(String id, String date, [num total = 1]) => {'id': id, 'date': date, 'total': total};
    Map<String, Object?> move(String id, num? qty, {String b = 'b1'}) => {'id': id, 'productId': 'p1', 'batchId': b, 'qty': qty, 'date': '2026-11-01'};
    Future<void> raw(String t, Map<String, Object?> r, InsertMode mode) => db.into(db.records).insert(RecordsCompanion.insert(t: t, id: '${r['id']}', json: jsonEncode(r)), mode: mode);
    Future<void> check(String when) async {
      String text(List<Map<String, Object?>> l) => jsonEncode([...l]..sort((a, b) => '${a['id']}'.compareTo('${b['id']}')));
      final read = await store.rows('sales'), full = await store.stock();
      final want = (text(read), text([for (final r in read) if ('${r['date']}'.compareTo('2026-11-10') >= 0) r]), full.ofBatch('main', 'b1'), full.ofBatch('main', 'b2'), full.everywhere('p1'));
      (String, String, num, num, num) now() => (text(all), text(recent), stock?.ofBatch('main', 'b1') ?? -999, stock?.ofBatch('main', 'b2') ?? -999, stock?.everywhere('p1') ?? -999);
      // as soon as they agree; a change that is lost never arrives, so this still fails
      for (var i = 0; i < 100 && now() != want; i++) {
        await settle();
      }
      expect(now(), want, reason: when);
      await settle(); // and nothing later undoes it
      expect(now(), want, reason: '$when, a moment later');
    }

    await store.update((d) => d..put('sales', sale('s1', '2026-11-01'))..put('sales', sale('s2', '2026-11-12'))..put('movements', move('m1', 10)));
    await check('two sales and a movement');
    await store.update((d) => d..put('sales', sale('s1', '2026-11-20', 5))..put('movements', move('m2', -3))..put('movements', move('m3', null, b: 'b2')));
    await check('a sale moved into the days, more movements');
    await store.update((d) => d..put('sales', sale('s2', '2026-11-02'))..del('sales', 's1'));
    await check('one left the days, one deleted');
    await raw('sales', sale('s2', '2026-11-13', 9), InsertMode.insertOrReplace);
    await raw('movements', move('m1', 4), InsertMode.insertOrReplace);
    await check('the cloud replaced a sale and a movement');
    await db.into(db.records).insertOnConflictUpdate(RecordsCompanion.insert(t: 'movements', id: 'm2', json: jsonEncode(move('m2', 1))));
    await (db.delete(db.records)..where((x) => x.t.equals('movements') & x.id.equals('m1'))).go();
    await raw('movements', move('m1', 7), InsertMode.insert);
    await check('one updated, one removed and added again');
    await db.batch((b) {
      for (var i = 0; i < 1800; i++) {
        b.insert(db.records, RecordsCompanion.insert(t: 'sales', id: 'x$i', json: jsonEncode(sale('x$i', '2026-11-11'))));
        b.insert(db.records, RecordsCompanion.insert(t: 'movements', id: 'y$i', json: jsonEncode(move('y$i', 1))));
      }
    });
    await check('a big download');
    await expectLater(store.update((d) async {
      d.put('sales', sale('never', '2026-11-30'));
      d.put('movements', move('never', 100));
      throw StateError('no');
    }), throwsStateError);
    await store.update((d) => d.put('movements', move('m9', 2)));
    await check('an action that failed, then one more');
    await (db.delete(db.records)..where((x) => x.t.isIn(['sales', 'movements']))).go();
    await check('signed out');
    for (final s in subs) {
      await s.cancel();
    }
  });

  test('records are found by a field, and by a field inside another', () async {
    await store.update((d) => d
      ..put('sales', {'id': 's1', 'returnOf': 's0', 'momo': {'ref': 'R-1'}})
      ..put('sales', {'id': 's2', 'momo': {'ref': 'R-2'}}));
    expect([for (final r in await store.where('sales', 'momo.ref', 'R-2')) r['id']], ['s2']);
    expect([for (final r in await store.where('sales', 'returnOf', 's0')) r['id']], ['s1']);
    await expectLater(store.where('sales', "x') OR 1 --", ''), throwsArgumentError);
  });

  test('long lists decode the same off the main isolate', () async {
    final json = [for (var i = 0; i < 2000; i++) '{"id":"r$i","n":$i}'];
    final rows = await decodeAll(json);
    expect(rows, hasLength(2000));
    expect(rows[1999], {'id': 'r1999', 'n': 1999});
  });
}
