// Three switches of Users & Roles that control an action inside a page, on and off, on the real app: "Change prices at
// the POS", "Sales and money on the Dashboard" and "Restore default settings". Which pages each switch opens is compared
// with today's app in cases/menu.json and cases/access.json.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/rules/permissions.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  Set<String> without(String p) => allPermissions.toSet().difference({p});

  for (final on in [true, false]) {
    final word = on ? 'on' : 'off';
    testWidgets('pos.price_edit $word: the price of a sale line', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/pos', size: const Size(1280, 800), can: on ? allPermissions.toSet() : without('pos.price_edit'));
      final first = find.textContaining('Amlodora Baobab 10mg').first;
      await app.until(first);
      await tester.tap(first);
      await app.settle();
      final price = find.textContaining('@ UGX');
      await app.until(price);
      await tester.tap(price.first, warnIfMissed: false);
      await app.settle();
      expect(find.textContaining('Price per'), on ? findsOneWidget : findsNothing);
      await app.close();
    });

    testWidgets('dashboard.sales $word: the day\'s takings on the dashboard', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/', size: const Size(1280, 800), can: on ? allPermissions.toSet() : without('dashboard.sales'));
      await app.settle(20);
      expect(find.textContaining('UGX'), on ? findsWidgets : findsNothing);
      await app.close();
    });

    testWidgets('data.reset $word: restoring the default settings', (tester) async {
      final app = AppOnScreen(tester);
      await app.open('/settings?tab=backup', size: const Size(1280, 2400), can: on ? allPermissions.toSet() : without('data.reset'));
      await app.settle(20);
      expect(find.text('Restore default settings'), on ? findsWidgets : findsNothing);
      await app.close();
    });
  }
}
