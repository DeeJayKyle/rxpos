// Sending with the app closed: only what is waiting, only when it may, and never a new or changed data file.
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/database/vault.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/sync/background_send.dart';
import 'package:rxpos/core/sync/sync_config.dart';

import '../database/vault_test.dart' show FakeKeys;
import 'fake_cloud.dart';

String _pass(Duration left) => 'u.${base64Url.encode(utf8.encode(jsonEncode({'tn': 't-sample', 'exp': DateTime.now().add(left).millisecondsSinceEpoch}))).replaceAll('=', '')}.s';

class _NoNetwork implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<List<int>>? requestStream, Future<void>? cancelFuture) => throw StateError('a request left the phone');
  @override
  void close({bool force = false}) {}
}

void main() {
  late FakeCloud cloud;
  setUp(() {
    cloud = FakeCloud();
    PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.2.0', buildNumber: '5', buildSignature: '');
  });

  ProviderContainer container(AppDatabase db, {String url = 'http://192.168.1.10:8790', List<String>? list}) => ProviderContainer(overrides: [
        appDatabaseProvider.overrideWithValue(db),
        appConfigProvider.overrideWithValue(AppConfig(cloudUrl: url)),
        if (list == null) dioProvider.overrideWithValue(cloud.dio()) else testPharmaciesProvider.overrideWithValue(list),
      ]);

  Future<void> fill(AppDatabase db, {Map<String, Object?> session = const {}, bool synced = true, bool waiting = true}) async {
    Future<void> put(String k, String v) => db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: k, v: v));
    await put('tenant', 't-sample');
    await put('session', jsonEncode({'token': _pass(const Duration(minutes: 10)), 'tenant': 't-sample', 'slug': 'sample-one', 'refresh': 'r1', 'sid': 's1', ...session}));
    await db.delete(db.outbox).go(); // the built-in defaults of a new database
    if (synced) await (await SyncConfig.load(db)).copyWith(lastSync: '2026-12-30T08:00:00.000Z', fullPull: fullPullVersion, till: 1).save(db);
    if (waiting) await RecordStore(db).update((d) => d.put('customers', {'id': 'c1', 'name': 'Test customer'}));
  }

  Future<(int sent, int left)> run({Map<String, Object?> session = const {}, bool synced = true, bool waiting = true, bool signedOut = false}) async {
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    await fill(db, session: session, synced: synced, waiting: waiting);
    if (signedOut) await (db.delete(db.kv)..where((x) => x.k.equals('session'))).go();
    final c = container(db);
    addTearDown(c.dispose);
    return (await sendWaiting(c), (await db.select(db.outbox).get()).length);
  }

  test('what is waiting goes once', () async {
    expect(await run(), (1, 0));
    expect(cloud.requests.where((r) => ((r['changes'] as List?) ?? const []).isNotEmpty), hasLength(1));
  });

  test('no request at all: nothing waiting, signed out, made-up data, a first download, or a sign-in that has ended', () async {
    expect(await run(waiting: false), (0, 0));
    expect(await run(signedOut: true), (0, 1));
    expect(await run(session: {'tenant': 'made-up'}), (0, 1));
    expect(await run(synced: false), (0, 1));
    expect(await run(session: {'token': _pass(const Duration(minutes: -1)), 'refresh': ''}), (0, 1));
    expect(cloud.requests, isEmpty);
  });

  test('no connection: it waits on the phone', () async {
    cloud.failOnRequest = 1;
    expect(await run(), (0, 1));
  });

  test('a pharmacy that is not on this build\'s list: nothing is sent', () async {
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    await fill(db);
    final c = container(db, url: AppConfig.defaultCloud, list: const ['sample-two']);
    addTearDown(c.dispose);
    c.read(dioProvider).httpClientAdapter = _NoNetwork();
    expect(await sendWaiting(c), 0);
    expect(await db.select(db.outbox).get(), hasLength(1));
  });

  test('the data file: opened as it is, never made, never upgraded', () async {
    final dir = Directory.systemTemp.createTempSync('bg');
    addTearDown(() => dir.deleteSync(recursive: true));
    final keys = FakeKeys(), vault = Vault(dir: dir, keys: keys);
    expect(await sendFromFile(vault, container: container), 0);
    expect(dir.listSync(), isEmpty);
    expect(keys.writes, 0);
    final db = AppDatabase(await vault.open());
    await fill(db);
    await db.close();
    expect(await vault.openExisting(schema: AppDatabase.schema + 1), isNull, reason: 'the app was updated and not opened since');
    final right = keys.kept;
    keys.kept = 'f' * 64;
    expect(await vault.openExisting(schema: AppDatabase.schema), isNull);
    keys
      ..kept = right
      ..broken = true;
    expect(await vault.openExisting(schema: AppDatabase.schema), isNull);
    keys.broken = false;
    expect(await sendFromFile(vault, container: container), 1);
    expect(await sendFromFile(vault, container: container), 0);
  });

  test('an open app does the work itself; one that Android closed does not answer', () async {
    expect(await askOpenApp(), isFalse);
    var asked = 0;
    final port = answerBackground(() => asked++);
    expect((await askOpenApp(), asked), (true, 1));
    port.close();
    expect(await askOpenApp(wait: const Duration(milliseconds: 200)), isFalse);
  });
}
