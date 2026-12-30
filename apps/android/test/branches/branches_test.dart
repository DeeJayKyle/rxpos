// Branches as today's: every branch on one screen, own hours and prices, stock requests and transfers received once.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/entities/movement.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/stock.dart';
import 'package:rxpos/features/branches/domain/transfers.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 740);
final _soon = DateTime.now().add(const Duration(days: 60)).toIso8601String().substring(0, 10);

Future<void> _tap(AppOnScreen a, Finder f) async {
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f.first), alignment: .5);
  await a.settle(3);
  await a.tester.tap(f.first);
  await a.settle();
}

Future<void> _type(AppOnScreen a, String key, String text) async {
  await a.until(find.byKey(Key(key)));
  await a.tester.enterText(find.byKey(Key(key)), text);
  await a.settle(4);
}

/// A second branch: Aaquil is low here and plenty there; Bestazol expires here and sells there
void _two(Edit d) {
  d.put('branches', {'id': 'b2', 'name': 'Pretend Road'});
  d.put('products', {'id': 'q', 'name': 'Aaquil 500mg', 'unit': 'Tablet', 'cost': 100, 'price': 200, 'reorder': 10});
  d.put('products', {'id': 'z', 'name': 'Bestazol 20mg', 'unit': 'Capsule', 'cost': 300, 'price': 500});
  d.put('batches', {'id': 'qb', 'productId': 'q', 'batch': 'Q1', 'expiry': '2028-05-31', 'cost': 100});
  d.put('batches', {'id': 'zb', 'productId': 'z', 'batch': 'Z1', 'expiry': _soon, 'cost': 300});
  d.move(productId: 'q', qty: 4, type: 'Purchase', batchId: 'qb');
  d.move(productId: 'q', qty: 90, type: 'Purchase', batchId: 'qb', branchId: 'b2');
  d.move(productId: 'z', qty: 50, type: 'Purchase', batchId: 'zb');
  d.put('sales', {'id': 'far', 'number': 'R-F-1', 'date': d.now, 'branchId': 'b2', 'status': 'completed', 'total': 30000, 'paid': 30000, 'method': 'Cash', 'customerId': 'walk-in', 'customerName': 'Walk-in', 'cashier': 'Ivan Pretend',
    'items': [{'id': 'z', 'name': 'Bestazol 20mg', 'qty': 60, 'price': 500, 'cost': 300, 'alloc': <Object?>[]}]});
}

