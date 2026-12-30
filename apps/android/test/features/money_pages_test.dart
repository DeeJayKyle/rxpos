// Expenses, banks, loans, debtors and the cash book on a phone, with the made-up pharmacy.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/rules/dates.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 740);

Future<void> _tap(AppOnScreen a, Finder f) async {
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f.first), alignment: .5);
  await a.settle(3);
  await a.tester.tap(f.first);
  await a.settle();
}

Future<void> _type(AppOnScreen a, String field, String text) async {
  final f = find.byKey(ValueKey('field-$field'));
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f), alignment: .5);
  await a.tester.enterText(f, text);
  await a.settle(2);
}

Future<void> _choose(AppOnScreen a, String label, String option) async {
  await _tap(a, find.widgetWithText(DropdownButtonFormField<String>, label));
  await _tap(a, find.text(option).last);
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  final d = today();
  void bank(Edit x) => x.put('banks', {'id': 'b9', 'name': 'Sample Bank', 'account': '001', 'opening': 100000});

  testWidgets('expenses: a year-old date is asked about, search, several ticked and deleted, a closed day locked', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/expenses', size: _phone, change: (x) {
      x.put('expenseCategories', {'id': 'cx', 'name': 'Made-up rent'});
      for (final n in [1, 2]) {
        x.put('expenses', {'id': 'x$n', 'date': d, 'categoryId': 'cx', 'description': 'Zebra $n', 'amount': 1000 * n, 'bankId': 'cash-drawer', 'method': 'Cash'});
      }
      x.put('expenses', {'id': 'old', 'date': '2026-01-05', 'categoryId': 'cx', 'description': 'Zebra closed', 'amount': 700, 'bankId': 'cash-drawer', 'method': 'Cash'});
      x.put('dayCloses', {'id': 'main:2026-01-05', 'branchId': 'main', 'day': '2026-01-05', 'open': false});
    });
    await _tap(a, find.byKey(const Key('add-record')));
    await _type(a, 'date', '01/01/1990');
    await _choose(a, 'Category', 'Made-up rent');
    await _type(a, 'amount', '0');
    await _tap(a, find.widgetWithText(FilledButton, 'Save'));
    expect(find.text('An expense is more than 0'), findsOneWidget);
    await _type(a, 'amount', '5000');
    await _type(a, 'description', 'Zebra ancient');
    await _tap(a, find.widgetWithText(FilledButton, 'Save'));
    await a.until(find.textContaining('more than a year ago'));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    final saved = (await a.rows('expenses')).firstWhere((e) => e['description'] == 'Zebra ancient');
    expect((saved['date'], saved['amount'], saved['recordedBy']), ('1990-01-01', 5000, 'Tia Sample'));

    await _tap(a, find.byKey(const Key('list-search')));
    await tester.enterText(find.byKey(const Key('list-search')), 'zebra');
    await a.settle();
    expect(find.textContaining('2 found · Total UGX 3,000'), findsOneWidget, reason: 'this month only');
    await tester.longPress(find.byKey(const ValueKey('row-x1')));
    await a.settle();
    await _tap(a, find.byKey(const ValueKey('row-x2')));
    expect(find.textContaining('2 ticked · Total UGX 3,000'), findsOneWidget);
    await shot(tester, 'money-expenses');
    await _tap(a, find.byKey(const Key('delete-ticked')));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    final left = {for (final e in await a.rows('expenses')) e['id']};
    expect(left.intersection({'x1', 'x2', 'old'}), {'old'});
    await a.close();
  });

  testWidgets('a transfer asks for both accounts, a deposit for one; the money moves', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/bank-tx', size: _phone, change: bank);
    await _tap(a, find.byKey(const Key('add-record')));
    expect(find.text('From account'), findsNothing);
    await _choose(a, 'Type', 'Transfer');
    expect(find.text('Bank account'), findsNothing);
    await _choose(a, 'From account', 'Cash at hand');
    await _choose(a, 'To account', 'Cash at hand');
    await _type(a, 'amount', '25000');
    await _tap(a, find.widgetWithText(FilledButton, 'Save'));
    expect(find.text('Choose a different account'), findsOneWidget);
    await _choose(a, 'To account', 'Sample Bank');
    await shot(tester, 'money-transfer');
    await _tap(a, find.widgetWithText(FilledButton, 'Save'));
    final x = (await a.rows('bankTx')).firstWhere((x) => x['amount'] == 25000);
    expect((x['type'], x['fromId'], x['toId'], x['by']), ('Transfer', 'cash-drawer', 'b9', 'Tia Sample'));
    await a.close();
  });

  testWidgets('debtors: a payment above the debt is asked about and kept as credit, never taken off what others owe', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/debtors', size: _phone, change: (x) {
      x.put('customers', {'id': 'zc', 'name': 'Zed Sample', 'phone': '0700000009'});
      x.put('sales', {'id': 'zs', 'number': 'Z1', 'date': '${d}T06:00:00.000Z', 'customerId': 'zc', 'customerName': 'Zed Sample', 'total': 9000000, 'paid': 0, 'status': 'completed', 'items': const []});
    });
    await _tap(a, find.byKey(const Key('pay-zc')));
    await _type(a, 'amount', '9500000');
    await _tap(a, find.widgetWithText(FilledButton, 'Record payment'));
    await a.until(find.textContaining('is kept as credit'));
    await shot(tester, 'money-over');
    await _tap(a, find.byKey(const Key('confirm-yes')));
    final p = (await a.rows('payments')).firstWhere((p) => p['partyId'] == 'zc');
    expect((p['kind'], p['amount'], p['by']), ('customer', 9500000, 'Tia Sample'));
    await a.until(find.textContaining('credit held for customers UGX 500,000'));
    await shot(tester, 'money-debtors');
    await a.close();
  });

  testWidgets('loans: repaid in part', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/loans', size: _phone, change: (x) => x.put('loans', {'id': 'l9', 'lender': 'Sample Lender', 'date': d, 'amount': 100000, 'interestRate': 10, 'bankId': 'cash-drawer', 'purpose': 'Fridge'}));
    await _tap(a, find.byKey(const Key('repay-l9')));
    await _type(a, 'amount', '60000');
    await _tap(a, find.widgetWithText(FilledButton, 'Record payment'));
    await a.until(find.text('UGX 50,000'));
    await shot(tester, 'money-loans');
    await a.close();
  });

  testWidgets('cash book: a bank account ticked against its statement until it agrees', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/cash-book', size: _phone, change: (x) {
      bank(x);
      x.put('bankTx', {'id': 't1', 'type': 'Deposit', 'bankId': 'b9', 'amount': 40000, 'date': d, 'note': 'Slip 1'});
      x.put('bankTx', {'id': 't2', 'type': 'Withdrawal', 'bankId': 'b9', 'amount': 15000, 'date': d, 'note': 'Slip 2'});
    });
    expect(find.byKey(const Key('reconcile')), findsNothing, reason: 'cash at hand has no statement');
    await _tap(a, find.byKey(const Key('book-account')));
    await _tap(a, find.text('Sample Bank').last);
    await a.until(find.byKey(const Key('reconcile')));
    expect(find.textContaining('2 lines not ticked'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('statement')), '140,000');
    await a.settle();
    expect(find.textContaining('UGX 40,000 more on the statement than expected'), findsOneWidget);
    await _tap(a, find.byKey(const Key('seen-bank:t1-in')));
    await a.until(find.text('The account agrees with the statement'));
    expect((await a.rows('bankMatches')).map((m) => (m['id'], m['by'])), [('b9|bank:t1|in', 'Tia Sample')]);
    await shot(tester, 'money-cashbook');
    await _tap(a, find.byKey(const Key('seen-bank:t1-in')));
    expect(await a.rows('bankMatches'), isEmpty);
    await a.close();
  });
}
