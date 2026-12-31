// Stage 8: the power goes in the middle of an action, or the phone runs out of storage. The phone's real encrypted files
// are copied after every step of a sale, a delivery, a refund and a part return, and each copy is opened as the phone
// would open it afterwards: it holds the whole action or nothing of it, with exactly what must still be sent.
import 'dart:io';

import 'package:drift/drift.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/crash/crash_reports.dart' show scrub;
import 'package:rxpos/core/data/not_saved.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/database/vault.dart';
import 'package:rxpos/core/entities/batch.dart' as e;
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/stock.dart';
import 'package:rxpos/features/sales_history/domain/refund.dart';
import 'package:rxpos/features/sales_pos/domain/cart.dart';
import 'package:rxpos/features/stock/domain/delivery.dart';

class _Keys implements VaultKeys {
  String? kept;
  @override
  Future<String?> read() async => kept;
  @override
  Future<void> write(String key) async => kept = key;
}

/// Calls [then] after every statement the database runs
class _After extends QueryInterceptor {
  void Function()? then;
  Future<T> _did<T>(Future<T> f) async {
    final r = await f;
    then?.call();
    return r;
  }

  @override
  Future<int> runInsert(QueryExecutor executor, String statement, List<Object?> args) => _did(super.runInsert(executor, statement, args));
  @override
  Future<int> runUpdate(QueryExecutor executor, String statement, List<Object?> args) => _did(super.runUpdate(executor, statement, args));
  @override
  Future<int> runDelete(QueryExecutor executor, String statement, List<Object?> args) => _did(super.runDelete(executor, statement, args));
  @override
  Future<void> runCustom(QueryExecutor executor, String statement, List<Object?> args) => _did(super.runCustom(executor, statement, args));
  @override
  Future<void> runBatched(QueryExecutor executor, BatchedStatements statements) => _did(super.runBatched(executor, statements));
  @override
  Future<void> commitTransaction(TransactionExecutor inner) => _did(super.commitTransaction(inner));
}

