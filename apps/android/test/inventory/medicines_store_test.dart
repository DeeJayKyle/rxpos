// What the Medicines page saves: price history, a branch's own alert level, stock changed by hand, the unit of issue.
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/batch.dart';
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/branch_rules.dart';
import 'package:rxpos/core/rules/fefo.dart';
import 'package:rxpos/core/rules/stock.dart';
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

  Future<Product> medicine([Map<String, Object?> more = const {}]) async {
    await store.update((d) => d.put('products', {'id': 'a', 'name': 'Calmex', 'unit': 'Box', 'price': 1000, 'wholesale': 900, 'cost': 600, 'reorder': 4, ...more}));
    return Product.fromRecord((await store.get('products', 'a'))!);
  }

  Future<StockView> stock(String branch) async {
    return StockView(
        products: (await store.rows('products')).map(Product.fromRecord), batches: (await store.rows('batches')).map(Batch.fromRecord),
        index: StockIndex.of((await store.rows('movements')).map(Movement.fromRecord)), branch: branch);
  }

  test('every price or cost changed by a person leaves one line of price history, in the same save', () async {
    final p = await medicine();
    store.who = () => (by: 'Tia', how: 'Medicine form', branch: 'main');
    await quickEdit(store, {'a': p}, {'a': {'price': '1,250', 'cost': '700', 'shelf': 'B2'}}, settings: st, user: 'Tia');
    final log = await store.rows('priceChanges');
    expect({for (final c in log) c['k']: (c['productId'], c['from'], c['to'], c['by'], c['how'], c['branchId'])},
        {'price': ('a', 1000, 1250, 'Tia', 'Medicine form', 'main'), 'cost': ('a', 600, 700, 'Tia', 'Medicine form', 'main')});
    // sent with the rest, once each
    final waiting = await db.customSelect("SELECT count(*) n FROM outbox WHERE t = 'priceChanges'").getSingle();
    expect(waiting.read<int>('n'), 2);
    // the same prices saved again: nothing more
    await quickEdit(store, {'a': p}, {'a': {'price': '1250'}}, settings: st, user: 'Tia');
    expect(await store.rows('priceChanges'), hasLength(2));
  });

  test('the first price change on a built-in medicine is noted too, against the price it ships with', () async {
    store.who = () => (by: 'Tia', how: 'Medicines', branch: 'main');
    store.shipped = (id) => id == 'cat-1' ? {'id': 'cat-1', 'name': 'Builtin', 'price': 500, 'wholesale': 400, 'cost': 300} : null;
    await store.update((d) => d.put('products', {'id': 'cat-1', 'name': 'Builtin', 'price': 650, 'wholesale': 400, 'cost': 300}));
    final c = (await store.rows('priceChanges')).single;
    expect((c['k'], c['from'], c['to']), ('price', 500, 650));
    await store.update((d) => d.put('products', {'id': 'new', 'name': 'New', 'price': 650}));
    expect(await store.rows('priceChanges'), hasLength(1), reason: 'a price set for the first time is not a change');
  });

  test('prices changed together: a percent, one amount, a slip', () async {
    final p = await medicine();
    Future<Object?> price() async => (await store.get('products', 'a'))!['price'];
    await changePrices(store, [p], '+10%', table: true, settings: st, user: 'T');
    expect(await price(), 1100);
    await changePrices(store, [p], '1,500', settings: st, user: 'T');
    expect(await price(), 1500);
    await expectLater(changePrices(store, [p], 'ten', settings: st, user: 'T'), throwsA(isA<MedicineProblem>()));
    await expectLater(changePrices(store, [p], '0', settings: st, user: 'T'), throwsA(isA<MedicineProblem>()));
    expect(await price(), 1500);
    expect((await store.rows('audit')).map((a) => a['details']), ['Calmex: UGX 1,000 → UGX 1,100 (several at once)', 'Calmex: retail UGX 1,100 → UGX 1,500 (1 changed together)']);
  });

  test("a branch with its own alert level keeps the usual one; the form that hides a price doesn't change it", () async {
    var p = await medicine();
    await store.update((d) => d.put('products', withBranchReorder(p.toRecord(), 'b2', 9)));
    p = Product.fromRecord((await store.get('products', 'a'))!).atBranch('b2');
    expect(p.reorder, 9);
    await saveCell(store, p, 'reorder', 12, settings: st, user: 'T', branchId: 'b2');
    var rec = (await store.get('products', 'a'))!;
    expect((rec['reorder'], reorderAt(rec, 'b2'), reorderAt(rec, 'main')), (4, 12, 4));
    // the form of a person without price rights: no price, wholesale or cost in it
    await saveMedicine(store, {'name': 'Calmex', 'generic': 'paracetamol', 'reorder': 7}, before: p, all: [p], settings: st, user: 'T', branchId: 'b2');
    rec = (await store.get('products', 'a'))!;
    expect((rec['price'], rec['wholesale'], rec['cost'], rec['generic'], rec['reorder'], reorderAt(rec, 'b2')), (1000, 900, 600, 'paracetamol', 4, 7));
  });

  test('a quantity changed by hand keeps its reason and who approved it; a sale meanwhile is not undone', () async {
    final p = await medicine();
    await store.update((d) {
      d.put('batches', {'id': 'b1', 'productId': 'a', 'batch': 'C1', 'expiry': '2029-01-31'});
      d.move(productId: 'a', qty: 10, type: 'Opening stock', batchId: 'b1');
    });
    // 3 were sold after the dialog opened: the batch given is the one of now (7), counted 6
    const now = BatchStock(id: 'b1', productId: 'a', batch: 'C1', expiry: '2029-01-31', qty: 7);
    await inventoryEdit(store, p, const {}, [const BatchEdit(now, batch: 'C1', expiry: '2029-01-31', qty: 6)], reason: 'other', note: 'given to the clinic', approvedBy: 'Ada', settings: st, user: 'T');
    final m = (await store.rows('movements')).last;
    expect((m['qty'], m['reason'], m['approvedBy'], m['note']), (-1, 'other', 'Ada', 'given to the clinic'));
    expect((await store.rows('audit')).last['details'], contains('approved by Ada'));
    // left alone: no movement
    await inventoryEdit(store, p, const {'shelf': 'A1'}, [const BatchEdit(now, batch: 'C1', expiry: '2029-01-31')], settings: st, user: 'T');
    expect(await store.rows('movements'), hasLength(2));
  });

  test('another unit of issue: every branch\'s stock, the prices, the level and the packs change together', () async {
    final p = await medicine({'packs': [{'name': 'Carton', 'size': 10}]});
    await store.update((d) {
      d.put('batches', {'id': 'b1', 'productId': 'a', 'batch': 'C1', 'expiry': '2029-01-31', 'cost': 600});
      d.move(productId: 'a', qty: 5, type: 'Opening stock', batchId: 'b1');
      d.move(productId: 'a', qty: 3, type: 'Opening stock', batchId: 'b1', branchId: 'b2');
    });
    final rec = await changeUnitOfIssue(store, p, to: 'Tablet', factor: 100, stock: await stock('main'), branchIds: const ['main', 'b2'], settings: st, user: 'T');
    expect((rec['unit'], rec['price'], rec['cost'], rec['reorder']), ('Tablet', 10, 6, 400));
    expect((rec['packs']! as List).map((k) => ((k as Map)['name'], k['size'])).toSet(), {('Box', 100), ('Carton', 1000)});
    expect(((await stock('main')).index.ofProduct('main', 'a'), (await stock('b2')).index.ofProduct('b2', 'a')), (500, 300));
    expect((await store.get('batches', 'b1'))!['cost'], 6);
    expect((await store.rows('audit')).last['action'], 'Unit of issue changed');
  });
}
