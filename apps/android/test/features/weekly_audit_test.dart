// The weekly summary, the audit log and the owner's report emails on a phone and a tablet, with the made-up pharmacy.
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/presentation/widgets.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/features/reports/domain/weekly.dart';
import 'package:rxpos/features/reports/presentation/weekly_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void _week(Edit x) {
  x.put('branches', {'id': 'main', 'name': 'Main branch'});
  x.put('branches', {'id': 'kla', 'name': 'Sample Hill'});
  final day = weekStart(DateTime.now(), -1).add(const Duration(hours: 34)).toUtc().toIso8601String();
  Map<String, Object?> sale(String id, num total, {Map<String, Object?> more = const {}}) => {
        'id': id, 'number': 'R-$id', 'date': day, 'subtotal': total, 'discount': 0, 'total': total, 'cashier': 'Tia Sample', 'payment': 'Cash', 'status': 'completed', 'branchId': 'kla',
        'items': [{'id': 'mu-p1', 'name': 'Pretendol 500mg', 'qty': total < 0 ? -1 : 1, 'price': total.abs(), 'cost': 1000}], ...more,
      };
  x.put('sales', sale('w1', 9000000, more: {'payment': 'Split', 'payments': [{'method': 'Cash', 'amount': 4000000}, {'method': 'MTN MoMo', 'amount': 5000000}]}));
  x.put('sales', sale('w2', -1000000, more: {'returnOf': 'w1'}));
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1100, 760))]) {
    testWidgets('the weekly summary on a $name: a return is not a sale, a split sale counts under each method', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/weekly', size: size, change: _week);
      await a.until(find.byType(WeekBars));
      final st = a.container.read(settingsProvider).value!, all = await a.rows('sales');
      final w = weeklyStats(all, weekStart(DateTime.now(), -1));
      final sales = all.where((s) => s['status'] != 'refunded' && !truthy(s['returnOf']) && '${s['id']}' != 'w2');
      expect(w.count, lessThanOrEqualTo(sales.length));
      expect(w.payments.fold<double>(0, (t, p) => t + p.$2), closeTo(w.total, .01), reason: 'the methods add up to the sales');
      // it opens on the branch worked at; an administrator can look at all of them
      expect(find.text(st.money(weeklyStats(all, weekStart(DateTime.now(), -1), branch: 'main').total)), findsWidgets);
      expect(find.text(st.money(w.total)), findsNothing);
      await tester.tap(find.byKey(const Key('branch-filter')));
      await a.settle();
      await tester.tap(find.text('All branches').last);
      await a.settle();
      expect(find.text(st.money(w.total)), findsWidgets);
      expect(tester.takeException(), isNull);
      await shot(tester, 'weekly-$name-1');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -700));
      await a.settle(3);
      await shot(tester, 'weekly-$name-2');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
      await a.settle(3);
      final kla = weeklyStats(all, weekStart(DateTime.now(), -1), branch: 'kla');
      expect((kla.count, kla.total, kla.payments.length), (1, 8000000.0, 2));
      await tester.ensureVisible(find.byKey(const Key('week-earlier')));
      await tester.tap(find.byKey(const Key('week-earlier')));
      await a.settle();
      expect(find.text(st.money(weeklyStats(all, weekStart(DateTime.now(), -2)).total)), findsWidgets);
      await a.close();
    });

    testWidgets('the audit log on a $name: every entry, by kind, person and words', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/audit?q=R102', size: size, change: (x) {
        x.audit('Amina Example', 'Refund', 'R102 · UGX 5,000 · wrong item');
        x.audit('Ben Example', 'Unit of issue changed', 'Pretendol: Tablet');
        for (var i = 0; i < 1100; i++) {
          x.audit('Ben Example', 'Price changed', 'Sample $i');
        }
      });
      await a.until(find.text('Amina Example refunded R102, UGX 5,000 · reason: wrong item'));
      expect(find.textContaining('changed a price'), findsNothing, reason: 'opened on one record');
      await tester.enterText(find.descendant(of: find.byType(SearchField), matching: find.byType(TextField)), '');
      await a.settle();
      expect(tester.widget<ListView>(find.byType(ListView).last).childrenDelegate.estimatedChildCount, greaterThan(2200), reason: 'no longer cut at 1,000 (rows and their lines)');
      await tester.tap(find.byKey(const ValueKey('audit-kind-sales')));
      await a.settle();
      expect(find.textContaining('refunded R102'), findsOneWidget);
      expect(find.textContaining('changed a price'), findsNothing);
      expect(tester.takeException(), isNull);
      await shot(tester, 'audit-$name');
      await a.close();
    });
  }

  test('the refresh script for the Google Sheet is the one today\'s app gives', () {
    expect(File('assets/sheets/rxpos-refresh.gs').readAsStringSync(), File('../../src/sheets/rxpos-refresh.gs').readAsStringSync());
  });
}
