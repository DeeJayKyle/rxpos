// The Medicines page as today's (src/pages/Inventory.tsx, StockCard.tsx, components/StockEditors.tsx) on the whole app:
// its three views, who may see and change what, and stock changed by hand. Fictional pharmacy and people.
// With RXPOS_SHOTS=<folder> its screens are saved as pictures.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/presentation/table_kit.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _all = {'dashboard', 'inventory.view', 'inventory.edit', 'medicines.manage', 'prices.edit', 'costs.edit', 'stock.adjust', 'stock.receive'};

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  /// one medicine of our own, 100 tablets in stock in one batch
  void quilo(Edit d) {
    d.put('products', {
      'id': 'q', 'name': 'Quilomol 500mg', 'generic': 'paracetamol', 'form': 'Tablets', 'strength': '500mg', 'unit': 'Tablet', 'barcode': '299111111111', 'price': 100, 'wholesale': 90, 'cost': 40,
      'reorder': 20, 'packs': [{'name': 'Strip', 'size': 10}, {'name': 'Box', 'size': 100}],
    });
    d.put('batches', {'id': 'qb', 'productId': 'q', 'batch': 'Q-1', 'expiry': '2029-06-30', 'received': '2026-12-01', 'cost': 40});
    d.move(productId: 'q', qty: 100, type: 'Opening stock', batchId: 'qb');
  }

  Finder inViews(String t) => find.descendant(of: find.byKey(const Key('medicine-views')), matching: find.text(t));

  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f.first);
    await app.settle(3);
    await app.tester.tap(f.first);
    await app.settle();
  }

  Future<void> type(AppOnScreen app, String key, String what) async {
    await app.tester.ensureVisible(find.byKey(Key(key)));
    await app.settle(2);
    await app.tester.enterText(find.byKey(Key(key)), what);
    await app.settle(4);
  }

  Future<void> choose(AppOnScreen app, String key, String what) async {
    await tap(app, find.byKey(Key(key)));
    await app.tester.tap(find.text(what).last);
    await app.settle();
  }

  Future<Map<String, Object?>> med(AppOnScreen app) async => (await app.rows('products')).singleWhere((p) => p['id'] == 'q');

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('three views of one page; the search goes along; stock corrected with a reason ($name)', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/inventory', size: size, can: _all, change: quilo);
      expect(find.byKey(const Key('medicine-views')), findsOneWidget);
      expect(find.textContaining('at cost'), findsWidgets);
      await shot(tester, 'medicines-stock-$name');
      await tester.enterText(find.byType(TextField).first, 'quilo');
      await app.settle();
      await tap(app, inViews('Details'));
      expect(find.text('Quilomol 500mg'), findsOneWidget, reason: 'still searched for');
      await tester.enterText(find.byType(TextField).first, '');
      await app.settle();
      await shot(tester, 'medicines-details-$name');
      await tester.enterText(find.byType(TextField).first, 'quilo');
      await app.settle();
      await tap(app, inViews('Edit prices'));
      await type(app, 'qe-price-q-0', '150');
      expect(find.text('Save 1 change'), findsOneWidget);
      await shot(tester, 'medicines-prices-$name');
      // leaving would lose it: asked first
      await tap(app, inViews('Stock'));
      expect(find.text('Leave 1 unsaved change?'), findsOneWidget);
      await tester.tap(find.text('Stay'));
      await app.settle();
      await tap(app, find.byKey(const Key('qe-save')));
      expect((await med(app))['price'], 150);
      final log = (await app.rows('priceChanges')).single;
      expect((log['k'], log['from'], log['to'], log['how']), ('price', 100, 150, 'Edit prices'));

      // the batches, and a quantity counted in boxes by mistake
      await tap(app, inViews('Stock'));
      await tap(app, find.text('Quilomol 500mg'));
      expect(find.text('Sells next'), findsOneWidget);
      expect(find.textContaining('Received 01/12/2026'), findsOneWidget);
      await shot(tester, 'medicines-batches-$name');
      await tap(app, find.text('Edit stock'));
      await type(app, 'inv-qty-qb', '9');
      expect(find.textContaining('Counted by the strip? 9 × 10 = 90 tablets.'), findsOneWidget);
      await tap(app, find.byKey(const Key('use-units')));
      await tap(app, find.byKey(const Key('editor-save')));
      expect(find.byKey(const Key('stock-problem')), findsOneWidget, reason: 'no reason yet');
      await choose(app, 'stock-reason', 'Damaged or broken');
      await tester.ensureVisible(find.byKey(const Key('stock-reason')));
      await app.settle(2);
      await shot(tester, 'medicines-edit-$name');
      await tap(app, find.byKey(const Key('editor-save')));
      final m = (await app.rows('movements')).where((m) => m['productId'] == 'q').last;
      expect((m['qty'], m['type'], m['reason'], m['batchId']), (-10, 'Inventory edit', 'damaged', 'qb'));
      expect(tester.takeException(), isNull);
      await app.close();
    });

    testWidgets('a batch number and an expiry changed on their own are saved ($name)', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/inventory', size: size, can: _all, change: quilo);
      await tester.enterText(find.byType(TextField).first, 'quilo');
      await app.settle();
      await tap(app, find.text('Quilomol 500mg'));
      await tap(app, find.text('Edit stock'));
      await type(app, 'inv-expiry-qb', '30/09/2033');
      await type(app, 'inv-batch-qb', 'NEW-7');
      await tap(app, find.byKey(const Key('editor-save')));
      final b = (await app.rows('batches')).singleWhere((b) => b['id'] == 'qb');
      expect((b['expiry'], b['batch']), ('2033-09-30', 'NEW-7'));
      // a date that can't be read is never dropped quietly: nothing is saved and it says so
      if (find.text('Edit stock').evaluate().isEmpty) await tap(app, find.text('Quilomol 500mg'));
      await tap(app, find.text('Edit stock'));
      await type(app, 'inv-expiry-qb', '99/99');
      await tap(app, find.byKey(const Key('editor-save')));
      expect(find.byKey(const Key('editor-save')), findsOneWidget);
      expect((await app.rows('batches')).singleWhere((b) => b['id'] == 'qb')['expiry'], '2033-09-30');
      // an expiry outside the picker's usual years still opens the calendar
      await type(app, 'inv-expiry-qb', '31/12/2060');
      await tap(app, find.descendant(of: find.byKey(const Key('inv-expiry-qb')), matching: find.byTooltip('Pick a date')));
      expect(tester.takeException(), isNull);
      expect(find.byType(DatePickerDialog), findsOneWidget);
      await app.close();
    });

    testWidgets('selling units, another unit of issue and the stock card ($name)', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/medicines?q=quilo', size: size, can: _all, change: quilo);
      await tap(app, find.byKey(const Key('packs-q')));
      await tap(app, find.byKey(const Key('start-0')));
      await tap(app, find.byKey(const Key('sold-loose')));
      await shot(tester, 'medicines-units-$name');
      await tap(app, find.byKey(const Key('editor-save')));
      final p = await med(app);
      expect((p['sellAs'], p['loose']), ('Strip', false));

      await tap(app, find.byKey(const Key('packs-q')));
      await tap(app, find.byKey(const Key('change-unit')));
      await type(app, 'unit-to', 'Half tablet');
      await type(app, 'unit-factor', '2');
      expect(find.text('Stock: 100 tablets → 200 half tablets'), findsOneWidget);
      await shot(tester, 'medicines-unit-change-$name');
      await tap(app, find.byKey(const Key('editor-save')));
      await tap(app, find.byKey(const Key('confirm-yes')));
      expect(((await med(app))['unit'], (await med(app))['price']), ('Half tablet', 50));

      await tap(app, inViews('Stock'));
      await tap(app, find.text('Quilomol 500mg'));
      await tap(app, find.text('Stock card'));
      expect(tester.widget<Text>(find.byKey(const Key('stock-here'))).data, '200 half tablets in stock here');
      await tap(app, find.text('Count / adjust'));
      await type(app, 'adjust-qty', '195');
      await shot(tester, 'stock-count-$name');
      await tap(app, find.byKey(const Key('editor-save')));
      expect(tester.widget<Text>(find.byKey(const Key('stock-here'))).data, '195 half tablets in stock here');
      await shot(tester, 'stock-card-$name');
      final m = (await app.rows('movements')).where((m) => m['productId'] == 'q').last;
      expect((m['qty'], m['type'], m['note']), (-5, 'Stock count', 'Count correction'));
      expect(tester.takeException(), isNull);
      await app.close();
    });
  }

  testWidgets('someone who may only look: no costs, no buttons that change anything', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/inventory', can: {'dashboard', 'inventory.view'}, change: quilo);
    expect(find.textContaining('at cost'), findsNothing);
    expect(find.textContaining('at retail'), findsWidgets);
    expect(find.byKey(const Key('inventory-total')), findsNothing);
    expect(find.text('Value (cost)'), findsNothing);
    expect(inViews('Edit prices'), findsNothing);
    expect(find.byKey(const Key('edit-q')), findsNothing);
    expect(tester.widgetList<CellEdit>(find.byType(CellEdit)).every((c) => !c.enabled), isTrue);
    await tester.enterText(find.byType(TextField).first, 'quilo');
    await app.settle();
    await tester.tap(find.text('Quilomol 500mg'));
    await app.settle();
    expect(find.textContaining('cost'), findsNothing);
    for (final t in ['Count / adjust', 'Edit stock', 'Selling units', 'Add stock']) {
      expect(find.text(t), findsNothing, reason: t);
    }
    await tester.tap(find.text('Close'));
    await app.settle();
    await tester.tap(inViews('Details'));
    await app.settle();
    expect(find.text('Cost'), findsNothing);
    expect(find.text('Add medicine'), findsNothing);
    expect(find.byKey(const Key('packs-q')), findsNothing);
    await app.close();
  });

  testWidgets('each right on its own: medicine details without prices or costs', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/medicines?q=quilo', can: {'dashboard', 'inventory.view', 'medicines.manage'}, change: quilo);
    await tester.tap(find.text('Quilomol 500mg'));
    await app.settle();
    expect(find.byKey(const ValueKey('field-name')), findsOneWidget);
    for (final k in ['cost', 'price', 'wholesale']) {
      expect(find.byKey(ValueKey('field-$k')), findsNothing, reason: k);
    }
    // the unit it is counted in: not changed while there is stock
    await tap(app, find.text('Tablet'));
    await tester.tap(find.text('Box').last);
    await app.settle();
    await tap(app, find.widgetWithText(FilledButton, 'Save'));
    expect(find.textContaining('has stock counted in Tablets'), findsOneWidget);
    expect((await med(app))['unit'], 'Tablet');
    await tester.tap(find.text('Cancel'));
    await app.settle();
    await tester.tap(inViews('Edit prices'));
    await app.settle();
    expect(find.byKey(const Key('qe-price-q-0')), findsNothing, reason: 'shown, not changed');
    expect(find.byKey(const Key('qe-shelf-q-0')), findsOneWidget);
    await app.close();
  });

  testWidgets('taking off more than the limit needs a manager', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/stock-card?id=q', can: _all, change: (d) async {
      quilo(d);
      d.put('roles', {'id': 'admin2', 'name': 'Approver', 'permissions': ['approve']});
      d.put('users', {'id': 'ada', 'name': 'Ada Manager', 'role': 'admin2'});
      d.saveSettings({...await app.store.settingsRecord(), 'stockLossLimit': 1000});
    });
    await tap(app, find.text('Count / adjust'));
    await type(app, 'adjust-qty', '90');
    expect(find.byKey(const Key('stock-approve')), findsNothing, reason: '400 is under the limit');
    await type(app, 'adjust-qty', '10');
    expect(find.textContaining('A manager must approve taking off more than'), findsOneWidget);
    await tap(app, find.byKey(const Key('editor-save')));
    expect(find.text('Choose the manager and enter their PIN or password.'), findsOneWidget);
    await choose(app, 'stock-approver', 'Ada Manager');
    await type(app, 'stock-secret', 'not their password');
    await tap(app, find.byKey(const Key('editor-save')));
    expect(find.text('That PIN or password is not right for Ada Manager.'), findsOneWidget);
    expect((await app.rows('movements')).where((m) => m['productId'] == 'q'), hasLength(1), reason: 'nothing changed');
    await app.close();
  });
}
