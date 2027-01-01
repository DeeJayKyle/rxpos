// Returns to suppliers, suppliers with what was bought, and the reports about them, branches, staff and prices.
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

void _bought(Edit d) {
  d.put('suppliers', {'id': 'sup', 'name': 'Pretend Pharma', 'phone': '0700000001'});
  d.put('products', {'id': 'q', 'name': 'Aaquil 500mg', 'unit': 'Tablet', 'cost': 100, 'price': 200});
  d.put('batches', {'id': 'qb', 'productId': 'q', 'batch': 'Q1', 'expiry': '2099-05-31', 'cost': 100});
  d.move(productId: 'q', qty: 1200, type: 'Purchase', batchId: 'qb');
  d.put('purchases', {'id': 'g1', 'number': 'GRN-X1', 'date': today(), 'supplierId': 'sup', 'supplierName': 'Pretend Pharma', 'total': 90000, 'paid': 90000, 'branchId': 'main',
    'items': [{'productId': 'q', 'name': 'Aaquil 500mg', 'qty': 900, 'cost': 100, 'batchId': 'qb'}]});
  d.put('purchaseOrders', {'id': 'o1', 'number': 'PO-X1', 'date': today(), 'sentAt': '${localDate(DateTime.now().subtract(const Duration(days: 4)))}T08:00:00.000Z', 'purchaseId': 'g1', 'supplierId': 'sup', 'status': 'Received',
    'items': [{'productId': 'q', 'name': 'Aaquil 500mg', 'qty': 1000}]});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('a return keeps what was typed until it can be saved, then takes the stock out once', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/returns', size: _phone, change: _bought);
    await _tap(a, find.text('New return'));
    await tester.enterText(find.byKey(const Key('return-search')), 'aaquil');
    await a.settle(4);
    await _tap(a, find.widgetWithText(ListTile, 'Aaquil 500mg'));
    expect(find.text('Pretend Pharma'), findsWidgets, reason: 'the supplier of that batch is filled in');
    await tester.enterText(find.byKey(const Key('return-qty-0')), '5000');
    await _tap(a, find.text('Save return'));
    expect(find.textContaining('return between 1 and'), findsOneWidget);
    expect((await a.rows('supplierReturns')).where((r) => r['supplierId'] == 'sup'), isEmpty);
    await shot(tester, 'return-form');
    await tester.enterText(find.byKey(const Key('return-qty-0')), '1200');
    await _tap(a, find.text('Save return'));
    final r = (await a.rows('supplierReturns')).where((r) => r['supplierId'] == 'sup').single;
    expect((r['total'], r['settle'], recs(r['items']).single['qty']), (120000, 'credit', 1200));
    expect(StockIndex.of((await a.rows('movements')).map(Movement.fromRecord)).ofBatch('main', 'qb'), 0);
    await a.close();
  });

  testWidgets('a second supplier with the same name is asked about', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/suppliers', change: _bought);
    await a.until(find.text('Pretend Pharma'));
    expect(find.textContaining('90,000'), findsWidgets);
    await shot(tester, 'suppliers');
    await _tap(a, find.text('Add supplier'));
    final form = find.byType(AlertDialog);
    await tester.enterText(find.descendant(of: form, matching: find.byType(TextField)).first, ' pretend  PHARMA ');
    await tester.enterText(find.descendant(of: form, matching: find.byType(TextField)).at(2), '+256700000001');
    await _tap(a, find.descendant(of: form, matching: find.widgetWithText(FilledButton, 'Save')));
    expect(find.textContaining('A supplier called “Pretend Pharma” is already in the list.'), findsWidgets);
    expect(find.textContaining('Pretend Pharma already has this phone number.'), findsWidgets);
    expect((await a.rows('suppliers')).where((s) => '${s['name']}'.toLowerCase().contains('pretend')).length, 1);
    await a.close();
  });

  testWidgets('reports: supplier scores, price changes, branches and refunds by person', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reports', change: (d) {
      _bought(d);
      d.put('branches', {'id': 'b2', 'name': 'Pretend Road'});
      d.put('priceChanges', {'id': 'pc', 'date': d.now, 'productId': 'q', 'name': 'Aaquil 500mg', 'k': 'price', 'from': 200, 'to': 250, 'by': 'Tia Sample', 'how': 'Medicines', 'branchId': 'main'});
      d.put('sales', {'id': 'far', 'number': 'R-F-1', 'date': d.now, 'branchId': 'b2', 'cashier': 'Zed Sample', 'status': 'refunded', 'refundedAt': d.now, 'refundedBy': 'Zed Sample', 'refundReason': 'Wrong item',
        'total': 30000, 'paid': 30000, 'method': 'Cash', 'customerId': 'walk-in', 'items': [{'id': 'q', 'name': 'Aaquil 500mg', 'qty': 60, 'price': 500, 'cost': 300}]});
    });
    await _tap(a, find.text('Refunds & discounts'));
    expect(find.text('Wrong item'), findsNothing, reason: 'the report opens on the branch worked at; this refund is another branch\'s');
    await _tap(a, find.byKey(const Key('branch-filter')));
    await _tap(a, find.text('All branches').last);
    expect(find.text('Wrong item'), findsOneWidget);
    await shot(tester, 'report-checks');
    await _tap(a, find.text('Compare branches'));
    expect(find.text('Pretend Road'), findsWidgets);
    await shot(tester, 'report-compare');
    await _tap(a, find.descendant(of: find.byKey(const Key('report-groups')), matching: find.text('Money')));
    await _tap(a, find.widgetWithText(ChoiceChip, 'Suppliers'));
    expect(find.text('Aaquil 500mg: 100 of 1000'), findsOneWidget);
    expect(find.text('10%'), findsOneWidget);
    expect(find.text('4'), findsOneWidget);
    await shot(tester, 'report-suppliers');
    await _tap(a, find.widgetWithText(ChoiceChip, 'Price changes'));
    expect(find.text('+25%'), findsOneWidget);
    await _tap(a, find.widgetWithText(ChoiceChip, 'Cost'));
    expect(find.text('+25%'), findsNothing);
    await shot(tester, 'report-prices');
    await a.close();
  });

  testWidgets('reports on a phone at the largest text', (tester) async {
    final a = AppOnScreen(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await a.open('/reports', size: _phone, change: _bought);
    await _tap(a, find.descendant(of: find.byKey(const Key('report-groups')), matching: find.text('Money')));
    await _tap(a, find.widgetWithText(ChoiceChip, 'Suppliers'));
    await a.until(find.text('Aaquil 500mg: 100 of 1000'));
    await shot(tester, 'report-suppliers-phone');
    await a.close();
  });
}