Future<double> _at(AppOnScreen a, String branch, String id) async => StockIndex.of((await a.rows('movements')).map(Movement.fromRecord)).ofProduct(branch, id);

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('asking another branch for stock moves nothing until it is sent', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/transfers', size: _phone, change: _two);
    await a.until(find.byKey(const Key('move-before-expiry')));
    expect(find.textContaining('Better at Pretend Road'), findsOneWidget);
    await shot(tester, 'transfers');
    await _tap(a, find.byKey(const Key('ask-stock')));
    await _tap(a, find.byKey(const Key('add-low')));
    expect(find.text('Aaquil 500mg'), findsOneWidget);
    await shot(tester, 'transfer-ask');
    await _tap(a, find.byKey(const Key('transfer-save')));
    final t = (await a.rows('transfers')).where((t) => t['status'] == 'Requested' && t['toId'] == 'main').single;
    expect((t['fromId'], recs(t['items']).single['productId'], recs(t['items']).single['qty']), ('b2', 'q', 16));
    expect(await _at(a, 'b2', 'q'), 90);
    await a.settle(60); // the message at the bottom goes away
    await _tap(a, find.byKey(Key('cancel-${t['number']}')));
    await _tap(a, find.widgetWithText(FilledButton, 'Cancel request'));
    expect((await a.rows('transfers')).firstWhere((x) => x['id'] == t['id'])['status'], 'Cancelled');
    await a.close();
  });

  testWidgets('a request is answered by sending it, once', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/transfers', size: _phone, change: (d) {
      _two(d);
      d.put('transfers', {'id': 'tr', 'number': 'TR-9', 'date': d.now, 'fromId': 'main', 'toId': 'b2', 'status': 'Requested', 'requestedBy': 'Ivan Pretend', 'note': '', 'items': [{'productId': 'z', 'name': 'Bestazol 20mg', 'qty': 70, 'alloc': <Object?>[]}]});
    });
    await _tap(a, find.text('Requests (1)'));
    await shot(tester, 'transfer-requests');
    await _tap(a, find.byKey(const Key('send-TR-9')));
    expect(find.textContaining('asked for 70'), findsOneWidget); // no more than there is
    await _type(a, 'transfer-qty-0', '60');
    await _tap(a, find.byKey(const Key('transfer-save')));
    expect(find.text('Only 50 Bestazol 20mg in stock'), findsOneWidget);
    await _type(a, 'transfer-qty-0', '20');
    await _tap(a, find.byKey(const Key('transfer-save')));
    final t = (await a.rows('transfers')).firstWhere((x) => x['id'] == 'tr');
    expect((t['status'], t['requestedBy'], recs(t['requestedItems']).single['qty']), ('In transit', 'Ivan Pretend', 70));
    expect(await _at(a, 'main', 'z'), 30);
    // a second device answering the same request changes nothing
    expect(await a.live(() => answerRequest(a.store, {'id': 'tr'}, status: 'Declined', why: 'none', by: 'Tia', branch: 'main')), isFalse);
    await a.close();
  });

  testWidgets('a transfer goes into stock once, short noted', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/transfers', size: _phone, change: (d) {
      _two(d);
      d.put('transfers', {'id': 'in', 'number': 'TR-5', 'date': d.now, 'fromId': 'b2', 'toId': 'main', 'status': 'In transit', 'sentBy': 'Ivan Pretend', 'items': [{'productId': 'q', 'name': 'Aaquil 500mg', 'qty': 10, 'alloc': [{'batchId': 'qb', 'qty': 10}]}]});
    });
    await _tap(a, find.byKey(const Key('receive-TR-5')));
    await _type(a, 'receive-qty-0', '12');
    await _tap(a, find.byKey(const Key('receive-save')));
    expect(find.text('Aaquil 500mg: enter 0 to 10'), findsOneWidget);
    await _type(a, 'receive-qty-0', '8');
    await _tap(a, find.byKey(const Key('receive-save')));
    final t = (await a.rows('transfers')).firstWhere((x) => x['id'] == 'in');
    expect('${t['status']} ${t['receivedQty']}', 'Received (short) {0: 8}');
    expect(await _at(a, 'main', 'q'), 12);
    expect(await a.live(() => receiveTransfer(a.store, t, received: {0: 8}, fromName: 'x', by: 'Ivan')), isFalse);
    expect(await _at(a, 'main', 'q'), 12);
    await a.close();
  });

  testWidgets('every branch on one screen, with its own prices, levels and hours', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/branches', size: _phone, change: _two);
    await a.until(find.byKey(const Key('branch-now-b2')));
    expect(find.text('Together'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('branch-now-b2')), matching: find.text('1 sale')), findsOneWidget);
    await shot(tester, 'branches');
    await _tap(a, find.byKey(const Key('own-prices')));
    await _tap(a, find.descendant(of: find.byKey(const Key('branch-b2')), matching: find.text('Pretend Road')));
    await _tap(a, find.byKey(const Key('rules-b2')));
    await _type(a, 'rules-search', 'aaquil');
    await _tap(a, find.byKey(const Key('rule-q')));
    await _type(a, 'price-q', '0');
    await _tap(a, find.byKey(const Key('rules-save')));
    expect(find.textContaining('a price is more than 0'), findsOneWidget);
    await _type(a, 'price-q', '250');
    await _type(a, 'level-q', '30');
    await shot(tester, 'branch-rules');
    await _tap(a, find.byKey(const Key('rules-save')));
    final q = (await a.rows('products')).firstWhere((p) => p['id'] == 'q');
    expect('${q['price']} ${q['branchPrice']} ${q['branchReorder']}', '200 {b2: 250} {b2: 30}');
    expect((await a.rows('audit')).any((x) => x['action'] == 'Branch prices and alert levels changed' && '${x['details']}'.contains('alert level usual → 30')), isTrue);
    await _tap(a, find.byKey(const Key('hours-b2')));
    await _tap(a, find.byKey(const Key('time-Opens')));
    await _tap(a, find.text('OK'));
    await _tap(a, find.byKey(const Key('hours-save')));
    expect(((await a.live(a.store.settingsRecord))['branchHours'] as Map)['b2'], {'open': '08:00', 'close': ''});
    await shot(tester, 'branch-card');
    await a.close();
  });
}
