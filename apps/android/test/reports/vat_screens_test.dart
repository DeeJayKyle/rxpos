// VAT per item on the screens: the pharmacy's default category in Settings, and VAT by category in the reports.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('Settings: the category of unclassified medicines is saved for every device, with a line in the audit log', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/settings');
    if (find.text('General').evaluate().isNotEmpty) {
      await tester.tap(find.text('General').first);
      await app.settle();
    }
    final box = find.byKey(const ValueKey('set-defaultTaxCategory-standard'));
    await app.until(box);
    await tester.ensureVisible(box);
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(box);
    await app.settle();
    await tester.tap(find.textContaining('Exempt').last);
    await app.settle();
    expect((await app.live(app.store.settingsRecord))['defaultTaxCategory'], 'exempt');
    expect((await app.rows('audit')).where((a) => '${a['details']}'.startsWith('Default VAT category')), hasLength(1));
    await app.close();
  });

  testWidgets('Reports: a split sale counts under each of its methods', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/reports', change: (d) async {
      d.put('sales', {
        'id': 'v2', 'number': 'R-902', 'date': d.now, 'branchId': 'main', 'status': 'completed', 'total': 500, 'payment': 'Split', 'items': const [],
        'payments': [{'method': 'Bank A', 'type': 'bank', 'amount': 377}, {'method': 'Voucher B', 'type': 'other', 'amount': 123}],
      });
    });
    await app.until(find.text('By payment method'));
    expect(find.text('Split'), findsNothing);
    expect((find.text('Bank A').evaluate().length, find.text('UGX 377').evaluate().length, find.text('UGX 123').evaluate().length), (1, 1, 1));
    await app.close();
  });

  testWidgets('Reports: sales before VAT and VAT of each category', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/reports', change: (d) async {
      d.put('sales', {
        'id': 'v1', 'number': 'R-901', 'date': d.now, 'branchId': 'main', 'status': 'completed', 'total': 7654321 + 180000, 'tax': 180000, 'taxRate': 18, 'payment': 'Cash', 'items': const [],
        'taxBreakdown': [
          {'category': 'standard', 'efris': '01', 'rate': 18, 'net': 1000000, 'tax': 180000},
          {'category': 'exempt', 'efris': '03', 'rate': 0, 'net': 6654321, 'tax': 0},
        ],
      });
    });
    await app.until(find.text('VAT by category'));
    await tester.ensureVisible(find.text('VAT by category'));
    await app.settle();
    expect(find.text('VAT category'), findsOneWidget);
    // the heading says the currency, the row only the number
    expect(find.textContaining('(UGX)'), findsWidgets);
    expect(find.text('6,654,321'), findsOneWidget);
    expect(find.textContaining('180,000'), findsWidgets);
    await shot(tester, 'vat-report');
    await app.close();
  });
}
