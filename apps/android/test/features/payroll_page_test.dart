// Payroll & HR, the drug quiz and drug information on a phone, with the made-up pharmacy.
import 'package:drift/native.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/features/drug_info/presentation/drug_info_screen.dart';
import 'package:rxpos/features/payroll/domain/payroll.dart';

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

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  final month = today().substring(0, 7);
  void staff(Edit d) {
    d.put('employees', {'id': 'e1', 'name': 'Ann Sample', 'jobTitle': 'Dispenser', 'basicSalary': 600000, 'allowances': 50000, 'overtimeRate': 5000, 'active': true, 'paye': true, 'nssf': true});
    d.put('employees', {'id': 'e2', 'name': 'Ben Pretend', 'jobTitle': 'Cleaner', 'basicSalary': 0, 'allowances': 0, 'overtimeRate': 0, 'active': true, 'paye': false, 'nssf': true});
    d.put('employees', {'id': 'e3', 'name': 'Cara Former', 'basicSalary': 400000, 'active': false});
    d.put('attendance', {'id': 'e2-${today()}', 'employeeId': 'e2', 'date': today(), 'status': 'sick', 'overtimeHours': 0, 'note': '', 'by': 'Tia Sample'});
    d.put('payrolls', {'id': 'r0', 'month': '2026-01', 'status': 'paid', 'paidOn': '2026-01-31', 'lines': const []});
    d.put('salaryAdvances', {'id': 'a0', 'employeeId': 'e1', 'date': '2026-01-10', 'amount': 20000, 'note': '', 'payrollId': 'r0'});
    d.put('salaryAdvances', {'id': 'a1', 'employeeId': 'e1', 'date': today(), 'amount': 40000, 'note': 'School fees'});
  }

  test('a payroll paid on another device is not paid or recalculated again', () async {
    final db = AppDatabase(NativeDatabase.memory()), store = RecordStore(db);
    addTearDown(db.close);
    final ann = Employee(const {'id': 'e1', 'name': 'Ann Sample', 'basicSalary': 600000});
    final run = await draftPayroll(store, month: '2026-11', staff: [ann], attendance: const [], advances: const [], by: 'Tia');
    // whole amounts are whole numbers in the record, as today's app writes them
    expect(((run['lines'] as List).single as Map)['net'], isA<int>());
    Future<Object?> pay() => payPayroll(store, run, by: 'Tia', date: '2026-11-30', bankId: 'cash-drawer', method: 'Cash', categories: const [], advances: const []);
    await pay();
    await expectLater(pay(), throwsA(isA<StoreRefused>()));
    await expectLater(draftPayroll(store, month: '2026-11', staff: [ann], attendance: const [], advances: const [], by: 'Tia', replacing: run), throwsA(isA<StoreRefused>()));
    expect((await store.rows('expenses')).length, 2);
    expect((await store.rows('audit')).map((a) => a['details']), contains('2026-11: net 488000, PAYE & NSSF 172000'));
  });

  testWidgets('payroll: the staff list, everyone else present, an advance and the month paid', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/payroll', size: _phone, change: staff);
    await a.until(find.text('Ann Sample'));
    expect(find.text('Not set'), findsOneWidget);
    expect(find.text('Cara Former · left'), findsOneWidget);
    await shot(tester, 'payroll-staff');

    await _tap(a, find.byKey(const Key('payroll-tab-attendance')));
    await _tap(a, find.text('Everyone else present'));
    final att = {for (final x in await a.rows('attendance')) x['employeeId']: x['status']};
    expect((att['e1'], att['e2'], att.containsKey('e3')), ('present', 'sick', false));
    await shot(tester, 'payroll-attendance');

    await _tap(a, find.byKey(const Key('payroll-tab-advances')));
    await a.until(find.text('Taken back in January 2026'));
    expect(find.text('Not yet'), findsOneWidget);
    await shot(tester, 'payroll-advances');

    await _tap(a, find.byKey(const Key('payroll-tab-runs')));
    await _tap(a, find.byKey(const Key('prepare-payroll')));
    await _tap(a, find.widgetWithText(FilledButton, 'Prepare'));
    await _tap(a, find.byKey(const Key('pay-payroll')));
    await a.until(find.textContaining('the advances are marked taken back'));
    await shot(tester, 'payroll-pay');
    await _tap(a, find.widgetWithText(FilledButton, 'Mark as paid').last);
    await a.settle();
    // 650,000 gross: PAYE 25,000 + 30% of 240,000 = 97,000; NSSF 32,500; advance 40,000; net 480,500
    final amounts = (await a.rows('expenses')).where((e) => '${e['description']}'.endsWith(month) || '${e['description']}'.contains('Salaries $month')).map((e) => e['amount']).toSet();
    expect(amounts, {480500, 97000 + 32500 + 65000});
    expect((await a.rows('salaryAdvances')).firstWhere((x) => x['id'] == 'a1')['payrollId'], isNotNull);
    await shot(tester, 'payroll-paid');
    await a.close();
  });

  testWidgets('the drug quiz offline: eight questions, then the score on the team board', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/quiz', size: _phone);
    await _tap(a, find.byKey(const Key('quiz-offline')));
    await shot(tester, 'quiz');
    for (var i = 0; i < 8; i++) {
      await _tap(a, find.byKey(const Key('quiz-opt-0')));
      await _tap(a, find.byKey(const Key('quiz-next')));
    }
    await a.until(find.text('Answers'));
    final r = (await a.rows('quizResults')).last;
    expect((r['total'], r['source'], r['userName']), (8, 'Your medicine list', 'Tia Sample'));
    await a.close();
  });

  testWidgets('drug information: found, and saved for offline use', (tester) async {
    final a = AppOnScreen(tester);
    var calls = 0;
    await a.open('/drug-info', size: _phone, overrides: [
      drugFetchProvider.overrideWithValue((url, timeout) async {
        calls++;
        return (200, {
          'results': [
            {'indications_and_usage': ['For made-up infections.'], 'dosage_and_administration': ['One capsule three times a day.'], 'openfda': {'generic_name': ['AMOXICILLIN']}},
          ],
        });
      }),
    ]);
    await a.until(find.byKey(const Key('drug-search')));
    await tester.enterText(find.byKey(const Key('drug-search')), 'amoxicillin');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await a.until(find.text('One capsule three times a day.'));
    expect(find.text('For made-up infections.'), findsOneWidget);
    await shot(tester, 'drug-info');
    await _tap(a, find.text('New search'));
    await tester.enterText(find.byKey(const Key('drug-search')), 'amoxicillin');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await a.until(find.text('One capsule three times a day.'));
    expect(calls, 1);
    await a.close();
  });
}
