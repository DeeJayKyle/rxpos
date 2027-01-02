// Shifts & Cash-up on the made-up pharmacy: the drawer's cash, a blind count, the report, a correction, the note for
// the next shift, and closing a day and a month. Fictional names.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/permissions.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  const me = 'mu-u1', name = 'Tia Sample';
  String ago(int hours) => DateTime.now().toUtc().subtract(Duration(hours: hours)).toIso8601String();
  void open(Edit d, {String id = 'sh1', num float = 20000, String? at, Map<String, Object?> more = const {}}) =>
      d.put('shifts', {'id': id, 'userId': me, 'user': name, 'branchId': 'main', 'openedAt': at ?? DateTime.now().toUtc().subtract(const Duration(minutes: 5)).toIso8601String(), 'float': float, ...more});
  void sale(Edit d, String id, num total, String pay) => d.put('sales', {'id': id, 'number': 'R-$id', 'date': d.now, 'branchId': 'main', 'cashier': name, 'status': 'completed', 'total': total, 'paid': total, 'payment': pay,
        'shiftId': 'sh1', 'items': [{'id': 'p1', 'name': 'Examplol', 'qty': 1, 'price': total}]});

  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f);
    await app.tester.pump(const Duration(milliseconds: 300));
    await app.tester.tap(f);
    await app.settle();
  }

  Future<Rec> shiftRow(AppOnScreen app, [String id = 'sh1']) async => (await app.rows('shifts')).firstWhere((x) => x['id'] == id);
  Future<List<Object?>> audits(AppOnScreen app) async => [for (final a in await app.rows('audit')) a['action']];

  testWidgets('cash in, cash out and to the safe count in the drawer; closing keeps the count, the note and the report', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/shifts', change: (d) async {
      d.saveSettings({...await app.store.settingsRecord(), 'drawerLimit': 21000});
      open(d);
      sale(d, 's1', 9000, 'Cash');
    });
    expect(find.byKey(const Key('drawer-full')), findsOneWidget, reason: '29,000 is over the 21,000 limit');
    await tap(app, find.text('Pay cash out'));
    await tester.enterText(find.widgetWithText(TextFormField, 'Amount'), '2000');
    await tap(app, find.byType(DropdownButtonFormField<String>).last);
    await tap(app, find.text('Petty expense').last);
    await tap(app, find.widgetWithText(FilledButton, 'Pay out'));
    await tap(app, find.text('Move cash to the safe'));
    await tester.enterText(find.widgetWithText(TextFormField, 'Amount'), '50000');
    await tap(app, find.widgetWithText(FilledButton, 'Move to the safe'));
    expect(find.text('More than the drawer should hold'), findsOneWidget);
    await tap(app, find.text('Cancel').last);
    expect(await app.rows('cashMoves'), hasLength(1), reason: 'nothing moved');
    await tap(app, find.text('Move cash to the safe'));
    await tester.enterText(find.widgetWithText(TextFormField, 'Amount'), '7000');
    await tap(app, find.widgetWithText(FilledButton, 'Move to the safe'));
    final moves = await app.rows('cashMoves');
    expect({for (final m in moves) (m['kind'], m['amount'], m['reason'], m['shiftId'])}, {('out', 2000, 'Petty expense', 'sh1'), ('out', 7000, 'Moved to the safe', 'sh1')});
    expect(find.byKey(const Key('drawer-full')), findsNothing);
    expect(find.descendant(of: find.byKey(const Key('drawer-cash')), matching: find.text('UGX 20,000')), findsWidgets);
    await shot(tester, 'shifts-tablet');

    await tester.dragFrom(const Offset(800, 500), const Offset(0, 3000)); // back to the top of the page (longer since the shifts are a table)
    await app.settle();
    await tap(app, find.text('Close shift & count cash'));
    await tester.enterText(find.byKey(const Key('count-10000')), '1');
    await tester.enterText(find.byKey(const Key('count-coins')), '9500');
    await tester.enterText(find.byKey(const Key('shift-handover')), 'Call the supplier about insulin');
    await app.settle();
    expect(find.text('Short'), findsOneWidget);
    await shot(tester, 'shifts-close');
    await tap(app, find.widgetWithText(FilledButton, 'Close shift'));
    expect(find.text('Cash is short by UGX 500'), findsOneWidget);
    await tap(app, find.text('Close anyway'));
    final x = await shiftRow(app);
    expect((x['expected'], x['counted'], x['variance'], x['handover']), (20000, 19500, -500, 'Call the supplier about insulin'));
    expect(rec(rec(x['summary'])['cash'])['paidOut'], 9000);
    expect(find.byKey(const Key('shift-report')), findsOneWidget);
    expect(find.text('SHORT'), findsOneWidget);
    await shot(tester, 'shifts-report');
    expect(await audits(app), containsAll(['Cash paid out', 'Cash moved to the safe', 'Shift closed']));

    // a correction keeps what was there before
    await tap(app, find.widgetWithText(TextButton, 'Edit').last);
    await tester.enterText(find.byKey(const Key('count-coins')).last, '10000');
    await tester.enterText(find.byKey(const Key('shift-why')), 'Coins missed');
    await app.settle();
    await tap(app, find.text('Save changes'));
    final after = await shiftRow(app);
    expect((after['counted'], after['variance'], recs(after['edits']).single['counted']), (20000, 0, 19500));
    expect(find.textContaining('Coins missed (count was UGX 19,500)'), findsOneWidget);
    expect(await audits(app), contains('Closed shift edited'));
    await app.close();
  });

  testWidgets('blind: the count is locked once the difference is seen; without the right it is never shown', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/shifts', can: allPermissions.toSet().difference({'shifts.all'}), change: (d) async {
      d.saveSettings({...await app.store.settingsRecord(), 'blindCashUp': true});
      open(d);
      sale(d, 's1', 9000, 'Cash');
    });
    expect(find.byKey(const Key('drawer-cash')), findsNothing);
    await tap(app, find.text('Close shift & count cash'));
    await tester.enterText(find.byKey(const Key('count-coins')), '29000');
    await app.settle();
    expect(find.text('Expected cash'), findsNothing);
    await tap(app, find.text('Show the difference'));
    expect(find.text('Balanced'), findsOneWidget);
    expect(tester.widget<TextField>(find.byKey(const Key('count-coins'))).enabled, isFalse);
    expect(await audits(app), contains('Cash-up counted (blind)'));
    await tap(app, find.widgetWithText(FilledButton, 'Close shift'));
    expect((await shiftRow(app))['blind'], isTrue);
    await app.close();
  });

  testWidgets('a cashier who may not see the drawer counts, closes and gets a report without the money', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/shifts', size: const Size(360, 640), can: allPermissions.toSet().difference({'shifts.all', 'shifts.expected', 'shifts.edit', 'day.close'}), change: (d) {
      open(d);
      sale(d, 's1', 9000, 'Cash');
    });
    await shot(tester, 'shifts-phone');
    await tap(app, find.text('Close shift & count cash'));
    expect(find.text('Show the difference'), findsNothing);
    await tester.enterText(find.byKey(const Key('count-coins')), '1000');
    await app.settle();
    await shot(tester, 'shifts-close-phone');
    await tap(app, find.widgetWithText(FilledButton, 'Close shift'));
    final x = await shiftRow(app);
    expect((x['blind'], x['counted'], x['variance']), (true, 1000, -28000), reason: 'kept for the manager');
    expect(find.byKey(const Key('shift-report')), findsOneWidget);
    expect(find.textContaining('29,000'), findsNothing);
    expect(find.text('SHORT'), findsNothing);
    expect(find.textContaining('This closed shift is locked'), findsOneWidget);
    await app.close();
  });

  testWidgets('the note from the last shift is shown once to the next person', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/shifts', change: (d) {
      d.put('shifts', {'id': 'old', 'userId': 'u7', 'user': 'Dan Example', 'branchId': 'main', 'openedAt': ago(12), 'closedAt': ago(4), 'handoverAt': ago(4), 'handover': 'The fridge alarm was checked', 'float': 0, 'counted': 0, 'expected': 0, 'variance': 0});
      open(d);
    });
    await app.until(find.byKey(const Key('shift-note-read')));
    expect(find.text('The fridge alarm was checked'), findsOneWidget);
    await tap(app, find.text('Got it'));
    expect((await shiftRow(app))['readNotes'], hasLength(1));
    await app.settle(20);
    expect(find.byKey(const Key('shift-note-read')), findsNothing);
    await app.close();
  });

  testWidgets('a day closes with its cash named; a month is locked and unlocked with a reason', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/shifts', change: (d) => sale(d, 's1', 9000, 'Cash'));
    final card = find.byKey(const Key('day-close'));
    await tap(app, find.descendant(of: card, matching: find.text('Close')).first);
    expect(find.textContaining('Cash in the drawers on top of the floats'), findsOneWidget);
    await shot(tester, 'shifts-day');
    await tap(app, find.text('Cancel').last);
    expect((await app.rows('dayCloses')).where((c) => c['open'] == false), isEmpty);
    final month = find.byKey(const Key('month-lock'));
    await tap(app, find.descendant(of: month, matching: find.text('Lock')).first);
    await tap(app, find.text('Lock the month'));
    var c = (await app.rows('dayCloses')).single;
    expect((c['open'], '${c['day']}'.length), (false, 7));
    await tester.ensureVisible(month);
    await app.settle();
    await shot(tester, 'shifts-month');
    await tap(app, find.descendant(of: month, matching: find.text('Unlock')));
    await tester.enterText(find.byType(TextFormField).last, 'A supplier bill was late');
    await tap(app, find.widgetWithText(FilledButton, 'Unlock'));
    c = (await app.rows('dayCloses')).single;
    expect((c['open'], c['reason']), (true, 'A supplier bill was late'));
    expect(await audits(app), containsAll(['Month locked', 'Month unlocked']));
    await app.close();
  });

  testWidgets('a day closed weeks ago and a month locked long ago: an administrator finds both and can open them again', (tester) async {
    String two(int n) => '$n'.padLeft(2, '0');
    final d30 = DateTime.now().subtract(const Duration(days: 30)), old = '${d30.year}-${two(d30.month)}-${two(d30.day)}', ym = '${d30.year - 1}-${two(d30.month)}';
    final app = AppOnScreen(tester);
    await app.open('/shifts', change: (d) async {
      for (final day in [old, ym]) {
        d.put('dayCloses', {'id': 'main:$day', 'branchId': 'main', 'day': day, 'open': false, 'closedBy': name, 'closedAt': d.now});
      }
    });
    expect(find.text('Unlock'), findsOneWidget);
    expect(find.text('Reopen'), findsNothing);
    await tap(app, find.byKey(const Key('find-closed-day')));
    await tap(app, find.text('OK'));
    expect(find.text('Reopen'), findsOneWidget);
    await tap(app, find.text('Reopen'));
    await tester.enterText(find.byType(TextFormField).last, 'a customer brought it back');
    await tap(app, find.widgetWithText(FilledButton, 'Reopen'));
    expect((await app.rows('dayCloses')).firstWhere((c) => c['day'] == old)['open'], true);
    await app.close();
  });
}
