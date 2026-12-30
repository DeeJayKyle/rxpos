// URA EFRIS from the app: a sale asks the cloud for its fiscal receipt, the automatic receipt waits for it, a refund asks
// for its credit note, and nothing is asked when nothing waits. A pretend cloud; fictional names and numbers.
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/printing/receipt_printer.dart';
import 'package:rxpos/features/sales_pos/application/efris_queue.dart';
import 'package:rxpos/features/sales_pos/application/momo_recovery.dart' show momoCloudProvider;

import '../app_on_screen.dart';
import '../shots.dart';
import '../sync/fake_cloud.dart';

typedef Rec = Map<String, Object?>;

class PaperPrinter extends ReceiptPrinter {
  PaperPrinter(super.ref, this.jobs);
  final List<String> jobs;
  @override
  Future<void> send(Uint8List bytes, {PrinterSettings? to}) async => jobs.add(latin1.decode(bytes));
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  late FakeCloud cloud;
  late List<(String, Object?)> asked;
  late List<String> jobs;
  RecordStore? store;
  setUp(() {
    cloud = FakeCloud();
    asked = [];
    jobs = [];
    cloud.api['config'] = (_) => (200, <String, Object?>{});
    cloud.api['pay/open'] = (_) => (200, {'payments': const [], 'pending': 0});
    cloud.api['efris/status'] = (_) => (200, {'ready': true, 'env': 'test'});
    (int, Map<String, Object?>) take(String what, Rec b) {
      asked.add((what, b['id']));
      final f = {'id': b['id'], 'status': 'issued', 'fdn': '32400129', 'code': 'ABC123', 'env': 'test', if (what == 'refund') 'creditNote': {'status': 'pending', 'at': '2099-01-01'}};
      store!.update((d) async => d.put('fiscal', f)); // as the next sync would bring it
      return (200, {'fiscal': f});
    }

    cloud.api['efris/sale'] = (b) => take('sale', b);
    cloud.api['efris/refund'] = (b) => take('refund', b);
  });

  Future<AppOnScreen> open(WidgetTester tester, String page, {bool on = true, void Function(Edit d)? more}) async {
    final app = AppOnScreen(tester);
    store = app.store;
    await app.open(page, overrides: [
      momoCloudProvider.overrideWithValue(true),
      cloudApiProvider.overrideWithValue(CloudApi(cloud.dio(), 'https://cloud.test')),
      receiptPrinterProvider.overrideWith((ref) => PaperPrinter(ref, jobs)),
    ], change: (d) async {
      d.saveSettings({...await app.store.settingsRecord(), 'autoPrint': true, if (on) ...{'efrisOn': true, 'efrisFrom': d.now}});
      d.put('products', {'id': 'q1', 'name': 'Quilmax 5mg', 'price': 1000, 'cost': 500});
      d.put('batches', {'id': 'q1b', 'productId': 'q1', 'batch': 'QB1', 'expiry': '2031-01-01', 'cost': 500});
      d.put('movements', {'id': 'q1m', 'date': d.now, 'productId': 'q1', 'batchId': 'q1b', 'branchId': 'main', 'qty': 20, 'type': 'Purchase'});
      more?.call(d);
    });
    await app.live(() => app.container.read(deviceValueProvider(printerKey).notifier).set(jsonEncode({'mode': 'bluetooth', 'address': 'BB'})));
    return app;
  }

  testWidgets('the sale gets its fiscal number and the printed slip carries it', (tester) async {
    final app = await open(tester, '/pos');
    await app.settle(60);
    expect(asked, isEmpty, reason: 'no sale waits, so nothing is asked');
    await tester.enterText(find.byWidgetPredicate((w) => w is TextField && '${w.decoration?.hintText}'.startsWith('Search medicine or scan')), 'Quilmax');
    await app.settle();
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    await tester.tap(find.textContaining('Charge UGX').last);
    await app.until(find.text('Receipt sent to the printer'));
    final sale = (await app.rows('sales')).firstWhere((s) => '${s['items']}'.contains('Quilmax'));
    expect(asked, [('sale', sale['id'])]);
    expect(jobs.single, allOf(contains('32400129'), contains('URA EFRIS e-receipt (TEST)')));
    await app.close();
  });

  testWidgets('a refunded, fiscalised sale asks for its credit note once', (tester) async {
    final app = await open(tester, '/sales', more: (d) {
      d.put('sales', {'id': 'sx', 'number': 'R-900', 'date': d.now, 'branchId': 'main', 'status': 'refunded', 'total': 1000, 'paid': 1000, 'payment': 'Cash', 'items': const []});
      d.put('fiscal', {'id': 'sx', 'status': 'issued', 'fdn': '1'});
    });
    await app.live(() => app.container.read(efrisQueueProvider.notifier).pass());
    await app.live(() => app.container.read(efrisQueueProvider.notifier).pass());
    expect(asked, [('refund', 'sx')]);
    await app.close();
  });

  testWidgets('switched off, nothing is ever asked; Settings switches it on after a question', (tester) async {
    final app = await open(tester, '/settings', on: false, more: (d) => d.put('sales', {'id': 'sx', 'number': 'R-900', 'date': d.now, 'branchId': 'main', 'status': 'completed', 'total': 1000, 'items': const []}));
    await app.live(() => app.container.read(efrisQueueProvider.notifier).pass());
    expect(asked, isEmpty);
    final card = find.byKey(const Key('efris-card'));
    Future<void> tap(Finder f) async {
      await tester.ensureVisible(f);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(f);
      await app.settle();
    }

    await tap(find.text('Receipts & stock').first);
    await app.until(find.textContaining('URA TEST environment'));
    await tap(find.descendant(of: card, matching: find.text('Switch on')));
    expect(find.text('Issue URA EFRIS fiscal receipts?'), findsOneWidget);
    await tap(find.text('Switch on').last);
    expect((await app.live(app.store.settingsRecord))['efrisOn'], isTrue);
    await shot(tester, 'efris-settings');
    await app.close();
  });
}
