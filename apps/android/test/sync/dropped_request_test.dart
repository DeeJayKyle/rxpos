// A slow far mobile line (1.34): one lost request is tried again in 2 seconds and the bar says nothing; Offline shows
// only after a second miss; and the first download fetches six ready-made chunks at a time.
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
import 'package:rxpos/core/sync/sync_engine.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

class _Cloud implements HttpClientAdapter {
  int miss = 0, asked = 0, at = 0, most = 0;
  bool chunks = false;

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    ResponseBody r(Object b, [int s = 200]) => ResponseBody.fromString(jsonEncode(b), s, headers: {'content-type': ['application/json']});
    switch (o.uri.path) {
      case '/api/login':
        return r({'token': 'u.x.y', 'tenant': 't1', 'slug': 'sample-one', 'pharmacy': 'Sample One', 'user': {'id': 'u1', 'name': 'Tia Sample', 'email': 'tia@test.rx', 'role': 'admin'}});
      case '/api/snapshot' when chunks:
        final phase = (o.data as Map)['phase'];
        return r({'epoch': 1, 'chunks': phase == 'core' ? [for (var i = 0; i < 20; i++) {'from': i * 10, 'to': i * 10 + 10}] : const <Object?>[]});
      case '/api/snapshot/chunk' when chunks:
        at++;
        most = at > most ? at : most;
        await Future<void>.delayed(const Duration(milliseconds: 5));
        at--;
        final from = (o.data as Map)['from'] as int;
        return r({'changes': [for (var i = 1; i <= 10; i++) {'v': from + i, 't': 'notes', 'id': 'n${from + i}', 'rec': {'title': 'Page ${from + i}', 'blocks': const <Object?>[]}, 'at': '2026-12-01T00:00:00.000Z'}]});
      case '/api/sync':
        asked++;
        if (miss > 0) {
          miss--;
          throw DioException.connectionError(requestOptions: o, reason: 'dropped');
        }
        return r({'v': 2, 'epoch': 1, 'cursor': chunks ? 200 : 1, 'changes': const <Object?>[], 'more': false, 'tenant': 't1'});
      default:
        return r({'error': 'not here'}, 404);
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  setUp(() => PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.2.0', buildNumber: '5', buildSignature: ''));

  testWidgets('one dropped request: tried again in 2 s, never called Offline; a second miss is', (tester) async {
    final db = AppDatabase(NativeDatabase.memory()), cloud = _Cloud();
    ProviderContainer app({required bool auto}) => ProviderContainer(overrides: [
          appDatabaseProvider.overrideWithValue(db), syncAutomaticallyProvider.overrideWithValue(auto), liveOnProvider.overrideWithValue(false),
          appConfigProvider.overrideWithValue(const AppConfig(cloudUrl: 'http://192.168.1.10:8790')),
        ])..read(dioProvider).httpClientAdapter = cloud;
    await tester.runAsync(() async {
      final c = app(auto: false);
      await c.read(sessionControllerProvider.future);
      expect(await c.read(sessionControllerProvider.notifier).signIn(email: 'tia@test.rx', password: 'made-up-pass'), isA<SignedIn>());
      await Future<void>.delayed(const Duration(milliseconds: 200)); // its lists have read what they were reading, in real time
      c.dispose();
      await Future<void>.delayed(const Duration(milliseconds: 200)); // and closed them
    });
    final c = app(auto: true), said = <SyncState>{};
    await c.read(sessionControllerProvider.future);
    c.listen(syncControllerProvider, (_, s) => said.add(s.state));
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(seconds: 1));
    }
    expect(c.read(syncControllerProvider).state, SyncState.synced);

    said.clear();
    cloud.miss = 1;
    final before = cloud.asked;
    for (var i = 0; i < 60 && cloud.miss > 0; i++) {
      await tester.pump(const Duration(milliseconds: 200));
    }
    final missed = cloud.asked;
    await tester.pump(const Duration(milliseconds: 1800));
    expect(cloud.asked, missed, reason: 'not at once');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump(const Duration(milliseconds: 50));
    expect((missed > before, cloud.asked > missed), (true, true));
    expect(said, isNot(contains(SyncState.offline)));
    expect(c.read(syncControllerProvider).state, SyncState.synced);

    cloud.miss = 2;
    for (var i = 0; i < 60 && cloud.miss > 0; i++) {
      await tester.pump(const Duration(milliseconds: 200));
    }
    await tester.pump(const Duration(milliseconds: 50));
    expect(c.read(syncControllerProvider).state, SyncState.offline);
    c.dispose();
    await tester.pump(const Duration(minutes: 2));
    await db.close();
  });

  test('the first download: twenty chunks, six at a time, every record there', () async {
    final db = AppDatabase(NativeDatabase.memory()), cloud = _Cloud()..chunks = true;
    addTearDown(db.close);
    final dio = Dio(BaseOptions(headers: {'Authorization': 'Bearer u.x.y'}))..httpClientAdapter = cloud;
    await SyncEngine(dio: dio, db: db, cloudUrl: 'http://192.168.1.10:8790').run();
    expect(cloud.most, 6);
    expect((await RecordStore(db).rows('notes')).length, 200);
  });
}
