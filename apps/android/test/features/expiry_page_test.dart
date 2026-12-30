// Expiring and expired stock: the monthly check, a manager's approval, and a medicine's own panel with its near-expiry price.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/core/rules/js.dart';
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

String _in(int days) => localDate(DateTime.now().add(Duration(days: days)));

void _stock(Edit d) {
  d.put('products', {'id': 'q', 'name': 'Aaquil 500mg', 'unit': 'Tablet', 'cost': 100, 'price': 200});
  d.put('batches', {'id': 'old', 'productId': 'q', 'batch': 'OLD1', 'expiry': _in(-9), 'cost': 100});
  d.put('batches', {'id': 'soon', 'productId': 'q', 'batch': 'SOON1', 'expiry': _in(20), 'cost': 100});
  d.move(productId: 'q', qty: 700, type: 'Purchase', batchId: 'old');
  d.move(productId: 'q', qty: 300, type: 'Purchase', batchId: 'soon');
  for (final (n, day, cost) in [(1, '2026-05-01', 80), (2, '2026-08-01', 100)]) {
    d.put('purchases', {'id': 'g$n', 'number': 'GRN-X$n', 'date': day, 'supplierId': 'sup', 'supplierName': 'Pretend Pharma', 'total': 1000, 'paid': 1000, 'branchId': 'main',
      'items': [{'productId': 'q', 'name': 'Aaquil 500mg', 'qty': 10, 'cost': cost}]});
  }
  d.put('priceChanges', {'id': 'pc', 'date': d.now, 'productId': 'q', 'name': 'Aaquil 500mg', 'k': 'price', 'from': 150, 'to': 200, 'by': 'Tia Sample', 'how': 'Medicines', 'branchId': 'main'});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('the monthly check writes off every expired batch once, with its reason', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/expiry?tab=expired', size: _phone, change: _stock);
    await a.until(find.text('Aaquil 500mg'));
    await shot(tester, 'expiry');
    await _tap(a, find.byKey(const Key('write-off-all')));
    await shot(tester, 'expiry-write-off');
    await _tap(a, find.byKey(const Key('write-off')));
    await a.until(find.textContaining('No expired stock'));
    final gone = (await a.rows('movements')).where((m) => m['type'] == 'Expired write-off' && m['batchId'] == 'old').single;
    expect((gone['qty'], gone['reason']), (-700, 'expired'));
    expect(StockIndex.of((await a.rows('movements')).map(Movement.fromRecord)).belowZero('main'), isEmpty);
    await a.close();
  });

  testWidgets('without the right to see costs, no value is shown anywhere on the page', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/expiry?tab=expired', size: _phone, change: _stock, can: {'dashboard', 'inventory.view'});
    await a.until(find.text('Aaquil 500mg'));
    expect(find.textContaining('UGX'), findsNothing);
    expect(find.byKey(const Key('expiry-months')), findsNothing);
    expect(find.byKey(const Key('write-off-all')), findsNothing);
    await a.close();
  });

  testWidgets('a month opens the calendar; the medicine panel offers a near-expiry price a person approves', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/expiry', change: _stock);
    final soon = DateTime.parse(_in(20));
    await _tap(a, find.byKey(Key('month-${soon.year}-${soon.month}')));
    expect(find.byKey(const Key('expiry-calendar')), findsOneWidget);
    await shot(tester, 'expiry-calendar');
    await _tap(a, find.text('List'));
    await a.close();

    final b = AppOnScreen(tester);
    await b.open('/inventory?q=aaquil', size: _phone, change: _stock);
    await _tap(b, find.text('Aaquil 500mg'));
    await b.until(find.byKey(const Key('medicine-insight')));
    await shot(tester, 'medicine-panel');
    expect(find.text('Retail: UGX 150 to UGX 200 · Tia Sample, ${_day()}', findRichText: true), findsOneWidget);
    await _tap(b, find.byKey(const Key('approve-offer')));
    await _tap(b, find.text('Approve the offer'));
    final p = (await b.rows('products')).firstWhere((p) => p['id'] == 'q');
    expect((p['price'], rec(p['nearExpiryOffer'])['price'], rec(p['nearExpiryOffer'])['by']), (200, 150, 'Tia Sample'));
    expect(find.textContaining('Offer on: UGX 150'), findsOneWidget);
    await shot(tester, 'medicine-offer');
    await b.close();
  });
}

String _day() {
  final t = today();
  return '${t.substring(8)}/${t.substring(5, 7)}/${t.substring(0, 4)}';
}
