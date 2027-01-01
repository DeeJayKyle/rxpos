// Add Stock on the whole app (src/pages/Purchases.tsx AddStock): a delivery typed on a phone and on a tablet, a scanned
// one checked line by line, an order checked by scan. Fictional pharmacy. RXPOS_SHOTS=<folder> saves its screens.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/features/stock/presentation/add_stock_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _can = {'dashboard', 'inventory.view', 'stock.receive', 'purchases.view', 'medicines.manage', 'costs.edit', 'prices.edit'};

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  void setUpStock(Edit d) {
    d.put('suppliers', {'id': 'sq', 'name': 'Quill Medical Supplies', 'phone': '0700 000001'});
    d.put('products', {'id': 'q', 'name': 'Quilomol 500mg', 'unit': 'Tablet', 'price': 100, 'cost': 40, 'barcode': '299111111111', 'packs': [{'name': 'Box', 'size': 100}]});
    d.put('products', {'id': 'q2', 'name': 'Quilozin Syrup', 'unit': 'Bottle', 'price': 6000, 'cost': 4000, 'barcode': '299111111112'});
    d.put('purchases', {'id': 'old', 'number': 'GRN-0', 'date': '2026-01-05', 'supplierId': 'sq', 'supplierName': 'Quill Medical Supplies', 'total': 8000, 'paid': 8000, 'markup': 45,
      'items': [{'productId': 'q', 'name': 'Quilomol 500mg', 'qty': 200, 'cost': 40, 'pack': {'name': 'Box', 'size': 100, 'count': 2, 'cost': 4000}}]});
  }

  Finder labelled(String t) => find.widgetWithText(TextFormField, t);
  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f.first);
    await app.settle(3);
    await app.tester.tap(f.first);
    await app.settle();
  }

  Future<void> type(AppOnScreen app, Finder f, String what) async {
    await app.tester.ensureVisible(f.first);
    await app.settle(2);
    await app.tester.enterText(f.first, what);
    await app.settle(3);
  }

  String shown(AppOnScreen app, String label) => app.tester.widget<TextField>(find.descendant(of: labelled(label).first, matching: find.byType(TextField))).controller!.text;

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('a delivery typed from the invoice: the supplier brings the last pack and markup; it goes in once ($name)', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/add-stock', size: size, can: _can, change: setUpStock);
      await app.until(find.byKey(const Key('scan-first')));
      await shot(tester, 'add-stock-start-$name');
      await tap(app, find.byWidgetPredicate((w) => w is DropdownButtonFormField<String> && w.key.toString().contains('supplier-')));
      await tester.tap(find.text('Quill Medical Supplies').last);
      await app.settle();
      expect(find.byKey(const Key('invoice-summary')), findsOneWidget, reason: 'the details fold to one line');
      expect(find.text('markup 45%'), findsOneWidget);
      // the arrow keys choose among the matches, Enter adds
      await type(app, find.byKey(const Key('stock-search')), 'quilo');
      await shot(tester, 'add-stock-search-$name');
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
      await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
      await app.settle(2);
      final first = tester.widgetList<ListTile>(find.descendant(of: find.byKey(const Key('stock-matches')), matching: find.byType(ListTile))).first;
      expect((first.selected, (first.title! as Text).data), (true, 'Quilomol 500mg'));
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await app.settle();
      expect(find.text('Boxes of 100'), findsOneWidget, reason: 'the pack it came in last time');
      expect(find.byKey(Key(size.width > 1000 ? 'stock-table' : 'stock-cards')), findsOneWidget);
      await type(app, labelled('Qty'), '3');
      await type(app, labelled('Line total'), '12960');
      expect(shown(app, 'Unit cost'), '4320');
      expect(find.text('↑ 8% since last time'), findsOneWidget);
      expect(find.textContaining('= 300 tablets'), findsOneWidget);
      await type(app, labelled('Batch'), 'QB7');
      await type(app, find.widgetWithText(TextField, 'Expiry'), '06/2020');
      expect(find.text('Already passed'), findsOneWidget, reason: 'said at once');
      await type(app, find.widgetWithText(TextField, 'Expiry'), '06/2030');
      await shot(tester, 'add-stock-line-$name');
      await tap(app, find.text('Receive stock'));
      expect(find.textContaining('the cost went up 8%'), findsOneWidget);
      expect(find.text('Go back and fix'), findsOneWidget);
      await shot(tester, 'add-stock-review-$name');
      await tester.tap(find.byKey(const Key('confirm-yes')));
      await app.settle();
      expect(find.textContaining('Received 1 item(s) worth'), findsOneWidget);
      final g = (await app.rows('purchases')).singleWhere((p) => '${p['supplierId']}' == 'sq' && p['id'] != 'old');
      expect((g['markup'], g['total']), (45, 12960));
      expect([for (final m in await app.rows('movements')) if (m['productId'] == 'q') m['qty']], [300]);
      expect(tester.takeException(), isNull);
      await app.close();
    });
  }

  testWidgets('received while the page is being left: the delivery never comes back as an unfinished one, to be received twice', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/add-stock', size: const Size(1280, 800), can: _can, change: setUpStock);
    Future<List<String>> kept() async => [for (final r in await app.db.customSelect("SELECT v FROM kv WHERE k LIKE 'device:addstock-draft-%'").get()) r.read<String>('v')];
    await type(app, find.byKey(const Key('stock-search')), 'quilozin');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    await type(app, labelled('Qty'), '3');
    await type(app, labelled('Unit cost'), '4000');
    await type(app, labelled('Batch'), 'QB7');
    await type(app, find.widgetWithText(TextField, 'Expiry'), '06/2030');
    await app.settle(6);
    expect((await app.live(kept)).single, contains('QB7'), reason: 'kept while it is typed');
    await app.goTo('/inventory');
    await app.goTo('/add-stock');
    expect(find.textContaining('Your unfinished delivery was kept'), findsOneWidget);
    await tap(app, find.text('Receive stock'));
    // what the phone holds the moment the delivery is saved, as after a power cut just then
    final cut = Completer<List<String>>();
    final sub = app.container.read(recordStoreProvider).saved.listen((_) => cut.isCompleted ? null : cut.complete(kept()));
    // a slow phone: something else is being saved, so the delivery waits its turn
    final busy = Completer<void>(), holds = Completer<void>();
    unawaited(app.db.transaction(() async {
      holds.complete();
      await busy.future;
    }));
    await app.live(() => holds.future);
    await tester.tap(find.byKey(const Key('confirm-yes')));
    await app.goTo('/inventory'); // left before it says so
    expect(find.byType(AddStockScreen, skipOffstage: false), findsNothing);
    expect(cut.isCompleted, isFalse);
    busy.complete();
    expect(await app.live(() => cut.future), isEmpty);
    unawaited(sub.cancel());
    expect([for (final m in await app.rows('movements')) if (m['productId'] == 'q2') m['qty']], [3]);
    await app.goTo('/add-stock');
    expect(find.textContaining('Your unfinished delivery was kept'), findsNothing);
    expect(find.text('Quilozin Syrup'), findsNothing);
    await app.close();
  });

  testWidgets('on a phone a line is a card: its batch, expiry and price fold away; a box asked for is opened again', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/add-stock', size: const Size(360, 740), can: _can, change: setUpStock);
    await type(app, find.byKey(const Key('stock-search')), 'Quilozin');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    expect(labelled('Batch'), findsOneWidget);
    await tap(app, find.text('Fewer details'));
    expect(labelled('Batch'), findsNothing);
    expect((labelled('Qty').evaluate().length, labelled('Line total').evaluate().length), (1, 1));
    await tap(app, find.text('Receive stock'));
    expect(find.textContaining('Enter the expiry date for Quilozin Syrup'), findsOneWidget);
    expect(labelled('Batch'), findsOneWidget);
    // Enter in a line's box starts the next line; it never receives the delivery
    await type(app, labelled('Qty'), '2');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    expect(find.text('Search medicine…'), findsOneWidget);
    expect((await app.rows('purchases')).where((p) => p['date'] == '2026-12-30' && p['supplierId'] == 'sq'), isEmpty);
    await app.close();
  });

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('a scanned draft carried on: what was read, what it could be, each line checked before it goes in ($name)', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/add-stock?draft=dr', size: size, can: _can, change: (d) {
        setUpStock(d);
        Map<String, Object?> line(String key, String id, Map<String, Object?> read, {String total = '8000', String qty = '2'}) => {
              'key': key, 'productId': id, 'name': '', 'form': 'Tablets', 'qty': qty, 'recvPack': '', 'recvSize': 1, 'cost': '4000', 'total': total, 'by': 'total', 'price': '', 'batch': 'A1', 'expiry': '2030-06-30', 'read': read};
        d.put('drafts', {'id': 'dr', 'kind': 'delivery', 'branchId': 'main', 'userId': 'other', 'startedAt': '2026-12-28T08:00:00.000Z', 'title': 'Scanned: Quill',
          'data': {'supplierId': 'sq', 'invoice': 'Q-77', 'date': '2026-12-30', 'invoiceTotal': '16000', 'paid': '', 'bankId': 'cash-drawer', 'markup': 45, 'notes': '', 'lines': [
            line('k1', '', {'name': 'Quilozen syr', 'unclear': true, 'check': ['name'], 'confidence': .55, 'suggest': [{'id': 'q2', 'why': 'name read alike'}]}),
            line('k2', 'q2', {'name': 'Quilozin syrup', 'check': ['qty'], 'alt': {'qty': 3}, 'page': 2, 'confidence': .92}),
          ]},
          'scan': {'supplier': 'Quill Medical', 'supplierMatched': true, 'invoiceNo': 'Q-77', 'total': 16000, 'linesTotal': 16000, 'totalMatches': true, 'readings': 2, 'lines': 2, 'unmatched': 1, 'pages': []}});
      });
      await app.until(find.textContaining('Continuing a saved draft'));
      expect(find.textContaining('Filled from a scanned invoice (no. Q-77)'), findsOneWidget);
      expect(find.textContaining('read twice and compared'), findsOneWidget);
      if (name == 'phone') {
        await tester.drag(find.textContaining('Continuing a saved draft'), const Offset(0, -120)); // the lines begin below the screen
        await app.settle();
      }
      expect(find.text('Hard to read 55%'), findsOneWidget);
      expect(find.textContaining('Invoice p.2: Quilozin syrup · check quantity (other reading: 3)'), findsOneWidget);
      await app.tester.ensureVisible(find.byKey(const Key('could-q2')));
      await app.settle(3);
      await shot(tester, 'add-stock-scanned-$name');
      expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, '2 of 2 to check')).onPressed, isNull);
      await tap(app, find.byKey(const Key('could-q2')));
      await tap(app, find.byKey(const ValueKey('checked-k1')));
      await tap(app, find.byKey(const ValueKey('checked-k2')));
      expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Receive stock')).onPressed, isNull, reason: 'the whole invoice is ticked too');
      await tap(app, find.byKey(const Key('scan-checked')));
      await tap(app, find.widgetWithText(FilledButton, 'Receive stock'));
      await tester.tap(find.byKey(const Key('confirm-yes')));
      await app.settle();
      final g = (await app.rows('purchases')).singleWhere((p) => p['invoice'] == 'Q-77');
      expect((g['scanned'], g['total']), (true, 16000));
      expect([for (final i in g['items']! as List) (i as Map)['invoiceName']], ['Quilozen syr', 'Quilozin syrup'], reason: 'learned for the next invoice');
      expect(await app.rows('drafts').then((l) => l.where((x) => x['id'] == 'dr')), isEmpty);
      expect(tester.takeException(), isNull);
      await app.close();
    });
  }

  testWidgets('a phone with large text: nothing is cut off or runs out of its box', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    final app = AppOnScreen(tester);
    await app.open('/add-stock', size: const Size(360, 640), can: _can, change: setUpStock);
    await tester.scrollUntilVisible(find.byKey(const Key('stock-search')), 200, scrollable: find.byType(Scrollable).last);
    await app.settle(3);
    await type(app, find.byKey(const Key('stock-search')), 'Quilomol');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    expect(tester.takeException(), isNull);
    await shot(tester, 'add-stock-large-text');
    await app.close();
  });
}
