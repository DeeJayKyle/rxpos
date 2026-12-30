// Stock put right after two tills sold the last packs, and the people to call about a recalled batch.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/rules/stock.dart';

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

void _sale(Edit d, String no, String batch, {Map<String, Object?> more = const {}, double qty = 2}) {
  d.put('sales', {'id': no, 'number': no, 'date': d.now, 'status': 'completed', 'branchId': 'main', 'total': 400, 'paid': 400, 'method': 'Cash', 'customerId': 'walk-in', 'customerName': 'Walk-in', 'cashier': 'Ivan Pretend',
    'items': [{'id': 'q', 'name': 'Aaquil 500mg', 'qty': qty, 'price': 200, 'cost': 100, 'alloc': [{'batchId': batch, 'qty': qty}]}], ...more});
  d.move(productId: 'q', qty: -qty, type: 'Sale', ref: no, user: 'Ivan Pretend', batchId: batch);
}

void _stock(Edit d) {
  d.put('products', {'id': 'q', 'name': 'Aaquil 500mg', 'unit': 'Tablet', 'cost': 100, 'price': 200, 'controlled': true});
  d.put('batches', {'id': 'b1', 'productId': 'q', 'batch': 'LOT7', 'expiry': '2027-08-31', 'cost': 100});
  d.put('batches', {'id': 'b2', 'productId': 'q', 'batch': 'LOT8', 'expiry': '2028-08-31', 'cost': 100});
  d.move(productId: 'q', qty: 3, type: 'Purchase', batchId: 'b1');
  d.move(productId: 'q', qty: 20, type: 'Purchase', batchId: 'b2');
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('a batch sold below zero is put right from the one the units came from', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/', size: _phone, change: _stock);
    await a.live(() => a.store.update((d) => _sale(d, 'R-MAIN-01-000001', 'b1')));
    await a.live(() => a.store.update((d) => _sale(d, 'R-MAIN-02-000001', 'b1')));
    await _tap(a, find.byKey(const Key('conflicts')));
    await a.until(find.byKey(const Key('reassign-q')));
    expect(find.text('Till 2 · Ivan Pretend', skipOffstage: false), findsNothing); // said together with the time
    expect(find.textContaining('Till 2 · Ivan Pretend · '), findsOneWidget);
    await shot(tester, 'conflicts');
    await _tap(a, find.byKey(const Key('reassign-q')));
    final index = StockIndex.of((await a.rows('movements')).map(Movement.fromRecord));
    expect((index.ofBatch('main', 'b1'), index.ofBatch('main', 'b2'), index.ofProduct('main', 'q')), (0.0, 19.0, 19.0));
    await a.until(find.text('Everything is put right. No batch is below zero.'));
    expect((await a.rows('sales')).firstWhere((s) => s['id'] == 'R-MAIN-02-000001')['items'], isNotEmpty);
    await a.close();
  });

  testWidgets('a recall lists the people to call and remembers who was reached', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/controlled', size: _phone, change: (d) {
      _stock(d);
      d.put('customers', {'id': 'cx', 'name': 'Kaya Sample', 'phone': '0700000001'});
      _sale(d, 'R-1', 'b1', more: {'customerId': 'cx', 'customerName': 'Kaya Sample', 'controlled': {'patient': 'Kaya Sample', 'idNo': 'X-1', 'prescriber': 'Dr Pretend', 'rxNo': 'RX-1'}});
      _sale(d, 'R-2', 'b1', qty: 1);
      _sale(d, 'R-3', 'b2');
    });
    await a.until(find.byKey(const Key('controlled-medicine')));
    await tester.tap(find.byKey(const Key('controlled-medicine')));
    await a.settle();
    await tester.tap(find.text('Aaquil 500mg').last);
    await a.settle();
    expect(find.text('Patient Kaya Sample · X-1'), findsOneWidget);
    expect(find.text('Balance 18'), findsOneWidget);
    await shot(tester, 'controlled');
    await _tap(a, find.text('Batch recall lookup'));
    await tester.enterText(find.byKey(const Key('recall-batch')), 'lot7');
    await a.settle();
    expect(find.text('People to call: 2 · 0 reached'), findsOneWidget);
    await _tap(a, find.byKey(const Key('reached-0')));
    expect(find.text('People to call: 2 · 1 reached'), findsOneWidget);
    final r = (await a.rows('recalls')).single;
    expect((r['id'], r['name'], r['by']), ('lot7|c:cx', 'Kaya Sample', 'Tia Sample'));
    await shot(tester, 'recall');
    await _tap(a, find.byKey(const Key('reached-0')));
    expect(await a.rows('recalls'), isEmpty);
    await a.close();
  });
}
