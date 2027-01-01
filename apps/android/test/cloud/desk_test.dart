// The cashier desk between people on different phones, each signed in with their own role, against today's cloud code run
// on this machine (tool/cloud-tests.mjs): the administrator switches it on, the dispenser sends a sale, the cashier is
// paid, the dispenser hands over. Made-up pharmacy only; never the live cloud.
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/features/cashier_desk/application/desk.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';

import 'person.dart';

void main() {
  final skip = base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null;
  late Dio owner;
  late String tenantId, slug;
  late Person admin, dispenser, cashier;
  Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast<String, Object?>();

  setUp(() async {
    if (skip != null) return;
    PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.0.0', buildNumber: '1', buildSignature: '');
    owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    final t = (await own('/tenants', {'name': 'Desk Sample Pharmacy', 'admin': {'name': 'Dora Admin', 'email': 'dora@test.rx', 'password': 'made-up-pass-1'}}))['tenant']! as Map;
    tenantId = '${t['id']}';
    slug = '${t['slug']}';
    for (final (name, role) in const [('Amina', 'dispenser'), ('Ben', 'cashier')]) {
      await own('/tenants/$tenantId/users', {'user': {'name': name, 'email': '${name.toLowerCase()}@test.rx', 'password': 'made-up-pass-1', 'role': role}});
    }
    await own('/tenants/$tenantId/records', {'records': [
      {'t': 'products', 'id': 'h1', 'rec': {'name': 'Amoxa 500mg Caps', 'unit': 'Capsule', 'price': 500, 'cost': 300.5, 'reorder': 0}},
      {'t': 'batches', 'id': 'hb', 'rec': {'productId': 'h1', 'batch': 'H1', 'expiry': '2031-01-31', 'cost': 300.5, 'received': '2026-11-01'}},
      {'t': 'movements', 'id': 'hm', 'rec': {'productId': 'h1', 'batchId': 'hb', 'qty': 20, 'type': 'Opening stock', 'date': '2026-11-01T08:00:00.000Z', 'branchId': 'main', 'user': 'Dora Admin'}},
    ]});
    (admin, dispenser, cashier) = (Person('dora@test.rx'), Person('amina@test.rx'), Person('ben@test.rx'));
    for (final p in [admin, dispenser, cashier]) {
      await p.signIn();
    }
    // the owner ticks it in the Owner console; then the administrator switches it on for the branch, on a phone
    await own('/tenants/$tenantId', {'features': {'catalog': false, 'weather': false, 'promos': false, 'cashierDesk': true}});
    await admin.sync();
    expect((await admin.box.read(pharmacyProvider.future)).features['cashierDesk'], isTrue);
    await admin.store.update((x) async => x.saveSettings(withDesk(await admin.store.settingsRecord(), 'main', on: true, at: x.now)));
    for (final p in [admin, dispenser, cashier]) {
      await p.sync();
      expect(deskOnAt(await p.box.read(pharmacyProvider.future)), isTrue, reason: '${p.email}: the desk is on');
    }
  });

  tearDown(() async {
    if (skip != null) return;
    await own('/tenants/$tenantId/delete', {'confirm': slug});
    for (final p in [admin, dispenser, cashier]) {
      await p.close();
    }
  });

  test('sent by the dispenser, paid by the cashier, handed over by the dispenser', () async {
    await dispenser.ring(5);
    final t = await dispenser.till.sendToCashier();
    await dispenser.sync();
    await cashier.sync();
    final seen = (await cashier.lists()).waiting.single;
    expect((seen['token'], seen['total'], seen['userName']), (t['token'], 2500, 'Amina'));
    await cashier.till.openToken(seen);
    await cashier.sync();
    await dispenser.sync();
    expect(takenBy((await dispenser.lists()).waiting.single, 'someone'), 'Ben');
    await openShift(cashier);
    cashier.till.method(const PaymentMethod(id: 'cash', name: 'Cash', type: 'cash'));
    final sale = await cashier.till.complete();
    expect((rec(sale['desk'])['id'], sale['cashier'], sale['total']), (t['id'], 'Ben', 2500));
    await cashier.sync();
    await dispenser.sync();
    final paid = (await dispenser.lists()).paid.single;
    await dispenser.desk.handOver(paid);
    for (final p in [dispenser, cashier, admin]) {
      await p.sync();
      final l = await p.lists();
      expect((l.waiting.length, l.paid.length, await p.stock()), (0, 0, 15), reason: p.email);
    }
  }, skip: skip);

  test('sent back by the cashier, sent again, then taken back by the dispenser to change', () async {
    await dispenser.ring(4);
    await dispenser.till.sendToCashier();
    await dispenser.sync();
    await cashier.sync();
    await cashier.till.openToken((await cashier.lists()).waiting.single);
    await cashier.till.sendTokenBack('Wants fewer');
    await cashier.sync();
    await dispenser.sync();
    final back = (await dispenser.lists()).returned.single;
    expect((back['returnedBy'], back['returnedWhy']), ('Ben', 'Wants fewer'));
    await dispenser.desk.sendAgain(back);
    await dispenser.sync();
    await cashier.sync();
    expect((await cashier.lists()).waiting, hasLength(1));
    expect(await dispenser.till.takeBack((await dispenser.lists()).waiting.single), isFalse);
    expect(dispenser.box.read(saleControllerProvider(false)).lines.single.qty, 4);
    await dispenser.sync();
    await cashier.sync();
    expect((await cashier.lists()).waiting, isEmpty);
  }, skip: skip);
}
