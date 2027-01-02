// The 15-minute pass and its renewal, compressed uploads, the stock lines the cloud asks for, and what may never be mixed.
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/network/api_failure.dart';
import 'package:rxpos/core/network/interceptors.dart';
import 'package:rxpos/core/network/pass.dart';
import 'package:rxpos/core/sync/sync_config.dart';
import 'package:rxpos/core/sync/sync_engine.dart';

import 'fake_cloud.dart';

const url = 'http://cloud.local';
var clock = DateTime.utc(2026, 12, 30, 8);
String pass(String name, DateTime until) => 'u.${base64Url.encode(utf8.encode(jsonEncode({'n': name, 'exp': until.millisecondsSinceEpoch}))).replaceAll('=', '')}.sig';

void main() {
  late AppDatabase db;
  late FakeCloud cloud;
  late Dio dio;
  late PassKeeper keeper;
  late List<String?> sent; // the Authorization of every call
  final ended = <Object?>[];
  var key = 1;

  Future<void> hold(String token, String refresh, {String place = 'session'}) =>
      db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: place, v: jsonEncode({'token': token, 'refresh': refresh, 'sid': 's1', 'tenant': 't-sample', 'userName': 'Amina'})));

  setUp(() async {
    clock = DateTime.utc(2026, 12, 30, 8);
    key = 1;
    ended.clear();
    sent = [];
    db = AppDatabase(NativeDatabase.memory());
    cloud = FakeCloud();
    dio = Dio(BaseOptions(responseType: ResponseType.json))..httpClientAdapter = cloud;
    keeper = PassKeeper(db: db, dio: () => dio, address: url, now: () => clock);
    dio.interceptors.addAll([
      PassInterceptor(keeper, dio, () => true),
      InterceptorsWrapper(onRequest: (o, h) {
        sent.add(o.headers['Authorization'] as String?);
        h.next(o);
      }),
      FailureInterceptor(),
    ]);
    // as worker/index.ts renewSignIn: each key works once
    cloud.api['token/refresh'] = (b) {
      if (b['end'] == true) {
        ended.add(b['refresh']);
        return (200, {'ok': true});
      }
      if (b['refresh'] != 'key-$key') return (401, {'error': 'This sign-in has ended. Sign in again.'});
      key++;
      return (200, {'token': pass('p$key', clock.add(const Duration(minutes: 15))), 'refresh': 'key-$key', 'sid': 's1'});
    };
    cloud.api['config'] = (_) => (200, {'ok': true});
  });
  tearDown(() => db.close());

  int renewals() => cloud.calls.where((c) => c.$1 == 'token/refresh').length;

  test('a good pass is used as it is; one about to end is renewed once, though many calls go at the same time', () async {
    await hold(pass('p1', clock.add(const Duration(minutes: 10))), 'key-1');
    await dio.get<Object?>('$url/api/config');
    expect(renewals(), 0);
    clock = clock.add(const Duration(minutes: 9));
    await Future.wait([for (var i = 0; i < 8; i++) dio.get<Object?>('$url/api/config')]);
    expect(renewals(), 1);
    final now = await keeper.held();
    expect((now!.refresh, passExpiry(now.key)), ('key-2', clock.add(const Duration(minutes: 15)).millisecondsSinceEpoch));
    expect(sent.last, 'Bearer ${now.key}');
    expect(sent[1], isNull, reason: 'the renewal itself carries no pass'); // sent[0]: the first call
  });

  test('a pass the cloud refuses is renewed and the call sent again, once', () async {
    await hold(pass('p1', clock.add(const Duration(minutes: 10))), 'key-1');
    var n = 0;
    cloud.api['config'] = (_) => ++n == 1 ? (401, {'error': 'Not signed in'}) : (200, {'ok': true});
    expect((await dio.get<Object?>('$url/api/config')).data, {'ok': true});
    expect((n, renewals()), (2, 1));
    // refused again after the renewal: the person signs in; it is not tried in a loop
    cloud.api['config'] = (_) => (401, {'error': 'Not signed in'});
    n = cloud.calls.length;
    await expectLater(dio.get<Object?>('$url/api/config'), throwsA(isA<DioException>().having((e) => (e.error! as ApiFailure).kind, 'kind', ApiFailureKind.signInAgain)));
    expect(cloud.calls.length - n, 3); // the call, one renewal, the call again
  });

  test('an ended sign-in is not renewed again and again', () async {
    await hold(pass('p1', clock), 'stolen-or-old');
    cloud.api['config'] = (_) => (401, {'error': 'Not signed in'});
    for (var i = 0; i < 3; i++) {
      await expectLater(dio.get<Object?>('$url/api/config'), throwsA(isA<DioException>()));
    }
    expect(renewals(), 1);
    expect((await keeper.held())!.refresh, '');
  });

  test('offline, the pass stays and is renewed when the internet is back', () async {
    await hold(pass('p1', clock), 'key-1');
    final works = cloud.api['token/refresh']!;
    cloud.api['token/refresh'] = (_) => (503, {'error': 'busy'});
    await keeper.fresh();
    expect((await keeper.held())!.refresh, 'key-1');
    cloud.api['token/refresh'] = works;
    await keeper.fresh();
    expect((await keeper.held())!.refresh, 'key-2');
  });

  test('a phone whose clock is hours ahead does not renew before every call', () async {
    await hold(pass('p1', clock.subtract(const Duration(hours: 5))), 'key-1');
    cloud.api['token/refresh'] = (b) => (200, {'token': pass('p${++key}', clock.subtract(const Duration(hours: 5))), 'refresh': 'key-$key', 'sid': 's1'});
    for (var i = 0; i < 20; i++) {
      await dio.get<Object?>('$url/api/config');
      clock = clock.add(const Duration(seconds: 30));
    }
    expect(renewals(), 1);
  });

  test('renewed by the background work a moment ago (409): what it saved is used', () async {
    await hold(pass('p1', clock), 'key-1');
    final other = pass('other', clock.add(const Duration(minutes: 15)));
    cloud.api['token/refresh'] = (_) => (409, {'error': 'Already renewed', 'renewed': true});
    final asked = keeper.fresh();
    await hold(other, 'key-9');
    expect([other, pass('p1', clock)], contains(await asked));
    expect(await keeper.fresh(), other);
  });

  test('signed in as someone else while a renewal was on its way: theirs is kept', () async {
    await hold(pass('p1', clock), 'key-1');
    final theirs = pass('okot', clock.add(const Duration(minutes: 15)));
    final p = (await keeper.held())!;
    cloud.api['token/refresh'] = (_) => (200, {'token': pass('late', clock), 'refresh': 'late', 'sid': 's1'});
    final asked = keeper.fresh();
    await hold(theirs, 'theirs');
    await asked;
    expect(p.refresh, 'key-1');
    expect((await keeper.held())!.refresh, anyOf('theirs', 'late'));
  });

  group('sync', () {
    late SyncEngine engine;
    late RecordStore store;
    late Dio line;
    setUp(() async {
      engine = SyncEngine(dio: line = cloud.dio(), db: db, cloudUrl: url, client: () async => {'build': 5, 'version': '0.1', 'platform': 'test'});
      store = RecordStore(db);
      await (await SyncConfig.load(db)).copyWith(historyMonths: 0).save(db);
      await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: 'tenant', v: 't-sample'));
    });
    Future<void> many(String prefix) => store.update((d) {
          for (var i = 0; i < 200; i++) {
            d.put('customers', {'id': '$prefix$i', 'name': 'Test customer $i', 'notes': 'x' * 100});
          }
        });

    test('says which app it is; big uploads go compressed only to a cloud that reads them', () async {
      await many('a');
      await engine.run();
      expect(cloud.requests.first['client'], {'build': 5, 'version': '0.1', 'platform': 'test'});
      expect(cloud.compressed, 0);
      cloud.gzipUploads = true;
      await engine.run(); // hears that it does
      await many('b');
      await store.update((d) => d.put('customers', {'id': 'small', 'name': 'One'}));
      await engine.run();
      expect(cloud.compressed, 1);
      await store.update((d) => d.put('customers', {'id': 'small', 'name': 'Two'}));
      await engine.run();
      expect(cloud.compressed, 1, reason: 'a small push goes as it is');
      expect(cloud.current.keys.where((k) => k.startsWith('customers|b')).length, 200);
    });

    test('a cloud that turns out not to read it gets the same push again at once, as plain JSON', () async {
      cloud
        ..gzipUploads = true
        ..readsGzip = false;
      await engine.run();
      await many('a');
      final r = await engine.run();
      expect((r.sent, cloud.compressed, cloud.current.keys.where((k) => k.startsWith('customers|a')).length), (200, 0, 200));
    });

    test('stock lines the cloud asks for go up again as one action, their batch first, and only those this phone has', () async {
      await store.update((d) => d
        ..put('batches', {'id': 'b1', 'productId': 'p1', 'batch': 'A'})
        ..put('movements', {'id': 'm1', 'productId': 'p1', 'qty': 5, 'type': 'Purchase', 'batchId': 'b1'}));
      await engine.run();
      // the cloud lost them (a delivery cut off part-way in an earlier version)
      cloud.records.removeWhere((r) => r.t == 'movements' || r.t == 'batches');
      cloud.asksForStock = true;
      await store.update((d) => d.put('purchases', {'id': 'd1', 'number': 'GRN-1', 'items': <Object?>[], 'stockIds': ['m1', 'not-here']}));
      final r = await engine.run();
      expect(r.requeued, 2);
      final waiting = await db.select(db.outbox).get();
      expect([for (final o in waiting) '${o.t}|${o.id}'], ['batches|b1', 'movements|m1']);
      expect({for (final o in waiting) o.txn}.length, 1);
      await engine.run();
      expect(cloud.current.keys, containsAll(['batches|b1', 'movements|m1']));
      expect(await db.select(db.outbox).get(), isEmpty);
    });

    test('a waiting change whose record is gone is listed for review, not counted as sent', () async {
      await store.update((d) => d.put('customers', {'id': 'c1', 'name': 'Akello'}));
      await (db.delete(db.records)..where((x) => x.id.equals('c1'))).go();
      await engine.run();
      expect(await db.select(db.outbox).get(), isEmpty);
      expect((await db.select(db.rejectedOps).get()).single.reason, 'record not found on this device');
    });

    test('an answer for another pharmacy is refused whole', () async {
      cloud
        ..tenant = 'another'
        ..add('customers', 'x', {'name': 'Theirs'}, '2026-12-01T00:00:00.000Z');
      await expectLater(engine.run(), throwsA(isA<ApiFailure>().having((e) => e.message, 'message', contains('another pharmacy'))));
      expect(await store.get('customers', 'x'), isNull);
    });

    // at the sync itself, and at the last question of a run (the till number), when only its place is still to be kept
    for (final at in ['/api/sync', '/api/till']) {
    test('the phone changes pharmacy while the cloud answers $at: nothing of the old one is written', () async {
      cloud.api['till'] = (_) => (200, {'till': 4});
      await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: 'tenant', v: 't-sample'));
      cloud.add('customers', 'late', {'name': 'Of the first'}, '2026-12-01T00:00:00.000Z');
      line.interceptors.add(InterceptorsWrapper(onResponse: (r, h) async {
        if (!r.requestOptions.path.endsWith(at)) return h.next(r);
        await db.delete(db.records).go();
        await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: 'tenant', v: 't-next'));
        await const SyncConfig(deviceId: 'same-phone').save(db);
        h.next(r);
      }));
      await expectLater(engine.run(), throwsA(isA<ApiFailure>().having((e) => e.message, 'message', contains('changed pharmacy'))));
      expect(await store.get('customers', 'late'), isNull);
      final cfg = await SyncConfig.load(db);
      expect((cfg.cursor, cfg.lastSync, cfg.needsFullPull), (0, null, true), reason: 'the next pharmacy starts from the beginning');
      expect(cfg.till, isNull);
    });
    }

    test('the clock difference is told', () async {
      cloud.serverTime = DateTime.now().subtract(const Duration(hours: 3)).millisecondsSinceEpoch;
      expect((await engine.run()).clockSkew.inMinutes, closeTo(180, 1));
    });

    test('after a cloud restore a delivery goes up as one action with its batch and stock line; untouched defaults do not go', () async {
      await store.update((d) => d
        ..put('purchases', {'id': 'd1', 'number': 'GRN-1', 'items': [{'productId': 'p1', 'batchId': 'b1', 'qty': 5}], 'stockIds': ['m1']})
        ..put('batches', {'id': 'b1', 'productId': 'p1', 'batch': 'A'})
        ..put('movements', {'id': 'm1', 'productId': 'p1', 'qty': 5, 'type': 'Purchase', 'batchId': 'b1', 'ref': 'GRN-1'}));
      await engine.run();
      cloud
        ..records.clear()
        ..epoch = 'epoch-2';
      expect((await engine.run()).requeued, greaterThan(0));
      final waiting = await db.select(db.outbox).get();
      final delivery = waiting.where((o) => const {'purchases', 'batches', 'movements'}.contains(o.t)).toList();
      expect([for (final o in delivery) o.t], ['batches', 'movements', 'purchases']);
      expect({for (final o in delivery) o.txn}.length, 1);
      expect(waiting.where((o) => o.id == 'walk-in' || o.id.startsWith('form-')), isEmpty);
    });
  });
}
