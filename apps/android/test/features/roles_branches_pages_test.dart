// More than one role and where a person works on the staff form, ready-made roles, the changes that were not accepted in
// words, and the cashier desk on a phone: its button on the till and where a cashier starts. Made-up people.
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';
import 'package:rxpos/core/rules/menu.dart';
import 'package:rxpos/core/rules/permissions.dart';
import 'package:rxpos/features/users/presentation/users_screen.dart' show severalRolesProvider;

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 740);

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Future<void> tap(AppOnScreen a, Finder f) async {
    await a.until(f);
    await a.tester.ensureVisible(f);
    await a.tester.pump(const Duration(milliseconds: 400));
    await a.tester.tap(f);
    await a.settle();
  }

  for (final (known, size) in [(true, _phone), (false, _phone), (true, const Size(1280, 900))]) {
    testWidgets('the staff form at ${size.width.toInt()}: ${known ? 'two roles and the branches a person works at' : 'an older cloud: no second role is offered'}', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/users', size: size, overrides: [severalRolesProvider.overrideWith((ref) async => known)], change: (d) {
        d.put('branches', {'id': 'b2', 'name': 'Pretend Road'});
        d.put('users', {'id': 'uz', 'name': 'Aaza Staff', 'username': 'aaza', 'role': 'dispenser', 'branchId': 'main'});
      });
      await a.until(find.byKey(const Key('user-more-uz')));
      await tap(a, find.descendant(of: find.ancestor(of: find.byKey(const Key('user-more-uz')), matching: find.byWidgetPredicate((w) => w is Row || w is Wrap)).first, matching: find.text('Edit')));
      expect(find.text('Works at'), findsOneWidget);
      if (!known) {
        expect(find.text('Also works as'), findsNothing);
        return a.close();
      }
      expect(find.text('Also works as'), findsOneWidget);
      await shot(tester, 'staff-form-${size.width.toInt()}');
      Finder box(String field, String name) => find.descendant(of: find.byKey(ValueKey('field-$field')), matching: find.text(name));
      expect(box('roles', 'Administrator'), findsNothing, reason: 'never an extra role');
      await tap(a, box('roles', 'Pharmacist'));
      await tap(a, box('branchIds', 'Pretend Road'));
      await tap(a, find.widgetWithText(FilledButton, 'Save').last);
      final u = (await a.live(() => a.store.get('users', 'uz')))!;
      expect([u['role'], u['roles'], u['branchIds'], u['branchId']], ['dispenser', ['pharmacist'], ['b2'], 'b2'], reason: 'the home branch is one they work at');
      expect(roleKey(u), 'dispenser+pharmacist');
      expect(find.text('Dispenser and Pharmacist'), findsWidgets);
      await a.close();
    });
  }

  testWidgets('ready-made roles: offered to an administrator, added one by one', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/users', size: _phone);
    await tap(a, find.textContaining('Roles & permissions'));
    await tap(a, find.byKey(const Key('role-idea-storekeeper')));
    await tap(a, find.text('Add role'));
    final r = (await a.live(() => a.store.get('roles', 'storekeeper')))!;
    expect((r['permissions']! as List), allOf(contains('stock.receive'), isNot(contains('pos.sell'))));
    expect(find.byKey(const Key('role-idea-storekeeper')), findsNothing);
    await shot(tester, 'ready-made-roles');
    await a.close();
  });

  testWidgets('changes that were not accepted are listed in words, and cleared by a person', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/sync', size: _phone, change: (d) => d.put('customers', {'id': 'cz', 'name': 'Zed Sample'}));
    final db = a.container.read(appDatabaseProvider);
    await a.live(() => db.into(db.rejectedOps).insert(RejectedOpsCompanion.insert(op: 'o1', t: 'customers', id: 'cz', at: '2026-12-30T09:00:00.000Z')));
    await a.settle();
    final page = find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down).first;
    for (var n = 0; n < 12 && find.byKey(const Key('refused-row')).evaluate().isEmpty; n++) {
      await tester.drag(page, const Offset(0, -500));
      await a.settle(3);
    }
    expect(find.textContaining('Zed Sample'), findsWidgets);
    await shot(tester, 'refused-list');
    await tap(a, find.text('Reviewed: clear the list'));
    await tap(a, find.text('Clear'));
    await a.settle();
    expect(find.byKey(const Key('refused-row')), findsNothing);
    await a.close();
  });

  for (final on in [true, false]) {
    testWidgets('the cashier desk ${on ? 'on' : 'off'}: where a cashier starts', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/customers', size: _phone, can: const {'pos.sell', 'pos.pay', 'shifts', 'customers'}, change: (d) async {
        final st = await a.store.settingsRecord();
        d.saveSettings(on ? withDesk(st, 'main', on: true, at: d.now) : st);
      });
      GoRouter.of(tester.element(find.byType(Scaffold).first)).go('/sign-in');
      await a.settle();
      expect(GoRouter.of(tester.element(find.byType(Scaffold).first)).routerDelegate.currentConfiguration.uri.path, on ? '/cashier' : '/pos');
      await a.close();
    });
  }

  test('the menu of a person with two roles has the pages of both; one role with the whole menu gives it all', () {
    final c = firstPages('cashier', null)!, d = firstPages('dispenser', null)!;
    expect(firstPages('cashier+dispenser', null), {...c, ...d});
    expect(firstPages('cashier+my-own-role', null), isNull);
    expect(firstPages('', null), isNull);
  });
}
