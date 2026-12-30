// Inventory parity: medicine saves, records that need a look, packs, quick edit, inventory editor, write-off, stock card.
import 'dart:math';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/entry_checks.dart';
import 'package:rxpos/core/rules/fefo.dart';
import 'package:rxpos/core/rules/stock_ledger.dart';
import 'package:rxpos/features/inventory/domain/medicines.dart';

void main() {
  const st = PharmacySettings(retailMarkup: 50, wholesaleMarkup: 25, priceRound: 50);
  late AppDatabase db;
  late RecordStore store;
  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    store = RecordStore(db);
  });
  tearDown(() => db.close());

  test('internal barcodes: 20 + 10 digits, never one in use', () {
    final code = newInternalBarcode({}, Random(1));
    expect(RegExp(r'^20\d{10}$').hasMatch(code), isTrue);
    expect(newInternalBarcode({code}, Random(1)), isNot(code));
  });

  test('records that need a look', () {
    final a = Product.fromRecord({'id': 'a', 'name': ' Calmex ', 'price': 100, 'cost': 200, 'barcode': '1'});
    final b = Product.fromRecord({'id': 'b', 'name': 'Zinco', 'form': 'Syrups', 'unit': 'Bottle', 'price': 300, 'cost': 100, 'barcode': '1'});
    final dup = duplicateBarcodes([a, b]);
    expect(recordIssues(a, dup), ['Retail below cost', 'No formulation', 'No selling unit', 'Barcode used twice', 'Spaces around the name']);
    expect(recordIssues(b, dup), ['Barcode used twice']);
  });

  test('saving: markup prices rounded up to the step, generated barcode, opening stock batch; a barcode used twice refused; price change audited', () async {
    final rec = await saveMedicine(store, {'name': 'Ferrozin', 'cost': 130, 'openingStock': 20, 'openingBatch': 'F1', 'openingExpiry': '2030-01-31'},
        all: const [], settings: st, user: 'Tia');
    expect((rec['price'], rec['wholesale']), (200, 200));
    final batch = (await store.rows('batches')).single;
    expect((batch['batch'], batch['expiry']), ('F1', '2030-01-31'));
    expect((await store.rows('movements')).single['qty'], 20);
    final p = Product.fromRecord(rec);
    await expectLater(saveMedicine(store, {'name': 'Zinco', 'barcode': p.barcode, 'cost': 1}, all: [p], settings: st, user: 'Tia'), throwsA(isA<MedicineProblem>()));
    // the same name is asked about by the form (entry_checks.dart sameName), as in today's app; a name is still needed
    expect(sameName('ferrozin', null, [rec], 'A medicine called'), 'A medicine called “Ferrozin” is already in the list.');
    await expectLater(saveMedicine(store, {'name': ' ', 'cost': 1}, all: [p], settings: st, user: 'Tia'), throwsA(isA<MedicineProblem>()));
    await saveMedicine(store, {...rec, 'price': 250}, before: p, all: [p], settings: st, user: 'Tia');
    expect((await store.rows('audit')).map((a) => a['action']), ['Medicine added', 'Price changed']);
  });

  test('selling units: named, a whole number of 2 or more; names must differ; what the till starts on', () async {
    final p = Product.fromRecord({'id': 'a', 'name': 'Calmex', 'unit': 'Tablet', 'price': 60});
    UnitRow row(String name, String size, [String price = '', String wholesale = '']) => (name: name, size: size, price: price, wholesale: wholesale);
    Future<String> refused(List<UnitRow> rows, {String? sellAs, bool loose = true}) async {
      try {
        await saveSellingUnits(store, p, rows, sellAs: sellAs, loose: loose, user: 'T');
      } on MedicineProblem catch (e) {
        return e.message;
      }
      return '';
    }

    expect(await refused([row('Strip', '10'), row('strip', '20')]), 'Each selling unit needs its own name');
    expect(await refused([row('Box', '1')]), 'Box: how many tablets are in it? A whole number, 2 or more');
    expect(await refused([row('tablet', '10')]), contains('is the stock unit itself'));
    expect(await refused([], loose: false), contains('Sold loose'));
    expect(await refused([row('Strip', '10')], loose: false, sellAs: ''), contains("can't start on one"));
    final packs = await saveSellingUnits(store, p, [row('Box', '100', '', '4,500'), row('Strip', '10', '550'), row('', '5')], sellAs: 'Strip', loose: false, user: 'T');
    expect(packs, [{'name': 'Strip', 'size': 10, 'price': 550}, {'name': 'Box', 'size': 100, 'price': null, 'wholesale': 4500}]);
    final saved = (await store.get('products', 'a'))!;
    expect((saved['sellAs'], saved['loose']), ('Strip', false));
    expect((await store.rows('audit')).single['details'], 'Calmex: Strip = 10 Tablet, Box = 100 Tablet; the till starts on Strip; not sold loose');
  });

  test('quick edit and missing barcodes', () async {
    final a = Product.fromRecord({'id': 'a', 'name': 'Calmex', 'price': 100}), b = Product.fromRecord({'id': 'b', 'name': 'Zinco', 'barcode': '7'});
    await quickEdit(store, {'a': a, 'b': b}, {'a': {'price': '120', 'shelf': ' A2 '}, 'b': {'reorder': '5'}}, settings: st, user: 'T');
    final rows = {for (final r in await store.rows('products')) r['id']: r};
    expect((rows['a']!['price'], rows['a']!['shelf'], rows['b']!['reorder']), (120.0, 'A2', 5.0));
    expect((await store.rows('audit')).single['details'], 'Calmex: UGX 100 → UGX 120');
    expect(await fillBarcodes(store, [a, b]), 1);
  });

  test('inventory editor: batch number / expiry and quantity with a reason; write-off; stock card balance', () async {
    final p = Product.fromRecord({'id': 'a', 'name': 'Calmex', 'price': 100, 'cost': 60});
    await store.update((d) {
      d.put('batches', {'id': 'b1', 'productId': 'a', 'batch': 'C1', 'expiry': '2029-01-31'});
      d.move(productId: 'a', qty: 10, type: 'Opening stock', batchId: 'b1');
    });
    const b = BatchStock(id: 'b1', productId: 'a', batch: 'C1', expiry: '2029-01-31', qty: 10);
    await expectLater(inventoryEdit(store, p, const {}, [const BatchEdit(b, batch: 'C1', expiry: '2029-01-31', qty: 8)], reason: '', settings: st, user: 'T'),
        throwsA(isA<MedicineProblem>()));
    await inventoryEdit(store, p, const {'price': '120'}, [const BatchEdit(b, batch: 'C1X', expiry: '2029-02-28', qty: 8)], reason: 'damaged', settings: st, user: 'T');
    expect((await store.rows('batches')).single['batch'], 'C1X');
    const gone = BatchStock(id: 'b1', productId: 'a', batch: 'C1X', qty: 8);
    expect(await writeOffBatches(store, [(p, gone)], settings: st, user: 'T'), (done: 1, gone: 0, value: 480.0));
    expect(await writeOffBatches(store, [(p, gone)], settings: st, user: 'T'), (done: 0, gone: 1, value: 0.0), reason: 'written off on another till meanwhile: never below zero');
    final moves = await store.rows('movements');
    expect(stockLedger(moves, productId: 'a', branchId: 'main').map((x) => (x['type'], x['bal'])), [('Opening stock', 10), ('Inventory edit', 8), ('Expired write-off', 0)]);
    expect((await store.rows('audit')).map((a) => a['action']), ['Price changed', 'Inventory edited', 'Expired write-off']);
  });

  test('expiry views go by every batch in stock: one expired and one expiring soon is in both; the next batch to sell is never expired', () {
    final now = DateTime(2026, 11, 15);
    BatchStock b(String id, String expiry, double qty) => BatchStock(id: id, qty: qty, expiry: expiry);
    final both = [b('x', '2026-10-01', 4), b('y', '2026-12-01', 6), b('z', '2028-01-01', 10)];
    expect(expiryFlags(both, 90, now: now), (expired: true, expiring: true));
    expect(expiryFlags([b('x', '2026-10-01', 0), b('y', '2026-12-01', 6)], 90, now: now), (expired: false, expiring: true), reason: 'an empty expired batch does not count');
    expect(expiryFlags([b('z', '2028-01-01', 10), b('n', '', 3)], 90, now: now), (expired: false, expiring: false));
    expect(sellsNext(both, now: now)?.id, 'y', reason: 'the expired batch is skipped');
    expect(sellsNext([b('x', '2026-10-01', 4)], now: now), isNull);
    expect(sellsNext([b('y', '2026-12-01', 0), b('n', '', 3)], now: now)?.id, 'n');
  });
}
