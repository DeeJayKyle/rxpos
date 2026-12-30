// Purchase History as today's: a delivery whose stock never went in is flagged and put back once, a corrected cost is the
// medicine's cost too, a closed day and a delivery changed meanwhile are refused.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/rules/dates.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 740);
const _all = {'purchases', 'purchases.edit', 'stock.receive', 'costs.edit', 'inventory.edit', 'reports.view'};

Future<void> _tap(AppOnScreen a, Finder f) async {
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f.first), alignment: .5);
  await a.settle(3);
  await a.tester.tap(f.first);
  await a.settle();
}

/// GRN-Q1: 50 Quilomol received (its stock is in) and 20 Rovamine whose stock never went in
void _delivery(Edit d) {
  for (final (id, name) in [('q', 'Quilomol 500mg'), ('v', 'Rovamine 10mg')]) {
    d.put('products', {'id': id, 'name': name, 'form': 'Tablets', 'unit': 'Tablet', 'cost': 100, 'price': 200, 'packs': [{'name': 'Box', 'size': 10}]});
  }
  d.put('batches', {'id': 'qb', 'productId': 'q', 'batch': 'Q1', 'expiry': '2029-06-30', 'cost': 100});
  d.move(productId: 'q', qty: 50, type: 'Purchase', ref: 'INV-7', batchId: 'qb');
  d.put('purchases', {'id': 'gq', 'number': 'GRN-Q1', 'supplierId': '', 'supplierName': 'Pretend Pharma', 'invoice': 'INV-7', 'date': today(), 'branchId': 'main', 'total': 8000, 'paid': 8000, 'receivedBy': 'Ivan Pretend', 'items': [
    {'productId': 'q', 'name': 'Quilomol 500mg', 'qty': 50, 'cost': 100, 'batch': 'Q1', 'expiry': '2029-06-30', 'batchId': 'qb'},
    {'productId': 'v', 'name': 'Rovamine 10mg', 'qty': 20, 'cost': 150, 'batch': 'V1', 'expiry': '2029-08-31'},
  ]});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('the stock of a delivery that never went in is put back once, with its cost', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/purchases', size: _phone, can: _all, change: _delivery);
    await a.until(find.text('No stock'));
    expect(find.text('No stock'), findsOneWidget);
    await shot(tester, 'purchases-no-stock');
    await _tap(a, find.textContaining('GRN-Q1'));
    expect(find.textContaining('1 line of this delivery never added its stock'), findsOneWidget);
    await shot(tester, 'purchase-view');
    await _tap(a, find.byKey(const Key('put-stock-back')));
    expect(find.textContaining('Rovamine 10mg: 20 × UGX 150, batch V1'), findsOneWidget);
    await _tap(a, find.byKey(const Key('confirm-yes')));
    await a.settle();
    expect(find.byKey(const Key('missing-stock')), findsNothing);
    final m = (await a.rows('movements')).where((m) => m['productId'] == 'v').toList();
    expect(m.single['id'], 'stockback-gq-1-20');
    expect((m.single['qty'], m.single['type'], m.single['ref']), (20, 'Purchase', 'INV-7'));
    expect((await a.rows('products')).firstWhere((p) => p['id'] == 'v')['cost'], 150);
    final g = (await a.rows('purchases')).firstWhere((p) => p['id'] == 'gq');
    expect(((g['items']! as List).last as Map)['batchId'], m.single['batchId']);
    expect((await a.rows('audit')).any((x) => x['action'] == 'Stock put back'), isTrue);
    await a.close();
  });

  testWidgets('correcting a delivery on a phone: the cost follows the total and becomes the medicine\'s cost', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/purchases', size: _phone, can: _all, change: _delivery);
    await _tap(a, find.byKey(const Key('edit-GRN-Q1')));
    expect(find.text('50 tablets = 5 Boxes'), findsOneWidget);
    expect(find.byKey(const Key('purchase-delete')), findsNothing);
    await shot(tester, 'purchase-edit');
    await tester.enterText(find.widgetWithText(TextFormField, 'Line total').first, '6000');
    await a.settle(3);
    await tester.enterText(find.byKey(const Key('purchase-reason')), 'invoice said 6,000');
    // a date that can't be read is never saved as the old one
    await tester.enterText(find.widgetWithText(TextField, 'Expiry').first, '99/2029');
    await a.settle(3);
    await _tap(a, find.text('Save changes'));
    expect(find.textContaining('Expiry: not a date'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Expiry').first, '06/2029');
    await a.settle(3);
    await _tap(a, find.text('Save changes'));
    await a.settle();
    final p = (await a.rows('products')).firstWhere((p) => p['id'] == 'q'), g = (await a.rows('purchases')).firstWhere((p) => p['id'] == 'gq');
    expect((p['cost'], g['total']), (120, 9000));
    expect((await a.rows('audit')).any((x) => x['action'] == 'Cost changed' && '${x['details']}'.contains('on editing GRN-Q1')), isTrue);
    await a.close();
  });

  testWidgets('a delivery of a closed day, or changed since it was opened, is not edited', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/purchases', size: _phone, can: _all, change: _delivery);
    await _tap(a, find.byKey(const Key('edit-GRN-Q1')));
    await tester.enterText(find.byKey(const Key('purchase-reason')), 'x');
    await a.live(() => a.store.update((d) async => d.put('purchases', {...(await a.store.get('purchases', 'gq'))!, 'notes': 'other till', 'updatedAt': '2099-01-01T00:00:00.000Z'})));
    await _tap(a, find.text('Save changes'));
    expect(find.textContaining('was changed since it was opened'), findsOneWidget);
    await a.live(() => a.store.update((d) => d.put('dayCloses', {'id': 'main|${today()}', 'day': today(), 'branchId': 'main'})));
    await _tap(a, find.text('Save changes'));
    expect(find.textContaining('That day or month is closed'), findsOneWidget);
    expect((await a.rows('movements')).where((m) => m['type'] == 'Purchase edit' && m['ref'] == 'GRN-Q1'), isEmpty);
    await a.close();
  });
}
