// Reorder as today's: what customers asked for, what isn't stocked, and an order request a manager approves.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';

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

void _low(Edit d) {
  d.put('products', {'id': 'q', 'name': 'Aaquil 500mg', 'unit': 'Tablet', 'cost': 100, 'price': 200, 'packs': [{'name': 'Box', 'size': 10}]});
  d.put('missedSales', {'id': 'm1', 'productId': 'q', 'name': '', 'qty': 60, 'user': 'Ivan', 'branchId': 'main', 'date': d.now});
  d.put('missedSales', {'id': 'm2', 'productId': null, 'name': 'Pretendix gel', 'qty': 1, 'user': 'Ivan', 'branchId': 'main', 'date': d.now});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('someone who can\'t approve sends a request', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reorder', size: _phone, can: {'stock.receive'}, change: _low);
    await a.until(find.textContaining('Review the request'));
    await shot(tester, 'reorder');
    expect(find.textContaining('Asked for 1 time while out of stock (60 wanted)'), findsOneWidget);
    expect(find.text('Pretendix gel × 1'), findsOneWidget);
    await _tap(a, find.byKey(const Key('order-settings')));
    await shot(tester, 'reorder-settings');
    await a.close();
  });

  testWidgets('a manager approves the request; the order shows its steps', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reorder?tab=orders', size: _phone, can: {'stock.receive', 'approve'}, change: (d) {
      d.put('purchaseOrders', {'id': 'po', 'number': 'PO-77', 'date': d.now, 'status': 'Requested', 'branchId': 'main', 'supplierId': '', 'supplierName': 'Pretend Pharma', 'createdBy': 'Ivan', 'requestedBy': 'Ivan Pretend',
        'items': [{'productId': 'q', 'name': 'Aaquil 500mg', 'qty': 20, 'cost': 100}]});
    });
    await a.until(find.textContaining('PO-77'));
    await _tap(a, find.byKey(const Key('approve-PO-77')));
    expect((await a.rows('purchaseOrders')).firstWhere((p) => p['id'] == 'po')['status'], 'Draft');
    await _tap(a, find.textContaining('PO-77'));
    expect(find.textContaining('approved by Tia Sample'), findsOneWidget);
    await shot(tester, 'reorder-po');
    await a.close();
  });
}
