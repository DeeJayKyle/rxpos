// Clients, suppliers and sales as a list, a board or a gallery (src/components/DataViews.tsx).
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/presentation/data_views.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Finder kind(IconData icon) => find.descendant(of: find.byKey(const Key('view-switch')), matching: find.byIcon(icon));

  testWidgets('clients: a board by type, a gallery, kept on this device; the card has the row actions', (t) async {
    final app = AppOnScreen(t);
    await app.open('/customers', change: (d) async {
      d.put('customers', {'id': 'c-w', 'name': 'Aaa Wholesale Sample', 'phone': '0700000001', 'type': 'Wholesale', 'allergies': 'Penicillin', 'creditLimit': 50000});
      d.put('customers', {'id': 'c-n', 'name': 'Aab No Type Sample'});
    });
    // the page has its own search, so the top bar's is only an icon
    expect(t.getSize(find.byKey(const Key('search-trigger'))).width, lessThan(60));
    await t.tap(kind(Icons.view_kanban_outlined));
    await app.settle();
    Finder col(String k, String text) => find.descendant(of: find.byKey(ValueKey('board-col-$k')), matching: find.text(text));
    expect(col('Wholesale', 'Aaa Wholesale Sample'), findsOneWidget);
    expect(col('Wholesale', 'Allergies: Penicillin'), findsOneWidget);
    expect(col('Wholesale', 'Credit UGX 50,000'), findsOneWidget);
    await shot(t, 'views-clients-board');
    await app.goTo('/suppliers');
    expect(kind(Icons.view_kanban_outlined), findsNothing, reason: 'nothing to group suppliers by');
    await t.tap(kind(Icons.grid_view_outlined));
    await app.settle();
    expect(find.byKey(const Key('gallery-view')), findsOneWidget);
    await shot(t, 'views-suppliers-gallery');
    await app.goTo('/customers');
    expect(find.byKey(const Key('board-view')), findsOneWidget, reason: 'the choice is kept');
    await app.goTo('/device');
    expect(t.getSize(find.byKey(const Key('search-trigger'))).width, greaterThan(150));
    await app.goTo('/customers');
    await t.tap(find.byTooltip('Actions for Aaa Wholesale Sample'));
    await app.settle();
    await t.tap(find.text('Edit').last);
    await app.settle();
    expect(find.text('Edit Aaa Wholesale Sample'), findsOneWidget);
    await app.close();
  });

  for (final (name, size) in [('tablet', const Size(1280, 900)), ('phone', const Size(360, 740))]) {
    testWidgets('sales on a $name: a board by paid, owing and refunded', (t) async {
      final app = AppOnScreen(t);
      Map<String, Object?> sale(String id, num paid, {String status = 'completed', String who = 'Zed Sample'}) =>
          {'id': id, 'number': 'V-$id', 'date': DateTime.now().toUtc().toIso8601String(), 'branchId': 'main', 'type': 'retail', 'customerName': who, 'cashier': 'Tia Sample', 'status': status, 'total': 1000, 'paid': paid, 'payment': 'Cash', 'items': [{'id': 'x', 'name': 'Examplol', 'qty': 1, 'price': 1000}]};
      await app.open('/sales', size: size, change: (d) async {
        d.put('sales', sale('p', 1000));
        d.put('sales', sale('o', 200));
        d.put('sales', sale('r', 1000, status: 'refunded'));
      });
      await t.tap(kind(Icons.view_kanban_outlined));
      await app.settle();
      for (final (key, id) in [('paid', 'p'), ('owing', 'o'), ('refunded', 'r')]) {
        final column = find.byKey(ValueKey('board-col-$key'), skipOffstage: false);
        await t.ensureVisible(column);
        await app.settle();
        expect(find.descendant(of: column, matching: find.text('V-$id · Zed Sample')), findsOneWidget);
      }
      await shot(t, 'views-sales-board-$name');
      expect(t.takeException(), isNull);
      await t.tap(find.text('V-r · Zed Sample'));
      await app.settle();
      expect(find.text('Receipt V-r'), findsOneWidget);
      await app.close();
    });
  }

  testWidgets('a long column says how many more there are', (t) async {
    await t.pumpWidget(MaterialApp(home: Scaffold(body: BoardView<int>(items: List.generate(1500, (i) => i), groups: const [('a', 'All', null)], groupOf: (_) => 'a', card: (i) => CardData(title: 'Card $i')))));
    await t.scrollUntilVisible(find.text('and 1,380 more: search to narrow down'), 900, scrollable: find.byType(Scrollable).last);
    expect(find.text('Card 119'), findsOneWidget);
    expect(find.text('Card 120'), findsNothing);
  });
}
