// Mobile Money: paid on the phone, checked again, received with no sale, and the printed slip of a held sale. The
// cloud here is a pretend one inside the test; fictional numbers.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/rules/slip_code.dart';
import 'package:rxpos/features/sales_pos/application/momo_recovery.dart';

import '../app_on_screen.dart';
import '../shots.dart';
import '../sync/fake_cloud.dart';

typedef Rec = Map<String, Object?>;

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  late FakeCloud cloud;
  late List<Rec> open;
  late List<Rec> links;
  setUp(() {
    cloud = FakeCloud();
    open = [];
    links = [];
    cloud.api['config'] = (_) => (200, {'mtn': true, 'airtel': false});
    cloud.api['pay/open'] = (_) => (200, {'payments': open, 'pending': 0});
    cloud.api['pay/link'] = (b) {
      links.add(b);
      return (200, {'ok': true});
    };
  });

  Future<AppOnScreen> till(WidgetTester tester, {String page = '/pos', Set<String>? can, void Function(Rec settings)? st}) async {
    final app = AppOnScreen(tester);
    await app.open(page, can: can, overrides: [
      momoCloudProvider.overrideWithValue(true),
      cloudApiProvider.overrideWithValue(CloudApi(cloud.dio(), 'https://cloud.test')),
    ], change: (d) async {
      d.put('products', {'id': 'mm-p', 'name': 'Momo Sample 5mg', 'form': 'Tablets', 'price': 1000, 'wholesale': 900, 'cost': 500, 'reorder': 0, 'barcode': '777000111222'});
      d.put('batches', {'id': 'mm-b', 'productId': 'mm-p', 'batch': 'B1', 'expiry': '2029-01-31', 'cost': 500});
      d.put('movements', {'id': 'mm-m', 'productId': 'mm-p', 'batchId': 'mm-b', 'branchId': 'main', 'qty': 50, 'type': 'Opening', 'date': d.now, 'ref': 'open', 'user': 'Test'});
    });
    return app;
  }

  Rec payment({num amount = 3000, int qty = 3}) => {
        'provider': 'mtn', 'ref': 'REF-1', 'phone': '256770000001', 'amount': amount, 'status': 'SUCCESSFUL', 'txid': 'TX-1', 'cashier': 'Amina Example', 'createdAt': '2026-12-30T08:00:00.000Z',
        'basket': {
          'mode': 'retail', 'branchId': 'main', 'customerId': 'walk-in', 'discount': 0, 'payment': 'Mobile Money', 'tendered': '',
          'cart': [{'id': 'mm-p', 'name': 'Momo Sample 5mg', 'price': 1000, 'cost': 500, 'qty': qty, 'max': 50}],
        },
      };

  Future<void> tap(WidgetTester tester, AppOnScreen app, Finder f) async {
    await app.until(f);
    await tester.ensureVisible(f.last);
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(f.last);
    await app.settle();
  }

  Finder charge() => find.textContaining('[F9]');

  testWidgets('a payment received with no sale is recorded from its basket, once, without asking the phone', (tester) async {
    open = [payment()];
    final app = await till(tester);
    await app.until(find.byKey(const Key('momo-unrecorded')));
    await shot(tester, 'momo-banner');
    await tap(tester, app, find.text('Review'));
    expect(find.text('3 × Momo Sample 5mg'), findsOneWidget);
    await shot(tester, 'momo-received');
    await tap(tester, app, find.text('Load the basket to record the sale'));
    final before = (await app.rows('sales')).length;
    await tap(tester, app, charge());
    await app.until(find.text('Sale complete'));
    final sales = await app.rows('sales');
    expect(sales.length, before + 1);
    final sale = sales.singleWhere((s) => (s['momo'] as Map?)?['ref'] == 'REF-1');
    expect((sale['total'], (sale['momo'] as Map)['confirmed'], (sale['momo'] as Map)['recovered']), (3000, true, true));
    expect(links.map((l) => (l['saleId'], l['saleNumber'])), [(sale['id'], null), (sale['id'], sale['number'])], reason: 'claimed before it was saved, then named');
    expect(cloud.calls.map((c) => c.$1), isNot(contains('pay/request')));
    expect([for (final a in await app.rows('audit')) a['action']], contains('Mobile Money payment recorded later'));
    expect(find.byKey(const Key('momo-unrecorded')), findsNothing);
    await app.close();
  });

  testWidgets('another till recorded it first, or the amount differs: nothing is saved', (tester) async {
    open = [payment(amount: 2500)];
    final app = await till(tester);
    final before = (await app.rows('sales')).length;
    await tap(tester, app, find.text('Review'));
    await tap(tester, app, find.text('Load the basket to record the sale'));
    await tap(tester, app, charge());
    expect(find.textContaining('but the payment received was'), findsOneWidget);
    expect(links, isEmpty);
    await tap(tester, app, find.byTooltip('Remove').evaluate().isNotEmpty ? find.byTooltip('Remove') : find.text('Clear all'));
    if (find.byType(AlertDialog).evaluate().isNotEmpty) await tap(tester, app, find.descendant(of: find.byType(AlertDialog), matching: find.byType(FilledButton)));
    open = [payment()];
    cloud.api['pay/link'] = (b) => (409, {'error': 'This payment is already recorded (sale R-9).'});
    await app.live(() => ProviderScope.containerOf(tester.element(find.byType(Scaffold).first)).read(momoOpenProvider.notifier).look());
    await app.settle();
    await tap(tester, app, find.text('Review'));
    await tap(tester, app, find.text('Load the basket to record the sale'));
    await tap(tester, app, charge());
    expect(find.textContaining('already recorded (sale R-9)'), findsOneWidget);
    expect((await app.rows('sales')).length, before);
    expect(find.byKey(const Key('momo-unrecorded')), findsNothing, reason: 'it is another sale’s');
    await app.close();
  });

  testWidgets('handled another way: the note goes with the payment and in the audit log', (tester) async {
    open = [payment()];
    final app = await till(tester);
    await tap(tester, app, find.text('Review'));
    await tap(tester, app, find.text('Handled another way'));
    await tester.enterText(find.byKey(const Key('reason')), 'Refunded to the customer');
    await app.settle();
    await tap(tester, app, find.text('Mark handled'));
    expect(links.single, {'provider': 'mtn', 'ref': 'REF-1', 'note': 'Refunded to the customer'});
    expect(find.text('Nothing waiting.'), findsOneWidget);
    expect([for (final a in await app.rows('audit')) if (a['action'] == 'Mobile Money payment marked handled') '${a['details']}'].single, contains('Refunded to the customer'));
    await app.close();
  });

  testWidgets('a request approved late is found with Verify; its basket went with it; a lost link is sent later', (tester) async {
    cloud.api['pay/request'] = (_) => (200, {'ref': 'REF-2'});
    cloud.api['pay/status'] = (_) => (200, {'status': 'PENDING'});
    var answer = 'PENDING';
    cloud.api['payments/verify-status'] = (_) => (200, {'payment': {'status': answer, 'txid': 'TX-2'}});
    final app = await till(tester);
    await tester.enterText(find.byType(TextField).at(1), '777000111222');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    await tap(tester, app, find.text('Mobile Money'));
    await tap(tester, app, charge());
    await app.until(find.text('Send payment request to the phone'));
    await tester.enterText(find.widgetWithText(TextField, 'Customer’s mobile money number'), '0770000002');
    await app.settle(3);
    await tap(tester, app, find.text('Send payment request to the phone'));
    await shot(tester, 'momo-waiting');
    final asked = cloud.calls.singleWhere((c) => c.$1 == 'pay/request').$2;
    expect(((asked['basket'] as Map)['mode'], ((asked['basket'] as Map)['cart'] as List).length, '${asked['deviceId']}'.isNotEmpty), ('retail', 1, true));
    await tap(tester, app, find.text('Verify payment now'));
    expect(find.textContaining('Not approved yet'), findsOneWidget);
    answer = 'SUCCESSFUL';
    cloud.api['pay/link'] = (_) => (503, {'error': 'busy'});
    await tap(tester, app, find.text('Verify payment now'));
    await app.until(find.text('Sale complete'));
    final sale = (await app.rows('sales')).singleWhere((s) => (s['momo'] as Map?)?['ref'] == 'REF-2');
    expect((sale['momo'] as Map)['confirmed'], true);
    // the cloud is back: the kept link goes, and is then forgotten
    cloud.api['pay/link'] = (b) {
      links.add(b);
      return (200, {'ok': true});
    };
    final box = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    await app.live(() => box.read(momoOpenProvider.notifier).look());
    expect(links.single['saleId'], sale['id']);
    expect(box.read(deviceValueProvider('pay-links')).value, isNull);
    // let the wait's last 4 s run out
    await tester.pump(const Duration(seconds: 5));
    await app.close();
  });

  testWidgets('Sales History: a request waiting for an answer is checked again', (tester) async {
    cloud.api['payments/pending'] = (_) => (200, {'payments': [{...payment(), 'status': 'PENDING', 'basket': null}]});
    cloud.api['payments/verify-status'] = (_) => (200, {'payment': {'status': 'FAILED', 'reason': 'Not enough balance'}});
    final app = await till(tester, page: '/sales');
    await app.until(find.byKey(const Key('pending-payments')));
    await shot(tester, 'momo-pending');
    await tap(tester, app, find.text('Verify payment now'));
    expect(find.text('Not paid: Not enough balance'), findsOneWidget);
    await app.close();
  });

  testWidgets('a held sale has a slip; its code typed at the till opens it', (tester) async {
    final app = await till(tester);
    Future<void> type(String s) async {
      await tester.enterText(find.byType(TextField).at(1), s);
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await app.settle();
    }

    await type('777000111222');
    await tap(tester, app, find.text('Hold'));
    await tap(tester, app, find.text('Print a slip'));
    final code = slipCode((await app.rows('drafts')).single['id']);
    expect(find.text(code), findsOneWidget);
    await shot(tester, 'held-slip');
    await tap(tester, app, find.text('Close'));
    await type(code.toLowerCase());
    expect(find.textContaining('Slip $code opened'), findsOneWidget);
    expect(await app.rows('drafts'), isEmpty);
    expect(find.textContaining('Charge UGX 1,000'), findsWidgets);
    await app.close();
  });
}
