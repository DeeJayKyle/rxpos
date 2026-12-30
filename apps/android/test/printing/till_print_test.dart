// A cash sale at the till with a direct printer: the receipt prints by itself with the TEST line and opens the drawer;
// when the printer fails the sale is there all the same, once. Fictional names.
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/printing/escpos.dart';
import 'package:rxpos/core/printing/receipt_printer.dart';
import 'package:rxpos/core/presentation/test_mark.dart';

import '../app_on_screen.dart';
import '../shots.dart';

class PretendPrinter extends ReceiptPrinter {
  PretendPrinter(super.ref, this.jobs, this.problem);
  final List<Uint8List> jobs;
  final PrintProblem? Function() problem;
  @override
  Future<void> send(Uint8List bytes, {PrinterSettings? to}) async {
    jobs.add(bytes);
    if (problem() case final p?) throw p;
  }
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  bool has(List<int> job, List<int> part) => [for (var i = 0; i + part.length <= job.length; i++) i].any((i) => [for (var k = 0; k < part.length; k++) k].every((k) => job[i + k] == part[k]));

  Future<List<Uint8List>> sell(WidgetTester tester, AppOnScreen app, {required bool auto, PrintProblem? problem}) async {
    final jobs = <Uint8List>[];
    await app.open('/pos', overrides: [receiptPrinterProvider.overrideWith((ref) => PretendPrinter(ref, jobs, () => problem))], change: (d) async {
      d.saveSettings({...await app.store.settingsRecord(), 'autoPrint': auto});
      d.put('products', {'id': 'q1', 'name': 'Quilmax 5mg', 'price': 1000, 'cost': 500});
      d.put('batches', {'id': 'q1b', 'productId': 'q1', 'batch': 'QB1', 'expiry': '2031-01-01', 'cost': 500});
      d.put('movements', {'id': 'q1m', 'date': d.now, 'productId': 'q1', 'batchId': 'q1b', 'branchId': 'main', 'qty': 20, 'type': 'Purchase'});
    });
    await app.live(() => app.container.read(deviceValueProvider(printerKey).notifier).set(jsonEncode({'mode': 'bluetooth', 'address': 'BB'})));
    await tester.enterText(find.byWidgetPredicate((w) => w is TextField && '${w.decoration?.hintText}'.startsWith('Search medicine or scan')), 'Quilmax');
    await app.settle();
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    await tester.tap(find.textContaining('Charge UGX').last);
    await app.until(find.text('Sale complete'));
    await app.settle();
    return jobs;
  }

  testWidgets('prints by itself with the drawer; Print again leaves the drawer shut', (tester) async {
    final app = AppOnScreen(tester), jobs = await sell(tester, app, auto: true);
    expect(jobs, hasLength(1));
    expect(has(jobs.single, drawerKick(2)), isTrue);
    expect(has(jobs.single, ascii('Quilmax 5mg').codeUnits), isTrue);
    expect(has(jobs.single, testMark.codeUnits), isTrue, reason: 'a test build marks every receipt');
    expect(find.text('Receipt sent to the printer'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Print').first);
    await app.settle();
    expect(jobs, hasLength(2));
    expect(has(jobs.last, drawerKick(2)), isFalse);
    await app.close();
  });

  testWidgets('without automatic printing a cash sale only opens the drawer', (tester) async {
    final app = AppOnScreen(tester), jobs = await sell(tester, app, auto: false);
    expect(jobs, [drawerKick(2)]);
    await app.close();
  });

  testWidgets('out of paper half-way: the sale is saved once and nothing prints again unasked', (tester) async {
    final app = AppOnScreen(tester);
    final jobs = await sell(tester, app, auto: true, problem: const PrintProblem('The printer stopped before the end: check its paper', started: true));
    expect(jobs, hasLength(1));
    expect(find.textContaining('The printer stopped before the end'), findsOneWidget);
    expect((await app.rows('sales')).where((s) => '${s['items']}'.contains('Quilmax')), hasLength(1));
    await shot(tester, 'print-stopped');
    await app.close();
  });

  testWidgets('This device: choosing a network printer and its test page', (tester) async {
    final app = AppOnScreen(tester), jobs = <Uint8List>[];
    await app.open('/device', size: const Size(360, 740), overrides: [receiptPrinterProvider.overrideWith((ref) => PretendPrinter(ref, jobs, () => null))]);
    final card = find.byKey(const Key('printer-card'));
    await tester.scrollUntilVisible(card, 300, scrollable: find.byType(Scrollable).last);
    Future<void> tap(Finder f) async {
      await tester.ensureVisible(f);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(f);
      await app.settle();
    }

    await tap(find.descendant(of: card, matching: find.text('Print dialog')));
    await tap(find.text('Network printer (IP address)').last);
    await tester.enterText(find.byKey(const Key('printer-host')), '192.168.1.50');
    await app.settle();
    await tap(find.byKey(const Key('printer-test')));
    expect(jobs.single.length, greaterThan(100));
    await tap(find.byKey(const Key('printer-drawer')));
    expect(jobs.last, drawerKick(2));
    expect([for (final a in await app.rows('audit')) a['action']], contains('Cash drawer opened'));
    await shot(tester, 'printer-card-phone');
    await app.close();
  });
}
