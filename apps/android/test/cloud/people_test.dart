// A person's role, their rights and their look, changed on one phone and there on another without signing in again,
// against today's cloud code run on this machine (tool/cloud-tests.mjs). Made-up pharmacy only; never the live cloud.
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:rxpos/core/rules/permissions.dart';
import 'package:rxpos/core/theme/look_host.dart';
import 'package:rxpos/core/theme/theme_choice.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';

import 'person.dart';

void main() {
  final skip = base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null;
  late Dio owner;
  late String tenantId, slug;
  late Person admin, staff;
  Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast<String, Object?>();
  Set<String> can(Person p) => p.box.read(permissionsProvider).value ?? const {};
  Future<Map<String, Object?>> ben(Person p) async => (await p.store.rows('users')).firstWhere((u) => u['name'] == 'Ben');

  setUp(() async {
    if (skip != null) return;
    PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.0.0', buildNumber: '1', buildSignature: '');
    owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    final t = (await own('/tenants', {'name': 'People Sample Pharmacy', 'admin': {'name': 'Dora Admin', 'email': 'dora@test.rx', 'password': 'made-up-pass-1'}}))['tenant']! as Map;
    tenantId = '${t['id']}';
    slug = '${t['slug']}';
    await own('/tenants/$tenantId/users', {'user': {'name': 'Ben', 'email': 'ben@test.rx', 'password': 'made-up-pass-1', 'role': 'cashier'}});
    await own('/tenants/$tenantId/records', {'records': [{'t': 'expenses', 'id': 'e1', 'rec': {'date': '2026-11-01', 'category': 'Rent', 'amount': 5000, 'branchId': 'main'}}]});
    (admin, staff) = (Person('dora@test.rx'), Person('ben@test.rx'));
    for (final p in [admin, staff]) {
      await p.signIn();
      p.box.listen(permissionsProvider, (_, _) {});
      p.box.listen(signInLookProvider, (_, _) {});
    }
    await Future<void>.delayed(const Duration(milliseconds: 200));
  });

  tearDown(() async {
    if (skip != null) return;
    await own('/tenants/$tenantId/delete', {'confirm': slug});
    for (final p in [admin, staff]) {
      await p.close();
    }
  });

  test('a right given to a role, a new role, and a role taken back count at once on the other phone', () async {
    expect((staff.box.read(sessionControllerProvider).value!.role, can(staff).contains('finance')), ('cashier', false));
    final cashier = defaultRoles.firstWhere((r) => r.id == 'cashier');
    await admin.store.update((d) async => d.put('roles', {'id': 'cashier', 'name': 'Cashier', 'permissions': [...cashier.permissions, 'finance'], 'permsVersion': 2}));
    await admin.sync();
    await staff.sync();
    expect(can(staff).contains('finance'), isTrue, reason: 'the role, changed');
    expect((await staff.store.rows('expenses')).length, 1, reason: 'and what it may now see has come');

    await admin.store.update((d) async => d.put('users', {...await ben(admin), 'role': 'manager'}));
    await admin.sync();
    await staff.sync();
    expect(staff.box.read(sessionControllerProvider).value!.role, 'manager');
    expect(can(staff), containsAll(defaultRoles.firstWhere((r) => r.id == 'manager').permissions));
    expect((await staff.box.read(authRepositoryProvider).restore())!.role, 'manager', reason: 'and after the app is opened again');

    await admin.store.update((d) async => d.put('users', {...await ben(admin), 'role': 'cashier'}));
    await admin.sync();
    await staff.sync();
    expect(can(staff).contains('users.manage'), isFalse);
  }, skip: skip);

  test('Keep my look: kept by a cashier on one phone, it is on the next they sign in to, and a later choice follows', () async {
    Future<String> theme(Person p) async => (await p.box.read(lookProvider.future)).theme;
    await staff.box.read(lookProvider.notifier).pick('pro');
    await staff.store.update((d) async => d.put('users', {...await ben(staff), 'look': keptLook('pro')}));
    await staff.sync();
    final other = Person('ben@test.rx');
    await other.signIn();
    other.box.listen(signInLookProvider, (_, _) {});
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(await theme(other), 'pro');
    await other.box.read(lookProvider.notifier).pick('navy-teal');
    await Future<void>.delayed(const Duration(milliseconds: 1900));
    await other.sync();
    await staff.sync();
    expect(await theme(staff), 'pro', reason: 'not in the middle of work');
    staff.box.invalidate(signInLookProvider); // the next sign-in
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(await theme(staff), 'navy-teal');
    await other.close();
  }, skip: skip);
}
