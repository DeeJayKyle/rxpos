// Staff, roles, reminders and client messages, against today's rules.
import 'package:drift/native.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/core/rules/balances.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/core/rules/passwords.dart';
import 'package:rxpos/features/people/domain/balances.dart';
import 'package:rxpos/features/users/domain/users.dart';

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

  test('balances of many clients at once are the same as one by one', () {
    final sales = [
      for (final (id, c, total, paid, status) in [('a', 'c1', 5000, 2000, 'completed'), ('b', 'c1', 900, 900, 'completed'), ('c', 'c2', 700, 0, 'refunded'), ('d', 'c2', 800, 0, 'completed'), ('e', 'c1', -300, 0, 'completed')])
        Sale.fromRecord({'id': id, 'customerId': c, 'date': '2026-12-0${id == 'a' ? 1 : 5}T08:00:00.000Z', 'total': total, 'paid': paid, 'status': status, 'items': const [], if (total < 0) 'returnOf': 'a'}),
    ];
    final payments = [{'kind': 'customer', 'partyId': 'c1', 'amount': 1000, 'date': '2026-12-06'}, {'kind': 'supplier', 'partyId': 'c1', 'amount': 50, 'date': '2026-12-06'}];
    for (final win in [null, BalanceWindow('2026-12-03', {'customer': {'c1': 3000}})]) {
      final all = clientBalances(sales, payments, win: win);
      for (final c in ['c1', 'c2', 'nobody']) {
        expect(all(c), customerBalance(c, sales, payments, win: win), reason: '$c $win');
      }
    }
  });

  test('editing someone keeps a password reset and a switch-off made meanwhile', () async {
    final db = AppDatabase(NativeDatabase.memory()), store = RecordStore(db);
    addTearDown(db.close);
    final seen = await saveUser(store, {'name': 'Ivan Pretend', 'username': 'ivan', 'role': 'cashier'}, password: 'first-pass-1', others: const [], by: 'Tia', roleName: 'Cashier');
    await resetPassword(store, seen, 'second-pass-2', by: 'Tia');
    await setDisabled(store, seen, true, by: 'Tia');
    await saveUser(store, {...seen, 'name': 'Ivan P'}, others: [seen], by: 'Tia', roleName: 'Cashier');
    final now = (await store.get('users', '${seen['id']}'))!;
    expect((now['name'], now['disabled'], verifyPassword(now, 'second-pass-2')), ('Ivan P', true, true));
  });

  testWidgets('a mistake in a new account keeps what was typed; the password is hidden', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/users', size: _phone, change: (d) => d.put('users', {'id': 'uz', 'name': 'Aaza Staff', 'username': 'aaza', 'role': 'cashier'}));
    await _tap(a, find.text('Add user'));
    await tester.enterText(find.byKey(const ValueKey('field-name')), 'Aab Staff');
    await tester.enterText(find.byKey(const ValueKey('field-username')), 'aaza');
    await tester.enterText(find.byKey(const ValueKey('field-password')), ' secret-pass-1 ');
    await _tap(a, find.widgetWithText(DropdownButtonFormField<String>, 'Role'));
    await _tap(a, find.text('Cashier').last);
    expect(tester.widget<EditableText>(find.descendant(of: find.byKey(const ValueKey('field-password')), matching: find.byType(EditableText))).obscureText, isTrue);
    await _tap(a, find.widgetWithText(FilledButton, 'Add user').last);
    await a.until(find.byKey(const ValueKey('field-username')));
    expect(find.text('Aab Staff'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('field-username')), 'aab');
    await _tap(a, find.widgetWithText(FilledButton, 'Add user').last);
    final u = (await a.live(() => a.store.rows('users'))).firstWhere((u) => u['username'] == 'aab');
    expect(verifyPassword(u, ' secret-pass-1 '), isTrue, reason: 'a password is kept exactly as typed');
    expect(u['role'], 'cashier', reason: 'the role chosen before the mistake is kept too');
    await _tap(a, find.byKey(const Key('user-more-uz')));
    await shot(tester, 'users');
    await a.close();
  });

  testWidgets('roles: an administrator changes them, nobody else', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/users', size: _phone, change: (d) => d.put('roles', {'id': 'cashier', 'name': 'Cashier', 'permissions': ['pos.sell', 'finance']}));
    await _tap(a, find.textContaining('Roles & permissions'));
    await shot(tester, 'roles');
    await _tap(a, find.text('Reset to default'));
    final r = (await a.live(() => a.store.get('roles', 'cashier')))!;
    expect((r['permissions']! as List).contains('finance'), isFalse);
    expect((await a.live(() => a.store.rows('audit'))).any((x) => x['action'] == 'Role reset to default'), isTrue);
    await a.close();
  });

  testWidgets('refills due, and when the client was last reminded', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/reminders', size: _phone, change: (d) {
      d.put('customers', {'id': 'ca', 'name': 'Aaza Pretend', 'phone': '0700900001', 'lastReminderAt': '2026-12-01T08:00:00.000Z'});
      d.put('prescriptions', {'id': 'r1', 'customerId': 'ca', 'date': today(), 'status': 'Dispensed', 'refillDays': 2, 'refillsAllowed': 3, 'medications': 'Aaquil 1x2'});
    });
    await a.until(find.textContaining('last reminded 01/12/2026'));
    await shot(tester, 'reminders');
    await a.close();
  });

  testWidgets('client messages', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/messages', size: _phone);
    await a.until(find.byKey(const Key('message-text')));
    await shot(tester, 'messages');
    await a.close();
  });
}
