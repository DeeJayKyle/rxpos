// How a sale is paid, as today's till: split over several methods, points and vouchers, the offer on stock that expires
// soon. Fictional pharmacy and people. With RXPOS_SHOTS=<folder> the till is saved as pictures.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';
import 'package:rxpos/features/sales_pos/domain/cart.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  /// Fictional Quilmax (1,000 each) and a client, Pat Example
  void basics(Edit d, {double qty = 50, String expiry = '2031-06-30'}) {
    d.put('products', {'id': 'q', 'name': 'Quilmax 5mg', 'unit': 'Tablet', 'price': 1000, 'cost': 400});
    d.put('batches', {'id': 'qa', 'productId': 'q', 'batch': 'QA1', 'expiry': expiry, 'cost': 400});
    d.move(productId: 'q', qty: qty, type: 'Purchase', branchId: 'main', batchId: 'qa');
    d.put('customers', {'id': 'pat', 'name': 'Pat Example', 'phone': ''});
  }

  ProviderContainer box(WidgetTester tester) => ProviderScope.containerOf(tester.element(find.byKey(const Key('till-more'))));
  SaleController sale(WidgetTester tester) => box(tester).read(saleControllerProvider(false).notifier);
  SaleState now(WidgetTester tester) => box(tester).read(saleControllerProvider(false));

  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f);
    await app.tester.pump(const Duration(milliseconds: 400));
    await app.tester.tap(f);
    await app.settle();
  }

  Future<void> ring(AppOnScreen app, double qty) async {
    final d = await app.live(() => box(app.tester).read(pharmacyProvider.future));
    await app.live(() => sale(app.tester).add(d.byId['q']!));
    if (qty > 1) sale(app.tester).count('q', qty);
    await app.settle();
  }

  Finder charge() => find.textContaining('Charge UGX');
  Future<Map<String, Object?>> last(AppOnScreen app) async => (await app.rows('sales')).reduce((a, b) => '${a['date']}'.compareTo('${b['date']}') > 0 ? a : b);

  testWidgets('split pay: cash and card, the change comes off the cash, each part in its own account', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics);
    await ring(app, 12);
    await tap(app, find.byKey(const Key('till-more')));
    await tap(app, find.byKey(const Key('split-pay')));
    expect(find.text('Still due UGX 12,000'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Amount').first, '5000');
    await app.settle();
    expect(find.text('Still due UGX 7,000'), findsOneWidget);
    final had = (await app.rows('sales')).length;
    await tap(app, charge());
    expect((await app.rows('sales')).length, had, reason: 'not all of it is paid');
    await tap(app, find.byKey(const Key('part-rest-1')));
    expect(find.text('Paid in full'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Amount').first, '6000');
    await app.settle();
    expect(find.text('Change UGX 1,000'), findsOneWidget);
    await shot(tester, 'till-split-pay');
    await tap(app, charge());
    final s = await last(app);
    expect((s['payment'], s['total'], s['paid'], s['tendered'], s['bankId']), ('Split', 12000, 12000, 13000, 'cash-drawer'));
    expect([for (final p in (s['payments']! as List).cast<Map>()) (p['method'], p['type'], p['amount'])], <Object>[('Cash', 'cash', 5000), ('Card', 'other', 7000)]);
    expect((now(tester).method, now(tester).parts.length), (null, 0), reason: 'the next sale starts on the first method again');
    await app.close();
  });

  testWidgets('a part on credit needs a client; a held split sale comes back as it was', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: basics);
    await ring(app, 10);
    final d = await app.live(() => box(tester).read(pharmacyProvider.future)), c = sale(tester);
    c.startSplit(d);
    c.setPart(now(tester).parts[0].key, amount: 4000);
    c.setPart(now(tester).parts[1].key, method: 'Credit');
    c.restPart(now(tester).parts[1].key, 10000);
    await app.settle();
    expect(find.text('Paid in full · on credit UGX 6,000'), findsOneWidget);
    await tap(app, charge());
    expect(find.text('Select a registered customer for a credit sale'), findsOneWidget);
    c.customer('pat', 'Pat Example');
    final held = (await app.live(c.hold))!;
    expect(now(tester).lines, isEmpty);
    await app.live(() => c.resume(held));
    await app.settle();
    expect((now(tester).method, now(tester).customerId), (splitMethod, 'pat'));
    expect([for (final p in now(tester).parts) '${p.method} ${p.amount}'], ['Cash 4000.0', 'Credit 6000.0']);
    await tap(app, charge());
    final s = await last(app);
    expect((s['paid'], s['customerId'], (s['payments']! as List).length), (4000, 'pat', 2));
    await app.close();
  });

  testWidgets('points and a voucher come off the sale, are used once, and are never on a quotation', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: (d) {
      basics(d);
      d.put('sales', {'id': 'old', 'number': 'R-OLD', 'date': DateTime.now().toUtc().subtract(const Duration(days: 1)).toIso8601String(), 'customerId': 'pat', 'customerName': 'Pat Example', 'items': const <Object?>[], 'total': 0, 'paid': 0, 'pointsEarned': 340, 'status': 'completed', 'branchId': 'main'});
      d.put('vouchers', {'id': 'v1', 'code': 'V-7KQ2MX', 'value': 3000, 'expiry': '2031-01-01'});
      d.put('vouchers', {'id': 'v2', 'code': 'V-ONLYPT', 'value': 500, 'customerId': 'pat'});
    });
    await ring(app, 10);
    Future<void> enter(String code) async {
      await tap(app, find.byKey(const Key('use-voucher')));
      await tester.enterText(find.byKey(const Key('voucher-code')), code);
      await app.settle(3);
      await tap(app, find.text('Use voucher'));
    }

    await enter('only pt');
    expect(find.text('Voucher V-ONLYPT is for Pat Example: choose that client first'), findsOneWidget);
    await enter('nothere');
    expect(find.text('No voucher V-NOTHERE'), findsOneWidget);
    sale(tester).customer('pat', 'Pat Example');
    await app.settle();
    expect(find.text('340 points · earns 10'), findsOneWidget);
    await enter('7kq2mx');
    await tap(app, find.byKey(const Key('use-points')));
    expect(find.text('Loyalty points (340)'), findsOneWidget);
    expect(tester.widget<Text>(find.byKey(const Key('till-total'))).data, 'UGX 3,600');
    await shot(tester, 'till-points-voucher');
    await expectLater(app.live(() => sale(tester).proformaNow().then((_) => '').catchError((Object e) => '$e')), completion(contains('Take the loyalty points or voucher off first')));
    await tap(app, charge());
    final s = await last(app);
    expect(s['rewards'], {'points': 340, 'pointsValue': 3400, 'voucherId': 'v1', 'voucherCode': 'V-7KQ2MX', 'voucherValue': 3000});
    expect((s['total'], s['paid'], s['discount'], s['pointsEarned'], s['pointsBalance']), (3600, 3600, 0, 3, 3));
    final v = (await app.rows('vouchers')).firstWhere((x) => x['id'] == 'v1');
    expect((v['usedSaleId'], v['usedNumber']), (s['id'], s['number']));
    final log = [for (final a in await app.rows('audit')) a['action']];
    expect(log, containsAll(['Loyalty points spent', 'Voucher used']));
    await app.close();
  });

  testWidgets('a voucher used at another till meanwhile: nothing is sold and the sale stays', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: (d) {
      basics(d);
      d.put('vouchers', {'id': 'v1', 'code': 'V-7KQ2MX', 'value': 3000});
    });
    await ring(app, 5);
    sale(tester).voucher((await app.rows('vouchers')).single);
    await app.live(() => app.store.update((d) => d.put('vouchers', {'id': 'v1', 'code': 'V-7KQ2MX', 'value': 3000, 'usedAt': '${today()}T08:00:00Z', 'usedSaleId': 'x', 'usedNumber': 'R-X'})));
    final had = (await app.rows('sales')).length;
    await tap(app, charge());
    expect(find.text('Voucher V-7KQ2MX was already used (R-X). Remove it from the sale and charge again.'), findsOneWidget);
    expect(((await app.rows('sales')).length, now(tester).lines.single.qty), (had, 5));
    await app.close();
  });

  testWidgets('stock that expires soon: a cashier needs a manager for the offer, and it ends when other stock is taken', (tester) async {
    final app = AppOnScreen(tester);
    final soon = localDate(DateTime.now().add(const Duration(days: 20)));
    await app.open('/pos', can: {'pos.sell', 'shifts'}, change: (d) async {
      basics(d, qty: 6, expiry: soon);
      d.put('batches', {'id': 'qb', 'productId': 'q', 'batch': 'QB2', 'expiry': '2031-06-30', 'cost': 400});
      d.move(productId: 'q', qty: 20, type: 'Purchase', branchId: 'main', batchId: 'qb');
      d.saveSettings({...await app.store.settingsRecord(), 'clearance': {'on': true, 'days': 30, 'pct': 25}});
    });
    await ring(app, 4);
    await tap(app, find.byKey(const Key('offer')));
    expect(find.text('25% off Quilmax 5mg'), findsOneWidget);
    await tap(app, find.text('Cancel'));
    expect(now(tester).lines.single.price, 1000);
    expect(await app.live(() => sale(tester).giveOffer('q', 25, 'Ada Manager')), isNull);
    await app.settle();
    expect((now(tester).lines.single.price, find.text('Short-expiry offer −25%').evaluate().length), (750, 1));
    await shot(tester, 'till-offer');
    sale(tester).count('q', 9);
    await app.settle();
    expect(find.text('Quilmax 5mg: not all of it expires soon any more, so the full price is back'), findsOneWidget);
    expect((now(tester).lines.single.price, now(tester).lines.single.clearance), (1000, null));
    expect(find.textContaining('6 from QA1'), findsOneWidget);
    expect(find.textContaining('6 expire in 20 days'), findsOneWidget);
    sale(tester).count('q', 4);
    await app.live(() => sale(tester).giveOffer('q', 25, 'Ada Manager'));
    await app.settle();
    await tap(app, charge());
    final s = await last(app), line = (s['items']! as List).single as Map;
    expect((line['price'], s['total']), (750, 3000));
    expect(line['clearance'], {'pct': 25, 'by': 'Ada Manager'});
    expect((await app.rows('audit')).any((a) => a['action'] == 'Short-expiry offer given' && '${a['details']}'.contains('25% off (UGX 1,000 → UGX 750 each, by Ada Manager)')), isTrue);
    await app.close();
  });
}
