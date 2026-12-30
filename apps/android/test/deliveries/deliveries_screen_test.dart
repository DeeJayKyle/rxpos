// Home deliveries: from a receipt to the client's door, and the fee into the drawer. Fictional names.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('a receipt goes out with a rider, is delivered, and its fee is paid; stock does not move', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/deliveries?sale=sd', change: (d) async {
      d.saveSettings({...await app.store.settingsRecord(), 'homeDeliveries': true});
      d.put('sales', {'id': 'sd', 'number': 'R-900', 'date': d.now, 'branchId': 'main', 'cashier': 'Amina Example', 'status': 'completed', 'total': 8000, 'paid': 8000, 'payment': 'Cash', 'customerId': 'walk-in', 'customerName': 'Walk-in Customer', 'items': const <Object?>[]});
    });
    final moves = (await app.rows('movements')).length;
    Future<void> tap(Finder f) async {
      await tester.ensureVisible(f);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(f);
      await app.settle();
    }

    expect(find.textContaining('New delivery · R-900'), findsOneWidget);
    await tap(find.text('Save delivery'));
    expect(find.text('Phone is needed'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextFormField, 'Phone'), '0700 000000');
    await tester.enterText(find.widgetWithText(TextFormField, 'Where to'), 'Plot 1, Test Road');
    await tester.enterText(find.widgetWithText(TextFormField, 'Delivery fee'), '3000');
    await tap(find.text('Save delivery'));
    var r = (await app.rows('homeDeliveries')).single;
    expect((r['saleNumber'], r['status'], r['fee'], r['address']), ('R-900', 'To send', 3000, 'Plot 1, Test Road'));
    await shot(tester, 'deliveries-tablet');
    expect(find.textContaining('Plot 1, Test Road'), findsWidgets);
    expect((await app.rows('movements')).length, moves);
    expect([for (final a in await app.rows('audit')) a['action']], contains('Home delivery'));
    await tap(find.text('Send out'));
    await tester.enterText(find.byKey(const Key('rider')), 'Musa Example');
    await app.settle();
    await shot(tester, 'deliveries-rider');
    await tap(find.text('On the way'));
    r = (await app.rows('homeDeliveries')).single;
    expect((r['status'], r['rider']), ('On the way', 'Musa Example'));
    await tap(find.text('Delivered').last);
    await tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(FilledButton)));
    expect((await app.rows('homeDeliveries')).single['status'], 'Delivered');
    // the fee in cash needs this person's shift, and counts in its drawer
    await tap(find.widgetWithText(ChoiceChip, 'Not paid'));
    final before = (await app.rows('cashMoves')).length;
    await tap(find.text('Fee paid'));
    await shot(tester, 'deliveries-fee');
    await tap(find.byKey(const Key('fee-drawer')));
    expect(find.textContaining('Start your shift first'), findsOneWidget);
    expect((await app.rows('cashMoves')).length, before);
    if (find.byType(AlertDialog).evaluate().isNotEmpty) await tap(find.text('Cancel'));
    await app.live(() => app.store.update((d) => d.put('shifts', {'id': 'sh', 'userId': 'mu-u1', 'user': 'Tia Sample', 'branchId': 'main', 'openedAt': d.now, 'float': 0})));
    await app.settle();
    await tap(find.text('Fee paid'));
    await tap(find.byKey(const Key('fee-drawer')));
    final moved = await app.rows('cashMoves');
    expect((moved.length, moved.last['kind'], moved.last['amount'], moved.last['reason']), (before + 1, 'in', 3000, 'Delivery fee'));
    expect((await app.rows('homeDeliveries')).single['feeTo'], 'drawer');
    await app.close();
  });
}
