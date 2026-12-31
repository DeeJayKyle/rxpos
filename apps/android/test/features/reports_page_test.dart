// Every report on a phone and a tablet with the made-up pharmacy: each opens, fits, and agrees with the others.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/presentation/widgets.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/features/finance/domain/ledger.dart';
import 'package:rxpos/features/reports/presentation/report_pages.dart';
import 'package:rxpos/features/reports/presentation/report_table.dart';
import 'package:rxpos/features/reports/presentation/reports_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

Future<void> _tap(AppOnScreen a, Finder f) async {
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f.first), alignment: .3);
  await a.settle(3);
  await a.tester.tap(f.first);
  await a.settle();
}

Future<void> _group(AppOnScreen a, String label) => _tap(a, find.descendant(of: find.byKey(const Key('report-groups')), matching: find.text(label)));

/// The amount beside a statement's line
String _line(AppOnScreen a, String label) =>
    a.tester.widgetList<StatementLines>(find.byType(StatementLines)).expand((s) => s.lines).firstWhere((l) => l.$1 == label).$2;

void _records(Edit x) {
  final now = DateTime.now().toUtc().toIso8601String();
  x.put('branches', {'id': 'main', 'name': 'Main branch'});
  x.put('branches', {'id': 'kla', 'name': 'Sample Hill'});
  x.put('movements', {'id': 'loss1', 'productId': 'mu-p1', 'type': 'Adjustment', 'reason': 'damaged', 'note': 'Fell off the shelf', 'qty': -3, 'date': now, 'user': 'Ivan Pretend', 'approvedBy': 'Tia Sample'});
  x.put('loans', {'id': 'l9', 'lender': 'Pretend Sacco', 'amount': 300000, 'interestRate': 10, 'date': today(), 'bankId': 'cash-drawer'});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1100, 760))]) {
    testWidgets('all seventeen reports open and fit on a $name', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/reports', size: size, change: _records);
      for (final (group, label, views) in reportGroups) {
        if (group != 'sales') await _group(a, label);
        for (final (k, _, title) in views) {
          await _tap(a, find.byKey(Key('report-$k')));
          expect(find.textContaining(title, findRichText: true), findsWidgets, reason: title);
          expect(tester.takeException(), isNull, reason: k);
          await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
          await a.settle(3);
          final from = find.byKey(const Key('report-scope'));
          if (from.evaluate().isNotEmpty) await Scrollable.ensureVisible(tester.element(from));
          await a.settle(3);
          await shot(tester, 'report-$name-$k');
        }
      }
      await a.close();
    });
  }

  testWidgets('the figures agree: income with profit, balance sheet with the accounts, cash flow with the ledger; losses say why', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reports', size: const Size(1100, 900), change: _records);
    final st = a.container.read(settingsProvider).value!, month = '${today().substring(0, 7)}-01';
    final sales = [for (final s in await a.rows('sales')) if (s['status'] != 'refunded' && dayOf('${s['date']}').compareTo(month) >= 0) s];
    final net = sales.fold<double>(0, (n, s) => n + num0(s['total']) - num0(s['tax']));
    final cost = sales.fold<double>(0, (n, s) => n + recs(s['items']).fold(0, (m, i) => m + num0(i['cost']) * num0(i['qty'])));
    await _group(a, 'Money');
    await _tap(a, find.byKey(const Key('report-income')));
    expect((_line(a, 'Sales (excluding tax)'), _line(a, 'Gross profit')), (st.money(net), st.money(net - cost)));

    final tables = {for (final t in ['banks', 'sales', 'purchases', 'supplierReturns', 'expenses', 'payments', 'loans', 'bankTx', 'cashMoves']) t: await a.rows(t)};
    final cash = accountBalances(tables).values.fold<double>(0, (n, v) => n + v);
    await _tap(a, find.byKey(const Key('report-balance')));
    await a.until(find.byType(StatementLines));
    expect((_line(a, 'Cash and bank'), _line(a, 'Loans still to repay')), (st.money(cash), st.money(330000)));
    expect(find.text('Pretend Sacco'), findsOneWidget);
    await _tap(a, find.byKey(const Key('report-cashflow')));
    await a.until(find.byType(StatementLines));
    expect((_line(a, 'Loans received'), _line(a, 'Cash and bank at the end')), (st.money(300000), cash < 0 ? '(${st.money(-cash)})' : st.money(cash)));

    await _group(a, 'Stock');
    await _tap(a, find.byKey(const Key('report-losses')));
    await a.until(find.text('Fell off the shelf'));
    expect(find.text('Damaged or broken'), findsNWidgets(2), reason: 'by reason, and on its row');
    final sheet = tester.widget<ReportTable<Object?>>(find.byWidgetPredicate((w) => w is ReportTable)).data.csv();
    expect((sheet.single['why'], sheet.single['qty'], sheet.single['approvedBy']), ('Damaged or broken: Fell off the shelf', -3, 'Tia Sample'));
    await a.close();
  });
}
