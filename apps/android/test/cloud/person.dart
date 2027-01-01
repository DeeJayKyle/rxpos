// One person's app, without its screens, signed in to the local cloud (tool/local-cloud.mjs) with their own role.
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/shift.dart';
import 'package:rxpos/core/live/live_connection.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/cashier_desk/application/desk.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

final base = Platform.environment['RXPOS_CLOUD'], ownerKey = Platform.environment['RXPOS_OWNER_KEY'];

/// The app of one person, without its screens
class Person {
  Person(this.email) {
    box = ProviderContainer(overrides: [
      appDatabaseProvider.overrideWithValue(db), syncAutomaticallyProvider.overrideWithValue(false), liveOnProvider.overrideWithValue(false),
      appConfigProvider.overrideWithValue(AppConfig(cloudUrl: base!)), catalogProvider.overrideWith((_) async => const []),
    ]);
  }
  final String email;
  final db = AppDatabase(NativeDatabase.memory());
  late final ProviderContainer box;
  RecordStore get store => box.read(recordStoreProvider);
  DeskActions get desk => box.read(deskActionsProvider);
  SaleController get till => box.read(saleControllerProvider(false).notifier);

  Future<void> signIn() async {
    await box.read(sessionControllerProvider.future);
    expect(await box.read(sessionControllerProvider.notifier).signIn(email: email, password: 'made-up-pass-1'), isA<SignedIn>());
    box.listen(pharmacyProvider, (_, _) {});
    box.listen(saleControllerProvider(false), (_, _) {});
    await sync();
  }

  Future<void> sync() async {
    for (var i = 0; i < 3; i++) {
      final s = await box.read(syncControllerProvider.notifier).runNow();
      expect((s.state, s.error), (SyncState.synced, null));
    }
    expect([for (final r in await db.select(db.rejectedOps).get()) '${r.t} ${r.reason}'], isEmpty, reason: '$email: nothing refused');
    await Future<void>.delayed(const Duration(milliseconds: 200)); // the lists take it up
  }

  Future<DeskLists> lists() async => (await desk.now()).lists;
  Future<void> ring(double qty) async {
    final d = await till.tillData();
    await till.add(d.byId['h1']!);
    till.count('h1', qty);
  }

  Future<double> stock() async => (await box.read(pharmacyProvider.future)).stockOf('h1');
  Future<void> close() async {
    box.dispose();
    await db.close();
  }
}

Future<void> openShift(Person p) async {
  final s = p.box.read(sessionControllerProvider).value!, b = await p.box.read(deviceBranchProvider.future);
  await p.store.update((d) => d.put('shifts', {'id': 'sh-${s.userId}', 'userId': s.userId, 'user': s.userName, 'branchId': b, 'openedAt': d.now, 'float': 1000, 'status': 'open'}));
  expect(Shift.fromRecord((await p.store.rows('shifts')).single).userId, s.userId);
}
