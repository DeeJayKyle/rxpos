// The phone's own connection goes and comes back (flight mode, no signal): Offline is said once and stays until the cloud
// answers, nothing is asked meanwhile, a sale is counted as waiting, and it goes the moment the connection is back. A Wi-Fi
// sign-in page or a proxy's error is no connection either.
import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/live/live_connection.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/speed/slow_net.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

class _Cloud implements HttpClientAdapter {
  bool down = false;
  int asked = 0, got = 0;
  (String, int, String)? instead; // body, status, type

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    ResponseBody r(Object b, [int s = 200]) => ResponseBody.fromString(jsonEncode(b), s, headers: {'content-type': ['application/json']});
    asked++;
    if (down) throw DioException.connectionError(requestOptions: o, reason: 'no network');
    if (instead case final x?) return ResponseBody.fromString(x.$1, x.$2, headers: {'content-type': [x.$3]});
    switch (o.uri.path) {
      case '/api/login':
        return r({'token': 'u.x.y', 'tenant': 't1', 'slug': 'sample-one', 'pharmacy': 'Sample One', 'user': {'id': 'u1', 'name': 'Tia Sample', 'email': 'tia@test.rx', 'role': 'admin'}});
      case '/api/sync':
        got += ((o.data as Map)['changes'] as List).where((c) => (c as Map)['t'] == 'notes').length; // the sign-in's own audit line goes too
        return r({'v': 2, 'epoch': 1, 'cursor': 1, 'changes': const <Object?>[], 'more': false, 'tenant': 't1'});
      default:
        return r({'error': 'not here'}, 404);
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('no network: Offline once, quiet, and everything goes as soon as it is back', (tester) async {
    PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.2.0', buildNumber: '5', buildSignature: '');
    final db = AppDatabase(NativeDatabase.memory()), cloud = _Cloud(), net = StreamController<NetFacts?>.broadcast();
    ProviderContainer app({required bool auto}) => ProviderContainer(overrides: [
          appDatabaseProvider.overrideWithValue(db), syncAutomaticallyProvider.overrideWithValue(auto), liveOnProvider.overrideWithValue(false),
          netFactsProvider.overrideWith((_) => net.stream), appConfigProvider.overrideWithValue(const AppConfig(cloudUrl: 'http://192.168.1.10:8790')),
        ])..read(dioProvider).httpClientAdapter = cloud;
    await tester.runAsync(() async {
      final c = app(auto: false);
      await c.read(sessionControllerProvider.future);
      expect(await c.read(sessionControllerProvider.notifier).signIn(email: 'tia@test.rx', password: 'made-up-pass'), isA<SignedIn>());
      await Future<void>.delayed(const Duration(milliseconds: 200)); // its lists have read what they were reading, in real time
      c.dispose();
      await Future<void>.delayed(const Duration(milliseconds: 200)); // and closed them
    });
    final c = app(auto: true), said = <SyncState>[];
    await c.read(sessionControllerProvider.future);
    c.listen(syncControllerProvider, (was, s) {
      if (was?.state != s.state) said.add(s.state);
    });
    Future<void> wait(int seconds) async {
      for (var i = 0; i < seconds * 5; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
    }

    await wait(8);
    expect(c.read(syncControllerProvider).state, SyncState.synced);

    said.clear();
    cloud.down = true;
    net.add(const NetFacts(type: 'none'));
    await wait(3);
    expect(c.read(syncControllerProvider).state, SyncState.offline);
    final asked = cloud.asked;
    await c.read(recordStoreProvider).update((d) async => d.put('notes', {'id': 'n1', 'title': 'Made offline', 'blocks': const <Object?>[]}));
    await wait(50);
    expect(said, [SyncState.offline], reason: 'it never flickers');
    expect(cloud.asked - asked, lessThan(3), reason: 'no point in asking');
    expect(c.read(syncControllerProvider).pending, 1);

    cloud.down = false;
    net.add(const NetFacts(type: 'wifi'));
    await wait(1);
    expect((c.read(syncControllerProvider).state, c.read(syncControllerProvider).pending, cloud.got), (SyncState.synced, 0, 1));

    for (final x in const [('<html>Sign in to this Wi-Fi</html>', 200, 'text/html'), ('<html>Bad gateway</html>', 502, 'text/html')]) {
      cloud.instead = x;
      await c.read(recordStoreProvider).update((d) async => d.put('notes', {'id': 'n-${x.$2}', 'title': 'Waiting', 'blocks': const <Object?>[]}));
      await wait(30);
      expect((c.read(syncControllerProvider).state, c.read(syncControllerProvider).pending, c.read(syncControllerProvider).rejected), (SyncState.offline, 1, 0), reason: '${x.$2}');
      cloud.instead = null;
      await wait(75);
      expect((c.read(syncControllerProvider).state, c.read(syncControllerProvider).pending), (SyncState.synced, 0), reason: '${x.$2}');
    }
    c.dispose();
    await tester.pump(const Duration(minutes: 2));
    await net.close();
    await db.close();
  });
}
