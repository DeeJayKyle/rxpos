// Sales History as today's (src/pages/Sales.tsx) on the whole app: who sees what, returns, approvals and held sales.
// Fictional pharmacy and people. With RXPOS_SHOTS=<folder> its screens are saved as pictures.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _all = {'sales.view', 'sales.refund', 'sales.edit', 'pos.sell', 'dashboard'};

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  /// a sale just made: 2 strips (20 tablets) and a syrup
  void sell(Edit d, {String id = 't1', String number = 'T-1', String by = 'Test Person', Map<String, Object?> more = const {}}) => d.put('sales', {
        'id': id, 'number': number, 'date': d.now, 'branchId': 'main', 'type': 'retail', 'cashier': by, 'customerId': 'walk-in', 'customerName': 'Walk-in Customer',
        'payment': 'Cash', 'subtotal': 6000, 'discount': 0, 'tax': 0, 'total': 6000, 'paid': 6000, 'tendered': 10000, 'status': 'completed',
        'items': [
          {'id': 'tq', 'name': 'Quilomol 500mg', 'price': 100, 'cost': 40, 'qty': 20, 'pack': {'name': 'Strip', 'size': 10, 'count': 2, 'price': 1000}, 'alloc': const []},
          {'id': 'ts', 'name': 'Zentrasil Syrup', 'price': 4000, 'cost': 2500, 'qty': 1, 'alloc': const []},
        ],
        ...more,
      });

  Future<void> search(AppOnScreen app, String what) async {
    await app.tester.enterText(find.byType(TextField).first, what);
    await app.settle();
  }

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('part of a sale comes back: a credit note, and the sale can give back the rest ($name)', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/sales', size: size, can: _all, change: sell);
      await shot(tester, 'sales-$name');
      await search(app, 'T-1');
      await tester.tap(find.text('Walk-in Customer').first);
      await app.settle();
      await shot(tester, 'sales-receipt-$name');
      await tester.tap(find.byKey(const Key('refund')));
      await app.settle();
      expect(find.text('Refund UGX 6,000'), findsOneWidget);
      // one of the two strips, and no syrup
      await tester.enterText(find.byKey(const Key('return-0')), '1');
      await tester.enterText(find.byKey(const Key('return-1')), '0');
      await app.settle();
      expect(tester.widget<Text>(find.byKey(const Key('money-back'))).data, 'UGX 1,000');
      expect(tester.widget<ButtonStyleButton>(find.byKey(const Key('refund-go'))).onPressed, isNull, reason: 'why is it returned?');
      await tester.ensureVisible(find.byKey(const Key('refund-reason')));
      await tester.tap(find.byKey(const Key('refund-reason')));
      await app.settle();
      await tester.tap(find.text('Customer returned it').last);
      await app.settle();
      await tester.ensureVisible(find.byKey(const Key('return-0')));
      await app.settle(3);
      await shot(tester, 'sales-refund-$name');
      await tester.tap(find.text('Return and give back UGX 1,000'));
      await app.settle(20);
      expect(find.text('RETURN · CREDIT NOTE'), findsOneWidget, reason: 'its credit note opens, to print');
      await shot(tester, 'sales-credit-note-$name');
      final note = (await app.rows('sales')).where((s) => s['returnOf'] == 't1').single;
      expect((note['total'], note['refundReason']), (-1000, 'Customer returned it'));
      expect((await app.rows('movements')).where((m) => m['ref'] == note['number']).single['qty'], 10);

      await tester.tapAt(const Offset(4, 4)); // beside the credit note
      await app.settle();
      if (find.text('RETURN · CREDIT NOTE').evaluate().isNotEmpty) {
        Navigator.of(tester.element(find.text('RETURN · CREDIT NOTE'))).pop();
        await app.settle();
      }
      expect(find.textContaining('1 sale'), findsWidgets, reason: 'the return is not counted as a sale');
      expect(find.text('return of T-1'), findsOneWidget);
      expect(find.text('UGX 5,000'), findsWidgets, reason: 'the total is net of it');
      expect(tester.takeException(), isNull);
      await app.close();
    });
  }

  testWidgets('without "See all sales": only my own receipts from today, no total, nothing to export', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/sales', size: const Size(400, 800), can: {'pos.sell', 'dashboard'}, change: (d) => sell(d, by: 'Someone Else'));
    expect(find.textContaining('your receipts from today'), findsOneWidget);
    expect(find.byKey(const Key('sales-total')), findsNothing);
    expect(find.textContaining('T-1'), findsNothing);
    expect(find.text('CSV'), findsNothing);
    await app.close();
  });

  testWidgets('a big refund needs a manager; the filters wait behind their button; a split sale is found by each way it was paid', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/sales', can: _all, change: (d) {
      // the person signed in can't approve; Ada can
      d.put('roles', {'id': 'admin2', 'name': 'Approver', 'permissions': ['approve']});
      d.put('users', {'id': 'ada', 'name': 'Ada Manager', 'role': 'admin2'});
      sell(d, more: {'total': 600000, 'subtotal': 600000, 'paid': 600000, 'payment': 'Split', 'payments': [{'method': 'Cash', 'type': 'cash', 'amount': 200000}, {'method': 'Airtel Tin', 'type': 'other', 'amount': 400000}]});
    });
    expect(find.byKey(const Key('filter-Payment')), findsNothing);
    await tester.tap(find.byKey(const Key('filters')));
    await app.settle();
    await tester.tap(find.byKey(const Key('filter-Payment')));
    await app.settle();
    await tester.tap(find.text('Airtel Tin').last);
    await app.settle();
    expect(find.textContaining('1 sale ·'), findsWidgets);
    await shot(tester, 'sales-filters-tablet');
    await tester.tap(find.text('View'));
    await app.settle();
    expect(find.text('Edit sale'), findsNothing, reason: 'a sale paid several ways is refunded or returned, not edited');
    expect(find.text('Paid (Cash)'), findsOneWidget);
    expect(find.text('Paid (Airtel Tin)'), findsOneWidget);
    // all of it is over the limit: only a manager's PIN or password lets it through
    await tester.tap(find.byKey(const Key('refund')));
    await app.settle();
    expect(find.text('Give back UGX 200,000 in cash from the drawer and UGX 400,000 by Airtel Tin. RxPOS records it; money other than cash is paid back by hand.'), findsOneWidget);
    await tester.tap(find.byKey(const Key('refund-reason')));
    await app.settle();
    await tester.tap(find.text('Sold twice by mistake').last);
    await app.settle();
    await tester.ensureVisible(find.byKey(const Key('refund-approver')));
    await tester.tap(find.byKey(const Key('refund-approver')));
    await app.settle();
    await tester.tap(find.text('Ada Manager').last);
    await app.settle();
    await tester.enterText(find.byKey(const Key('refund-secret')), 'not their password');
    await app.settle();
    await tester.tap(find.byKey(const Key('refund-go')));
    await app.settle();
    expect(find.text('That PIN or password is not right for Ada Manager.'), findsOneWidget);
    expect((await app.rows('sales')).singleWhere((s) => s['id'] == 't1')['status'], 'completed');
    await app.close();
  });
}
