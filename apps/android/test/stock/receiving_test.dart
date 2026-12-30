// Receiving a delivery as today's app does (src/pages/Purchases.tsx AddStock, receive): what it refuses, what it writes
// besides the stock, and what is remembered for next time. Fictional medicines and suppliers.
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/party.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/stock.dart';
import 'package:rxpos/features/stock/domain/delivery.dart';
import 'package:rxpos/features/stock/domain/stock_form.dart';
import 'package:rxpos/features/stock/presentation/invoice_scan.dart';

void main() {
  late AppDatabase db;
  late RecordStore store;
  const plain = PharmacySettings(currency: 'UGX', priceRound: 50, wholesaleMarkup: 20);
  final losacar = <String, Object?>{'id': 'l', 'name': 'Losacar-H Tabs 30s', 'unit': 'Tablet', 'price': 600, 'wholesale': 500, 'cost': 383, 'packs': [{'name': 'Strip', 'size': 10}]};

  setUp(() async {
    db = AppDatabase(NativeDatabase.memory());
    store = RecordStore(db);
    await store.update((d) => d.put('products', losacar));
  });
  tearDown(() => db.close());

  DeliveryLine line({String? id = 'l', double qty = 5, double cost = 400, double price = 0, String batch = 'L1', String expiry = '2030-01-30', String recvPack = '', double recvSize = 1, String name = '', String barcode = ''}) =>
      DeliveryLine(productId: id, newName: name, qty: qty, unitCost: cost, price: price, batch: batch, expiry: expiry, recvPack: recvPack, recvSize: recvSize, barcode: barcode);
  Future<Rec> receive(List<DeliveryLine> ls, {PharmacySettings s = plain, Rec? asDrawn, double markup = 0}) =>
      receiveDelivery(store, lines: ls, products: {'l': Product.fromRecord(asDrawn ?? losacar)}, settings: s, receivedBy: 'Tia', markup: markup);
  Future<List<String>> audit(String action) async => [for (final a in await store.rows('audit')) if (a['action'] == action) '${a['details']}'];
  Future<Rec> med([String id = 'l']) async => (await store.get('products', id))!;

  test("a pack's cost on a line in single units is refused, saying which pack it looks like; by the pack it goes in", () async {
    await expectLater(receive([line(cost: 11500)]), throwsA(predicate((e) => '$e'.contains('11,500 a tablet is more than its retail price of') && '$e'.contains('it looks like a pack of 30') && '$e'.contains('Nothing was received.'))));
    expect(await store.rows('purchases'), isEmpty);
    expect(await store.rows('movements'), isEmpty);
    await receive([line(cost: 11500, recvPack: 'Box', recvSize: 30)]);
    expect((await store.rows('movements')).single['qty'], 150);
    expect((await med())['packs'], [{'name': 'Strip', 'size': 10}, {'name': 'Box', 'size': 30}]);
    expect(await audit('Pack added'), ['Losacar-H Tabs 30s: Box of 30 (on receiving)']);
  });

  test('a date that has passed is refused in the words of today, with the date as people write it', () async {
    await expectLater(receive([line(expiry: '2020-02-28')]), throwsA(predicate((e) => '$e'.contains('28') && '$e'.contains('has already passed'))));
  });

  test("the same batch at another price takes the latest cost; the change is in the audit log; the medicine's price stays", () async {
    await receive([line(cost: 383)]);
    expect(await audit('Cost changed'), isEmpty);
    final g = await receive([line(cost: 420)]);
    final b = (await store.rows('batches')).single;
    expect((b['cost'], (await med())['cost'], (await med())['price'], (await med())['wholesale']), (420, 420, 600, 500));
    expect((await audit('Cost changed')).single, allOf(contains('383'), contains('420'), contains('a tablet'), contains('(on receiving ${g['number']})')));
    expect(await audit('Price changed'), isEmpty);
  });

  test('a price typed is rounded only when the pharmacy asks for it, and never below the cost', () async {
    await receive([line(price: 633)]);
    expect((await med())['price'], 633);
    await receive([line(price: 688, batch: 'L2')], s: plain.copyWith(raw: {...plain.raw, 'roundTyped': true, 'priceRound': 50}));
    expect((await med())['price'], 700);
    expect(await audit('Price changed'), hasLength(2));
  });

  test('changes made on another device while the page was open are kept', () async {
    await store.update((d) => d.put('products', {...losacar, 'name': 'Losacar-H 50mg', 'reorder': 40}));
    await receive([line(cost: 390)]); // the page still has the old record
    expect((await med())['name'], 'Losacar-H 50mg');
    expect((await med())['reorder'], 40);
    await store.update((d) => d.del('products', 'l'));
    final before = (await store.rows('movements')).length;
    await expectLater(receive([line(cost: 390)]), throwsA(isA<DeliveryProblem>()));
    expect((await store.rows('movements')).length, before, reason: 'all of it or none of it');
  });

  test('a new medicine keeps its scanned barcode unless another medicine has it; the pack it came in is kept', () async {
    await store.update((d) => d.put('products', {...losacar, 'barcode': '7011'}));
    await receive([line(id: null, name: 'Zed Caps', price: 900, cost: 6000, recvPack: 'Box', recvSize: 10, barcode: '7011'), line(id: null, name: 'Yed Caps', price: 700, cost: 400, barcode: '7012')]);
    final all = await store.rows('products');
    Rec named(String n) => all.singleWhere((p) => p['name'] == n);
    expect(named('Yed Caps')['barcode'], '7012');
    expect(named('Zed Caps')['barcode'], isNot('7011'));
    expect(named('Zed Caps')['cost'], 600);
    expect(named('Zed Caps')['packs'], [{'name': 'Box', 'size': 10}]);
  });

  test('the pack and the markup used with a supplier are offered again', () async {
    final p = Product.fromRecord({...losacar, 'packs': [{'name': 'Box', 'size': 30}]});
    final bought = newestFirst([
      {'id': 'a', 'date': '2026-11-01', 'supplierId': 's1', 'markup': 30, 'items': [{'productId': 'l', 'pack': {'name': 'Strip', 'size': 10}}]},
      {'id': 'b', 'date': '2026-12-01', 'supplierId': 's1', 'markup': 45, 'items': [{'productId': 'l', 'pack': {'name': 'Box', 'size': 30}}]},
      {'id': 'c', 'date': '2026-12-20', 'supplierId': 's2', 'markup': 10, 'items': [{'productId': 'l'}]},
    ]);
    expect(lastFrom(bought, 's1')?.markup, 45);
    expect(habitPack(p, bought, 's1'), {'recvPack': 'Box', 'recvSize': 30.0, 'cost': '11490'});
    for (final none in [habitPack(p, bought, 's2'), habitPack(p, bought, ''), habitPack(Product.fromRecord(losacar), bought, 's1')]) {
      expect(none, isEmpty);
    }
    expect((await receive([line()], markup: 45))['markup'], 45);
  });

  test('scanned lines still to check stop the delivery, and say how many', () {
    final l = {...blankLine(), 'productId': 'l', 'qty': '2', 'read': {'name': 'x', 'check': ['pack']}};
    expect(checkForm({...blankForm(plain), 'lines': [l]}), '1 line still to check: compare it with the invoice and tap “Checked”');
    expect(checkForm({...blankForm(plain), 'lines': [{...l, 'read': {'name': 'x', 'check': ['pack'], 'ok': true}}]}), isNull);
  });

  test("a scan: a pack's price is taken as a pack to check, a name learned before is used, the unsure ones are suggested", () {
    final meds = [Product.fromRecord(losacar), Product.fromRecord({'id': 'a5', 'name': 'Amoxil 500mg Caps', 'cost': 100, 'price': 200}), Product.fromRecord({'id': 'z', 'name': 'Zinco Syrup', 'cost': 4000, 'price': 6000})];
    final d = PharmacyData(settings: plain, products: meds, stock: StockView(products: meds, batches: const [], index: StockIndex.of(const [])), customers: const [],
        suppliers: const [Supplier(id: 's1', name: 'Alpha Medics')], drafts: const [], features: const {});
    final x = fromScan({'supplier': 'ALPHA MEDICS LTD', 'items': [
      {'name': 'Losacar-H Tabs 30s', 'qty': 5, 'unitCost': 11500, 'batch': 'B', 'expiry': '2030-01-30'},
      {'name': 'Mystery item', 'qty': 1, 'unitCost': 4000, 'batch': 'B', 'expiry': '2030-01-30'},
      {'name': 'Amoxil 250mg caps', 'qty': 1, 'lineTotal': 100, 'page': 2, 'confidence': .5},
    ]}, d, 'Tia', purchases: [{'items': [{'invoiceName': 'Mystery item', 'productId': 'z'}]}]);
    expect(x.sup?.id, 's1');
    final [box, learned, unsure] = x.lines;
    expect((box['productId'], box['newPack'], box['recvPack'], box['recvSize'], box['cost']), ('l', true, 'Box', 30.0, '11500'));
    expect((box['read']! as Map)['check'], ['pack']);
    expect('${(box['read']! as Map)['note']}', 'priced as a pack of 30? check how many are in one pack');
    expect((learned['productId'], (learned['read']! as Map)['matchWhy']), ('z', 'received as this before'));
    expect((unsure['productId'], needsCheck(unsure)), ('', true));
    expect([for (final s in (unsure['read']! as Map)['suggest'] as List) (s as Map)['id']], ['a5']);
  });
}
