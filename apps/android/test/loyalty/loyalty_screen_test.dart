// Loyalty & Vouchers, and the settings of the short-expiry offer, on the made-up pharmacy.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/rules/dates.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Future<void> tap(AppOnScreen app, Finder f) async {
    await app.tester.ensureVisible(f);
    await app.tester.pump(const Duration(milliseconds: 400));
    await app.tester.tap(f);
    await app.settle();
  }

  testWidgets('points rules are saved, vouchers issued with their own codes and cancelled', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/loyalty', change: (d) {
      d.put('customers', {'id': 'pat', 'name': 'Pat Example', 'phone': ''});
      d.put('sales', {'id': 'old', 'number': 'R-OLD', 'date': '${today()}T06:00:00.000Z', 'customerId': 'pat', 'items': const <Object?>[], 'total': 0, 'paid': 0, 'pointsEarned': 12340, 'status': 'completed', 'branchId': 'main'});
    });
    expect(find.text('No vouchers yet. Vouchers you create show here until they are used.'), findsOneWidget);
    expect(find.text('12,340 points'), findsOneWidget);
    expect(find.textContaining('paying UGX 100,000 earns 100 points, worth UGX 1,000 off a later sale'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Shillings spent for 1 point'), '2000');
    await app.settle(3);
    expect(find.textContaining('earns 50 points, worth UGX 500 off'), findsOneWidget);
    await tap(app, find.byKey(const Key('loyalty-save')));
    final saved = await app.live(app.store.settingsRecord);
    expect(saved['loyalty'], {'on': true, 'spend': 2000, 'worth': 10, 'minRedeem': 100});
    expect(saved['name'], isNotNull, reason: 'the other settings stay');

    await tap(app, find.byKey(const Key('issue-vouchers')));
    await tester.enterText(find.widgetWithText(TextFormField, 'How many'), '2');
    await tap(app, find.text('Issue'));
    expect(await app.rows('vouchers'), isEmpty, reason: 'it must be worth something');
    await tester.enterText(find.ancestor(of: find.text('Worth'), matching: find.byType(TextFormField)).first, '5000');
    await tap(app, find.text('Issue'));
    final made = await app.rows('vouchers');
    expect(made, hasLength(2));
    expect(made.first['value'], 5000);
    expect({for (final v in made) v['code']}, hasLength(2));
    expect('${made.first['code']}', matches(RegExp(r'^V-[A-HJ-NP-Z2-9]{6}$')));
    expect(made.first['expiry'], localDate(DateTime.now().add(const Duration(days: 90))));
    await shot(tester, 'loyalty-tablet');
    await tap(app, find.byTooltip('Cancel ${made.first['code']}'));
    await tap(app, find.widgetWithText(FilledButton, 'Cancel voucher'));
    expect((await app.rows('vouchers')).where((v) => v['cancelled'] == true).map((v) => v['code']), [made.first['code']]);
    expect(find.byTooltip('Copy ${made.first['code']}'), findsNothing, reason: 'the list shows active ones');
    expect([for (final a in await app.rows('audit')) a['action']], containsAll(['Vouchers issued', 'Voucher cancelled', 'Settings changed']));
    await app.close();
  });

  testWidgets('someone who may only issue vouchers sees no rules; it fits a small phone with large text', (tester) async {
    final app = AppOnScreen(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await app.open('/loyalty', size: const Size(360, 640), can: {'vouchers'}, change: (d) {
      d.put('vouchers', {'id': 'v1', 'code': 'V-7KQ2MX', 'value': 3000, 'expiry': '2031-01-01', 'customerName': 'Pat Example', 'customerId': 'pat', 'note': 'December promotion'});
    });
    expect(find.byKey(const Key('loyalty-save')), findsNothing);
    expect(find.textContaining('V-7KQ2MX'), findsWidgets);
    await shot(tester, 'loyalty-phone-large');
    await app.close();
  });

  testWidgets('settings: the short-expiry offer is off until it is ticked, then has its days and discount', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/settings');
    await tap(app, find.text('Receipts & stock').evaluate().isNotEmpty ? find.text('Receipts & stock').first : find.textContaining('Receipts').first);
    expect(find.byKey(const Key('set-clearance-cashiers')), findsNothing);
    await tap(app, find.byKey(const ValueKey('set-clearance-on')));
    await tester.enterText(find.widgetWithText(TextFormField, 'Discount to suggest, % (never below cost)'), '25');
    await app.settle(3);
    await tap(app, find.text('Save').first);
    expect((await app.live(app.store.settingsRecord))['clearance'], {'on': true, 'days': 45, 'pct': 25, 'cashiers': false});
    await app.close();
  });
}