void main() {
  const settings = PharmacySettings(), cash = PaymentMethod(id: 'cash', name: 'Cash', type: 'cash');
  late Directory dir;
  late _Keys keys;
  late _After after;
  late AppDatabase db;
  late RecordStore store;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('power');
    keys = _Keys();
    after = _After();
    db = AppDatabase((await Vault(dir: dir, keys: keys).open()).interceptWith(after));
    store = RecordStore(db);
    await store.update((d) {
      for (final (id, name) in [('p1', 'Amoxa 500mg'), ('p2', 'Brufa 400mg')]) {
        d.put('products', {'id': id, 'name': name, 'unit': 'Tablet', 'price': 500, 'cost': 300});
        d.put('batches', {'id': 'b-$id', 'productId': id, 'batch': 'X1', 'expiry': '2031-01-31', 'cost': 300});
        d.move(productId: id, qty: 100, type: 'Opening stock', batchId: 'b-$id', branchId: 'main');
      }
    });
  });
  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  /// Everything a phone holds: its records and what waits to be sent
  Future<String> held(AppDatabase x) async {
    final r = await x.customSelect("SELECT t || '|' || id || '|' || json v FROM records ORDER BY t, id").get();
    final o = await x.customSelect("SELECT t || '|' || id || '|' || op v FROM outbox ORDER BY seq").get();
    return [for (final v in [...r, ...o]) v.read<String>('v')].join('\n');
  }

  Future<StockView> view() async => StockView(products: (await store.rows('products')).map(Product.fromRecord).toList(),
      batches: (await store.rows('batches')).map(e.Batch.fromRecord), index: StockIndex.of((await store.rows('movements')).map(Movement.fromRecord)));
  Future<Map<String, Object?>> sell() async => completeSale(store, cart: const [
        CartLine(id: 'p1', name: 'Amoxa 500mg', price: 500, cost: 300, qty: 6, max: 100),
        CartLine(id: 'p2', name: 'Brufa 400mg', price: 500, cost: 300, qty: 4, max: 100),
      ], c: const Checkout(method: cash), settings: settings, stock: await view(), wholesale: false, cashier: 'Tia Sample');

  final actions = <String, (Future<Object?> Function(), Future<void> Function(Object?))>{
    'a sale': (() async => null, (_) async => sell()),
    'a delivery': (() async => {for (final p in (await store.rows('products')).map(Product.fromRecord)) p.id: p}, (p) async => receiveDelivery(store, products: p! as Map<String, Product>, settings: settings, receivedBy: 'Tia Sample', supplierName: 'Sample supplier', invoice: 'INV-1', lines: const [
          DeliveryLine(productId: 'p1', qty: 20, unitCost: 310, price: 550, batch: 'N1', expiry: '2031-06-30'),
          DeliveryLine(newName: 'Cefo Syrup', qty: 5, unitCost: 4000, price: 6000, batch: 'N2', expiry: '2030-06-30'),
        ])),
    'a refund': (sell, (s) => refundSale(store, Sale.fromRecord(s! as Map<String, Object?>), user: 'Tia Sample', settings: settings, reason: 'Wrong medicine')),
    'a part return': (sell, (s) => returnPart(store, Sale.fromRecord(s! as Map<String, Object?>), const [(line: 0, qty: 2)], user: 'Tia Sample', settings: settings)),
  };

  for (final MapEntry(key: name, value: (before, act)) in actions.entries) {
    test('the power goes in the middle of $name: all of it or none', () async {
      final given = await before(), none = await held(db);
      final cuts = <Directory>[];
      void cut([int? tail]) {
        final to = Directory('${dir.path}/cut-${cuts.length}')..createSync();
        for (final f in dir.listSync().whereType<File>()) {
          final n = f.uri.pathSegments.last;
          if (n.endsWith('-shm')) continue; // memory: gone with the power
          final bytes = f.readAsBytesSync();
          File('${to.path}/$n').writeAsBytesSync(tail != null && n.endsWith('-wal') ? bytes.sublist(0, bytes.length > tail ? bytes.length - tail : 0) : bytes);
        }
        cuts.add(to);
      }

      after.then = cut;
      await act(given);
      after.then = null;
      final all = await held(db);
      // the last thing written reached the storage only in part
      for (final tail in [1, 24, 2000, 4120, 9000]) {
        cut(tail);
      }
      expect(all, isNot(none));
      expect(cuts.length, greaterThan(10));
      final seen = <String>[];
      for (final c in cuts) {
        final x = AppDatabase(await Vault(dir: c, keys: keys).open());
        seen.add(await held(x));
        expect((await x.customSelect('PRAGMA integrity_check').getSingle()).data.values.first, 'ok');
        await x.close();
      }
      expect(seen.toSet(), {none, all}, reason: 'whole or not at all');
      expect(seen[cuts.length - 6], all, reason: 'once it says saved, a power cut does not lose it');
    });
  }

  test('storage full: the sale is refused in plain words, nothing of it is kept, and it saves once there is room', () async {
    final none = await held(db);
    final pages = (await db.customSelect('PRAGMA page_count').getSingle()).data.values.first! as int;
    await db.customStatement('PRAGMA max_page_count = $pages');
    // fill what is left of the last pages, as photos and messages would
    Object? why;
    for (var i = 0; i < 400 && why == null; i++) {
      try {
        await store.update((d) => d.put('customers', {'id': 'fill-$i', 'name': 'Test Patient Akello', 'notes': 'made up ' * 60}));
      } catch (x) {
        why = x;
      }
    }
    expect(why, isA<NotSaved>().having((x) => x.full, 'full', isTrue));
    expect('$why', startsWith('This device is out of storage space, so the change was not saved.'));
    expect('$why', isNot(contains('Akello')));
    final full = await held(db);
    await expectLater(sell(), throwsA(isA<NotSaved>()));
    expect(await held(db), full, reason: 'no part of the sale');
    expect(await store.rows('sales'), isEmpty);
    await db.customStatement('PRAGMA max_page_count = ${pages * 10}');
    await sell();
    expect((await store.rows('sales')).length, 1);
    expect((await view()).stockOf('p1'), 94);
    expect(full, startsWith(none.split('\n').first));
  });

  test('a database error in a crash report never carries what was being saved', () async {
    Object? raw;
    try {
      await db.customInsert('INSERT INTO records (t, id, json) VALUES (?, ?, ?), (?, ?, ?)', variables: [
        for (var i = 0; i < 2; i++) ...const [Variable<String>('customers'), Variable<String>('same'), Variable<String>('{"name":"Test Patient Akello"}')],
      ]);
    } catch (x) {
      raw = x;
    }
    expect('$raw', contains('Akello'), reason: 'what SQLite itself says');
    expect(scrub(raw, 3000), isNot(contains('Akello')));
    expect(scrub('while saving: $raw', 3000), isNot(contains('Akello')));
    expect(scrub(raw, 3000), contains('UNIQUE'));
  });
}
