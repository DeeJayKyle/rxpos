// The cashier desk on a small phone by someone who may take payments (an administrator trying it out on one device): the sale
// sent from the till, opened on the Cashier Desk page, paid and handed over. Fictional pharmacy and people.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (name, size) in const [('phone', Size(360, 640)), ('tablet', Size(1280, 800))]) {
    testWidgets('sent, paid and handed over by taps alone ($name)', (tester) async {
      final app = AppOnScreen(tester);
      Future<void> tap(Finder f) async {
        await app.until(f);
        await tester.ensureVisible(f.first);
        await app.settle(4);
        await tester.tap(f.first);
        await app.settle();
      }

      await app.open('/pos', size: size, change: (d) async {
        d.put('products', {'id': 'q', 'name': 'Quilmax 5mg', 'unit': 'Tablet', 'price': 1000, 'cost': 400});
        d.put('batches', {'id': 'qa', 'productId': 'q', 'batch': 'QA1', 'expiry': '2031-06-30', 'cost': 400});
        d.move(productId: 'q', qty: 20, type: 'Purchase', branchId: 'main', batchId: 'qa');
        d.saveSettings(withDesk(await app.store.settingsRecord(), 'main', on: true, at: d.now));
      });
      await tester.enterText(find.byWidgetPredicate((w) => w is TextField && '${w.decoration?.hintText ?? ''}${w.decoration?.labelText ?? ''}'.toLowerCase().contains('search')).first, 'quilmax');
      await app.settle();
      await tap(find.text('Quilmax 5mg'));
      FocusManager.instance.primaryFocus?.unfocus();
      await app.settle();
      await shot(tester, 'desk-admin-till-$name');
      if (find.textContaining('Send to cashier').evaluate().isEmpty) await tap(find.byIcon(Icons.shopping_cart_outlined));
      await shot(tester, 'desk-admin-sale-$name');
      await tap(find.textContaining('Send to cashier'));
      await app.until(find.byKey(const Key('desk-token')));
      await shot(tester, 'desk-admin-token-$name');
      await tap(find.text('Next customer'));
      GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/cashier');
      await app.settle();
      await shot(tester, 'desk-admin-page-$name');
      await tap(find.text('Take payment'));
      await shot(tester, 'desk-admin-pay-$name');
      await tap(find.textContaining('Charge'));
      await app.until(find.byKey(const Key('sale-done-banner')));
      await tap(find.text('New sale'));
      GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/cashier');
      await app.settle();
      await tap(find.text('Hand over'));
      await shot(tester, 'desk-admin-handed-$name');
      expect((await app.rows('drafts')).where((d) => d['kind'] == 'desk').single['status'], 'handed');
      expect(tester.takeException(), isNull);
      await app.close();
    });
  }
}
