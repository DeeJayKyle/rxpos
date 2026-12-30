// Shelves, labels, kits and the import, against today's rules.
import 'package:drift/native.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/features/extras/domain/import_sheet.dart';
import 'package:rxpos/features/inventory/presentation/shelves_screen.dart' show compareCodes;

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 740);

Future<void> _tap(AppOnScreen a, Finder f) async {
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f.first), alignment: .5);
  await a.settle(3);
  await a.tester.tap(f.first);
  await a.settle();
}

String _in(int days) => localDate(DateTime.now().add(Duration(days: days)));

void _shelves(Edit d) {
  for (final (id, name, shelf) in [('q1', 'Aaquil 500mg', 'A2'), ('q2', 'Aaquor Syrup', 'A10'), ('q3', 'Aaquen Gel', 'Fridge'), ('q4', 'Aaquat Drops', '')]) {
    d.put('products', {'id': id, 'name': name, 'form': 'Tablets', 'price': 200, 'cost': 100, 'shelf': shelf, 'barcode': id == 'q4' ? '' : '99$id'});
    d.move(productId: id, qty: 10, type: 'Purchase', batchId: 'b$id');
    d.put('batches', {'id': 'b$id', 'productId': id, 'batch': 'B$id', 'expiry': _in(300), 'cost': 100});
  }
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  test('shelves read A2 before A10', () {
    expect(['Fridge', 'A10', 'b1', 'A2', 'A 3']..sort(compareCodes), ['A2', 'A 3', 'A10', 'b1', 'Fridge']);
  });

  group('import', () {
    late AppDatabase db;
    late RecordStore store;
    setUp(() {
      db = AppDatabase(NativeDatabase.memory());
      store = RecordStore(db);
    });
    tearDown(() => db.close());
    Future<({int added, int updated, int skipped, int stocked})> run(String csv, {bool costs = true, bool prices = true}) {
      final sheet = toSheet('stock.csv', parseCsv(csv));
      return importSheet(store, sheet, autoMap(sheet.headers), skipExisting: false, retailMarkup: 50, wholesaleMarkup: 25, user: 'Tia', branchId: 'main', costs: costs, prices: prices);
    }

    test('expired stock is left out, its medicine is not', () async {
      final r = await run('Name,Cost,Stock,Batch,Expiry\nOldmox,100,5,O1,${_in(-3)}\nNewmox,100,5,N1,${_in(300)}\nTodaymox,100,5,T1,${today()}');
      expect((r.added, r.stocked), (3, 2));
      expect((await store.rows('batches')).map((b) => b['batch']), unorderedEquals(['N1', 'T1']));
    });

    test('without price rights an existing medicine keeps its cost and prices; a new one gets the file\'s', () async {
      await store.update((d) => d.put('products', {'id': 'p1', 'name': 'Panadol', 'price': 400, 'wholesale': 350, 'cost': 250, 'generic': ''}));
      await run('Name,Generic,Cost,Retail price,Wholesale price\nPanadol,Paracetamol,1,2,3\nFreshol,Pretendol,100,200,150', costs: false, prices: false);
      final p = (await store.get('products', 'p1'))!;
      expect((p['generic'], p['cost'], p['price'], p['wholesale']), ('Paracetamol', 250, 400, 350));
      final f = (await store.rows('products')).firstWhere((p) => p['name'] == 'Freshol');
      expect((f['cost'], f['price'], f['wholesale']), (100, 200, 150));
    });
  });

  testWidgets('the import asks before it leaves out expired stock', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/import', size: _phone);
    await _tap(a, find.text('Excel / CSV file'));
    await tester.enterText(find.byKey(const Key('import-paste')), 'Name,Cost,Stock,Batch,Expiry\nOldmox,100,5,O1,2020-01-31');
    await _tap(a, find.text('Use the pasted rows'));
    await shot(tester, 'import');
    await _tap(a, find.text('Import 1 row'));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    expect(find.text('1 row is already expired'), findsOneWidget);
    expect(find.textContaining('Oldmox (31/01/2020)'), findsOneWidget);
    await _tap(a, find.byKey(const Key('confirm-yes')));
    await a.until(find.textContaining('1 added'));
    expect((await a.rows('batches')).where((b) => b['batch'] == 'O1'), isEmpty);
    await a.close();
  });

  testWidgets('shelves on a phone: the map, one shelf, and a medicine put on it', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/shelves', size: _phone, change: _shelves);
    await a.until(find.byKey(const Key('shelf-map')));
    await shot(tester, 'shelves');
    await _tap(a, find.byKey(const Key('shelf-cell-A10')));
    await a.until(find.text('Aaquor Syrup'));
    expect(find.text('Aaquil 500mg'), findsNothing);
    await _tap(a, find.byKey(const Key('shelf-cell-A10')));
    await tester.enterText(find.byType(TextField).first, 'aaquat');
    await a.settle(20);
    await _tap(a, find.byKey(const Key('shelf-med-q4')));
    await _tap(a, find.byKey(const Key('shelf-put')));
    await tester.enterText(find.byKey(const Key('shelf-name')), 'A2');
    await a.settle();
    await _tap(a, find.widgetWithText(FilledButton, 'Put on shelf'));
    await a.until(find.textContaining('put on shelf A2'));
    final p = (await a.rows('products')).firstWhere((p) => p['id'] == 'q4');
    expect((p['shelf'], p['price']), ('A2', 200));
    await a.close();
  });

  testWidgets('labels: a missing barcode is made, a typed number of labels, dates as people write them', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/labels?ids=q1', size: _phone, change: _shelves);
    await tester.enterText(find.byKey(const Key('labels-search')), 'aaquat');
    await a.settle();
    await _tap(a, find.widgetWithText(ListTile, 'Aaquat Drops'));
    await a.until(find.byKey(const ValueKey('label-q4')));
    expect('${(await a.rows('products')).firstWhere((p) => p['id'] == 'q4')['barcode']}', isNotEmpty);
    await tester.enterText(find.descendant(of: find.byKey(const ValueKey('label-q1')), matching: find.byType(TextFormField)), '12');
    await a.settle();
    expect(find.text('Print 13 labels'), findsOneWidget);
    final e = _in(300);
    expect(find.text('Exp ${e.substring(8)}/${e.substring(5, 7)}/${e.substring(0, 4)}'), findsNWidgets(13));
    await shot(tester, 'labels');
    await a.close();
  });

  testWidgets('kits: sales with their profit, and no cost without the right', (tester) async {
    void kit(Edit d) {
      _shelves(d);
      d.put('products', {'id': 'k1', 'name': 'Aaqua Kit', 'form': 'Kit', 'unit': 'Kit', 'price': 500, 'cost': 200, 'kit': {'icon': 'package', 'color': '#0f766e', 'price': 500,
        'items': [{'productId': 'q1', 'qty': 2}]}});
      d.put('sales', {'id': 'sk', 'number': 'R-K1', 'date': DateTime.now().toUtc().toIso8601String(), 'status': 'completed', 'branchId': 'main', 'total': 1000,
        'items': [{'id': 'k1', 'name': 'Aaqua Kit', 'qty': 2, 'price': 500, 'cost': 200, 'kit': {'components': [{'id': 'q1', 'qty': 2}]}}]});
    }

    final a = AppOnScreen(tester);
    await a.open('/kits', size: _phone, change: kit);
    await a.until(find.byKey(const Key('kitcard-k1')));
    expect(find.textContaining('2 sold · UGX 1,000 · profit UGX 600'), findsWidgets);
    await shot(tester, 'kits');
    await a.close();

    final b = AppOnScreen(tester);
    await b.open('/kits', size: _phone, change: kit, can: {'inventory.view'});
    await b.until(find.byKey(const Key('kitcard-k1')));
    expect(find.textContaining('profit'), findsNothing);
    expect(find.text('Cost'), findsNothing);
    expect(find.text('Margin'), findsNothing);
    await b.close();
  });
}
