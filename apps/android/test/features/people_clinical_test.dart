// Clients saved twice, prescriptions and insurers, against today's rules.
import 'package:drift/native.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/features/prescriptions/domain/prescriptions.dart';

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

String _in(int days) => localDate(DateTime.now().add(Duration(days: days)));

Map<String, Object?> _credit(String id, String client, String at, num total, {num paid = 0}) =>
    {'id': id, 'number': 'R-$id', 'customerId': client, 'customerName': client, 'date': '${at}T09:00:00.000Z', 'status': 'completed', 'branchId': 'main', 'total': total, 'paid': paid, 'items': const []};

void _twice(Edit d) {
  d.put('customers', {'id': 'ca', 'name': 'Aaza Pretend', 'phone': '0700900001', 'allergies': 'Penicillin'});
  d.put('customers', {'id': 'cb', 'name': 'Aaza Pretend', 'phone': '+256 700 900001', 'allergies': 'Sulpha', 'address': 'Made-up Road'});
  d.put('sales', _credit('m1', 'ca', _in(-3), 7000));
  d.put('sales', _credit('m2', 'cb', _in(-1), 5000));
  d.put('payments', {'id': 'pay1', 'kind': 'customer', 'partyId': 'ca', 'amount': 2000, 'date': _in(-1)});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  test('a merged client\'s records are read as the kept one\'s and saved with their own client', () async {
    final db = AppDatabase(NativeDatabase.memory()), store = RecordStore(db);
    addTearDown(db.close);
    await store.update(_twice);
    expect((await store.watchWhere('sales', 'customerId', 'cb').first).length, 1);
    await store.update((d) async => d.put('customers', {...(await store.get('customers', 'ca'))!, 'mergedInto': 'cb'}));
    final seen = await store.watchWhere('sales', 'customerId', 'cb').first;
    expect(seen.map((s) => (s['id'], s['customerId'])), unorderedEquals([('m1', 'cb'), ('m2', 'cb')]));
    // a refund made from that list leaves the sale's own client alone
    await store.update((d) => d.put('sales', {...seen.firstWhere((s) => s['id'] == 'm1'), 'status': 'refunded'}));
    final m1 = (await store.get('sales', 'm1'))!;
    expect((m1['status'], m1['customerId']), ('refunded', 'ca'));
    expect((await store.keptRows('payments')).single['partyId'], 'cb');
  });

  test('two devices cannot use the last refill twice', () async {
    final db = AppDatabase(NativeDatabase.memory()), store = RecordStore(db);
    addTearDown(db.close);
    final seen = {'id': 'rx', 'status': 'Dispensed', 'refillsAllowed': 1, 'refillsUsed': 0};
    await store.update((d) => d.put('prescriptions', seen));
    await recordRefill(store, seen, user: 'Tia', patient: 'A');
    await expectLater(recordRefill(store, seen, user: 'Tia', patient: 'A'), throwsA(isA<RefillProblem>()));
    expect((await store.get('prescriptions', 'rx'))!['refillsUsed'], 1);
  });

  testWidgets('clients saved twice are compared, merged and separated again', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/customers', size: _phone, change: _twice);
    await _tap(a, find.byKey(const Key('saved-twice')));
    await a.until(find.text('Same phone'));
    await shot(tester, 'merge-list');
    await _tap(a, find.byKey(const Key('compare-0')));
    await shot(tester, 'merge-compare');
    await _tap(a, find.byKey(const Key('merge')));
    expect(find.textContaining('10,000'), findsWidgets, reason: '7,000 + 5,000 − 2,000 paid');
    await _tap(a, find.byKey(const Key('confirm-yes')));
    await a.until(find.text('Merged before'));
    final kept = (await a.live(() => a.store.get('customers', 'cb')))!, gone = (await a.live(() => a.store.get('customers', 'ca')))!;
    expect((kept['allergies'], kept['address']), ('Sulpha\nPenicillin', 'Made-up Road'));
    expect((gone['mergedInto'], gone['mergedBy']), ('cb', 'Tia Sample'));
    await _tap(a, find.byKey(const Key('separate-ca')));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    await a.until(find.text('Same phone'));
    expect((await a.live(() => a.store.get('customers', 'ca')))!['mergedInto'], '');
    await a.close();
  });

  testWidgets('without the right to approve nothing offers a merge', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/customers', size: _phone, change: _twice, can: {'customers'});
    await a.until(find.text('Aaza Pretend'));
    expect(find.byKey(const Key('saved-twice')), findsNothing);
    await a.close();
  });

  testWidgets('prescriptions: dispense, refill, overdue', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/prescriptions', size: _phone, change: (d) {
      d.put('customers', {'id': 'ca', 'name': 'Aaza Pretend'});
      d.put('prescriptions', {'id': 'r1', 'customerId': 'ca', 'date': _in(3), 'doctor': 'Dr Pretend', 'doctorReg': 'REG-1', 'status': 'Dispensed', 'dispensedOn': _in(-40), 'refillDays': 30, 'refillsAllowed': 2, 'refillsUsed': 0, 'medications': 'Aaquil 1x2'});
      d.put('prescriptions', {'id': 'r2', 'customerId': 'ca', 'date': _in(2), 'doctor': 'Dr Pretend', 'status': 'Pending', 'refillsAllowed': 0, 'medications': 'Aaquor 5ml'});
    });
    await a.until(find.textContaining('overdue', findRichText: true));
    await shot(tester, 'prescriptions');
    await _tap(a, find.descendant(of: find.byKey(const Key('rx-r1')), matching: find.text('Refill')));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    final r = (await a.live(() => a.store.get('prescriptions', 'r1')))!;
    expect((r['refillsUsed'], r['dispensedOn'], r['status']), (1, today(), 'Dispensed'));
    await _tap(a, find.descendant(of: find.byKey(const Key('rx-r2')), matching: find.text('Dispense')));
    expect((await a.live(() => a.store.get('prescriptions', 'r2')))!['status'], 'Dispensed');
    await a.close();
  });

  testWidgets('insurers: what each owes, its sales, and the last scheme stays', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/insurers', size: _phone, change: (d) {
      d.put('insurers', {'id': 'i9', 'name': 'Aapretend Health', 'schemes': [{'id': 'g', 'name': 'Gold', 'copayPct': 10, 'copayFixed': 0, 'limit': 0}]});
      d.put('sales', {..._credit('n1', 'ca', _in(-1), 10000, paid: 1000), 'insurance': {'insurerId': 'i9', 'insurer': 'Aapretend Health', 'schemeId': 'g', 'scheme': 'Gold', 'memberNo': 'M1', 'share': 9000}});
    });
    await a.until(find.text('Aapretend Health'));
    expect(find.textContaining('9,000'), findsWidgets);
    await shot(tester, 'insurers');
    final card = find.ancestor(of: find.text('Aapretend Health'), matching: find.byType(Card));
    await _tap(a, find.descendant(of: card, matching: find.byTooltip('Edit scheme')));
    await _tap(a, find.text('Delete'));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    expect(((await a.live(() => a.store.get('insurers', 'i9')))!['schemes']! as List).length, 1);
    await a.close();
  });
}
