// The list guard: on the live cloud only the test pharmacies of this build, whatever the app asks. Nothing here reaches
// the network: the wire is replaced, and the test fails if a request gets that far when it should not.
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/live/live_connection.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/network/cloud_picture.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/network/files.dart';
import 'package:rxpos/core/network/test_list.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/offline_secrets.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

String pass(String tenant, [String n = '1']) => 'u.${base64Url.encode(utf8.encode(jsonEncode({'sub': 'u1', 'tn': tenant, 'n': n, 'exp': DateTime.now().millisecondsSinceEpoch + 800000}))).replaceAll('=', '')}.sig';

/// Two pharmacies where one email works, as the live cloud answers.
class _Cloud implements HttpClientAdapter {
  final sent = <(String, Map<String, Object?>)>[];
  final addresses = {'sample-one': 't-one', 'sample-two': 't-two', 'real-pharmacy': 't-real'};
  bool down = false;
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    final j = o.data is Map ? (o.data as Map).cast<String, Object?>() : <String, Object?>{};
    if (down) throw DioException.connectionError(requestOptions: o, reason: 'no network');
    sent.add((o.uri.path, j));
    ResponseBody r(Object b, [int s = 200]) => ResponseBody.fromString(jsonEncode(b), s, headers: {'content-type': ['application/json']});
    switch (o.uri.path) {
      case '/api/login':
        // without an address the email is looked up in every pharmacy and the one where the password fits answers
        final address = j['tenant'] ?? 'real-pharmacy', t = addresses[address];
        if (t == null) return r({'error': 'Wrong email or password'}, 401);
        final slug = addresses.entries.firstWhere((e) => e.value == t).key;
        return r({'token': pass(t), 'refresh': 'r.$t', 'sid': 's-$t', 'tenant': t, 'slug': slug, 'pharmacy': slug, 'user': {'id': 'u1', 'name': 'Tia Sample', 'email': 'tia@test.rx', 'role': 'admin'}});
      case '/api/sync':
        return r({'v': 2, 'epoch': 1, 'cursor': 0, 'changes': const <Object?>[], 'more': false, 'tenant': 't-one'});
      default:
        return r({'ok': true});
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late AppDatabase db;
  late _Cloud cloud;
  setUpAll(() {
    TestWidgetsFlutterBinding.ensureInitialized(); // the phone's own side (calls), which signing out tells
    passwordIterations = 50;
    pinIterations = 50;
  });
  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    cloud = _Cloud();
  });
  tearDown(() => db.close());

  ProviderContainer app(List<String> list) {
    final c = ProviderContainer(overrides: [
      appDatabaseProvider.overrideWithValue(db),
      testPharmaciesProvider.overrideWithValue(list),
      syncAutomaticallyProvider.overrideWithValue(false),
      appConfigProvider.overrideWithValue(const AppConfig(cloudUrl: AppConfig.defaultCloud)),
    ]);
    addTearDown(c.dispose);
    c.read(dioProvider).httpClientAdapter = cloud;
    return c;
  }

  Future<ProviderContainer> signedIn(List<String> list) async {
    final c = app(list);
    await c.read(sessionControllerProvider.future);
    expect(await c.read(sessionControllerProvider.notifier).signIn(email: 'tia@test.rx', password: 'made-up-pass'), isA<SignedIn>());
    return c;
  }

  Iterable<String> paths() => cloud.sent.map((x) => x.$1);

  test('the list: web addresses, however they are written; anything else is left out', () {
    expect(parseTestPharmacies('sample-one, https://rxposug.com/Sample-Two/#/pos ,,rxposug.com/three,bad address,-x-'), ['sample-one', 'sample-two', 'three']);
    expect(parseTestPharmacies(''), isEmpty);
  });

  test('an empty list: no live sign-in at all', () async {
    final c = app(const []);
    expect(c.read(cloudOpenProvider), isFalse);
    expect(await c.read(authRepositoryProvider).signIn(email: 'tia@test.rx', password: 'x', pharmacy: 'sample-one'), isA<SignInFailed>());
    expect(cloud.sent, isEmpty);
  });

  test('no pharmacy, or one not on the list: refused before anything leaves, by the screen\'s code and by the guard', () async {
    final c = app(const ['sample-one', 'sample-two']), repo = c.read(authRepositoryProvider);
    expect(await repo.signIn(email: 'tia@test.rx', password: 'x'), isA<SignInFailed>());
    expect(await repo.signIn(email: 'tia@test.rx', password: 'x', pharmacy: 'real-pharmacy'), isA<SignInFailed>());
    for (final body in [{'email': 'a@b.c', 'password': 'x'}, {'email': 'a@b.c', 'password': 'x', 'tenant': 'real-pharmacy'}, {'email': 'a@b.c', 'password': 'x', 'tenant': ''}]) {
      for (final p in ['/api/login', '/api/password/forgot', '/api/password/reset']) {
        await expectLater(c.read(dioProvider).post<Object?>('${AppConfig.defaultCloud}$p', data: body), throwsA(isA<DioException>()), reason: '$p $body');
      }
    }
    await expectLater(repo.forgotPassword(email: 'tia@test.rx', channel: 'email'), throwsA(anything));
    // a pharmacy sync key
    await expectLater(c.read(dioProvider).post<Object?>('${AppConfig.defaultCloud}/api/sync', data: const {}, options: Options(headers: {'Authorization': 'Bearer some-sync-key'})), throwsA(isA<DioException>()));
    expect(cloud.sent, isEmpty);
    await repo.forgotPassword(email: 'tia@test.rx', pharmacy: 'sample-one', channel: 'email');
    expect(cloud.sent.single.$2['tenant'], 'sample-one');
  });

  test('an email that exists in two pharmacies signs in to the chosen one; with one entry it is already chosen', () async {
    final c = await signedIn(const ['sample-one']);
    expect(cloud.sent.single.$2['tenant'], 'sample-one');
    expect(c.read(sessionControllerProvider).value!.tenant, 't-one');
    final r = await c.read(syncControllerProvider.notifier).runNow();
    expect(r.state, SyncState.synced);
    expect(paths(), contains('/api/sync'));
  });

  test('the cloud answers for another pharmacy: the sign-in is ended and nothing is saved', () async {
    cloud.addresses
      ..clear()
      ..addAll({'other-name': 't-real'});
    final c = app(const ['sample-one']);
    // an old address that the cloud still leads to a pharmacy now called something else
    c.read(dioProvider).httpClientAdapter = _Renamed(cloud);
    final out = await c.read(authRepositoryProvider).signIn(email: 'tia@test.rx', password: 'made-up-pass');
    expect(out, isA<SignInFailed>().having((f) => f.message, 'message', contains('other-name')));
    await pumpEventQueue();
    expect(cloud.sent.last.$1, '/api/token/refresh');
    expect(cloud.sent.last.$2, {'refresh': 'r.t-real', 'end': true});
    expect((await db.select(db.kv).get()).map((r) => r.k).where((k) => ['session', 'link', 'tenant', listedIdsKey].contains(k)), isEmpty);
  });

  test('a changed list: sync, the live line, uploads, pictures and background work all send nothing, and say why', () async {
    await signedIn(const ['sample-one']);
    await RecordStore(db).update((d) => d.put('customers', {'id': 'c1', 'name': 'Test customer'}));
    cloud.sent.clear();
    final c = app(const ['sample-two']);
    expect((await c.read(sessionControllerProvider.future))?.tenant, 't-one', reason: 'the work on this phone stays open');
    await c.read(syncControllerProvider.notifier).runNow();
    final r = await c.read(syncControllerProvider.notifier).runNow();
    expect((r.state, r.pending), (SyncState.needsAttention, 2), reason: 'the client and the sign-in in the audit log');
    expect(r.error, contains('not on this test build'));
    c.listen(liveProvider, (_, _) {});
    await pumpEventQueue();
    await expectLater(uploadFile(c.read(cloudApiProvider), dataUrlBytes('data:x;base64,AAAA'), 'a.jpg'), throwsA(anything));
    await expectLater(c.read(cloudFileProvider)('${AppConfig.defaultCloud}/api/files/t-one/x/a.jpg'), throwsA(isA<StateError>()));
    await expectLater((c.read(pictureProvider)('${AppConfig.defaultCloud}/api/files/t-one/x/a.jpg') as CloudPicture).fetch('${AppConfig.defaultCloud}/api/files/t-one/x/a.jpg'), throwsA(anything));
    expect(cloud.sent, isEmpty);
  });

  test('a restored database: one that holds another pharmacy, or another pharmacy\'s pass, sends nothing', () async {
    final c = await signedIn(const ['sample-one']);
    Future<void> put(String k, Object v) => db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: k, v: v is String ? v : jsonEncode(v)));
    final good = (await c.read(authRepositoryProvider).link())!;
    Future<void> nothingLeaves(String why) async {
      cloud.sent.clear();
      final s = await c.read(syncControllerProvider.notifier).runNow();
      expect(s.state, isNot(SyncState.synced), reason: why);
      expect(cloud.sent, isEmpty, reason: why);
    }

    await put('session', {...good, 'token': pass('t-real')});
    await nothingLeaves('a pass for another pharmacy');
    await put('session', {...good, 'tenant': 't-real'});
    await nothingLeaves('another pharmacy under a listed address');
    await put('session', good);
    await put('tenant', 't-real');
    await nothingLeaves('the records are another pharmacy\'s');
    await put('tenant', 't-one');
    await put(listedIdsKey, {'sample-one': 't-older'});
    await nothingLeaves('the address was another pharmacy\'s when this copy was made');
    await put(listedIdsKey, {'sample-one': 't-one'});
    expect((await c.read(syncControllerProvider.notifier).runNow()).state, SyncState.synced);
  });

  test('files: only this pharmacy\'s', () async {
    final c = await signedIn(const ['sample-one']);
    await c.read(cloudFileProvider)('${AppConfig.defaultCloud}/api/files/t-one/x/a.pdf');
    await expectLater(c.read(cloudFileProvider)('${AppConfig.defaultCloud}/api/files/t-real/x/a.pdf'), throwsA(isA<StateError>()));
  });

  test('one email at two pharmacies on the list: each opens only when picked, and its notes never mix', () async {
    final c = app(['sample-one', 'sample-two']), ctl = c.read(sessionControllerProvider.notifier);
    await c.read(sessionControllerProvider.future);
    const email = 'tia@test.rx', password = 'made-up-pass';
    expect((await ctl.signIn(email: email, password: password) as SignInFailed).message, contains('Choose the test pharmacy'));
    expect(await ctl.signIn(email: email, password: password, pharmacy: 'sample-one'), isA<SignedIn>());
    await c.read(recordStoreProvider).update((d) async => d.put('users', {'id': 'u1', 'name': 'Tia Sample', 'email': email, 'role': 'admin'}));
    await db.delete(db.outbox).go();
    final auth = c.read(authRepositoryProvider);
    expect(await auth.setPin('t-one', 'u1', password: password, pin: '4821'), isNull);
    await c.read(deviceBranchProvider.notifier).set('b-of-one');
    await c.read(deviceValueProvider('pos-favs').notifier).set('["h1"]');
    await c.read(deviceValueProvider(zoomKey).notifier).set('1.15');
    await ctl.signOut();

    expect((await auth.pinUser(email, pharmacy: 'sample-one'))?['id'], 'u1');
    expect(await auth.pinUser(email, pharmacy: 'sample-two'), isNull, reason: 'the PIN belongs to the pharmacy on this phone');
    expect(await ctl.signInWithPin(email, '4821', pharmacy: 'sample-two'), isA<SignInFailed>());
    cloud.down = true;
    expect((await ctl.signIn(email: email, password: password, pharmacy: 'sample-two') as SignInFailed).message, allOf(contains('holds sample-one'), contains('sample-two needs the internet')));
    expect(c.read(sessionControllerProvider).value, isNull);
    expect(((await ctl.signIn(email: email, password: password, pharmacy: 'sample-one')) as SignedIn).session.tenant, 't-one');
    cloud.down = false;
    await ctl.signOut();
    await db.delete(db.outbox).go();

    expect(await ctl.signIn(email: email, password: password, pharmacy: 'sample-two'), isA<ConfirmSwitch>());
    final two = await ctl.signIn(email: email, password: password, pharmacy: 'sample-two', allowSwitch: true);
    expect((two as SignedIn).session.tenant, 't-two');
    expect((await c.read(deviceBranchProvider.future), await c.read(deviceValueProvider('pos-favs').future), await c.read(deviceValueProvider(zoomKey).future)), ('main', null, '1.15'));
    await ctl.signOut();
    await db.delete(db.outbox).go();
    await ctl.signIn(email: email, password: password, pharmacy: 'sample-one', allowSwitch: true);
    expect((await c.read(deviceBranchProvider.future), await c.read(deviceValueProvider('pos-favs').future)), ('b-of-one', '["h1"]'));
    expect(await auth.pharmacyNames(), {'sample-one': 'sample-one', 'sample-two': 'sample-two'});
  });
}

/// A cloud where the chosen address now leads to a pharmacy with another name.
class _Renamed implements HttpClientAdapter {
  _Renamed(this.cloud);
  final _Cloud cloud;
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) {
    if (o.uri.path == '/api/login') o.data = {...(o.data as Map).cast<String, Object?>(), 'tenant': 'other-name'};
    return cloud.fetch(o, null, cancel);
  }

  @override
  void close({bool force = false}) {}

}
