// The smaller requests of the app, one by one, against today's cloud code run on this machine (tool/cloud-tests.mjs):
// each is sent the way the app sends it, and its reply holds what the app reads. A made-up pharmacy; never the live cloud.
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/network/pass.dart';
import 'package:rxpos/core/network/files.dart';
import 'package:rxpos/core/network/interceptors.dart';
import 'package:rxpos/core/rules/js.dart' show recs;
import 'package:rxpos/core/sync/sync_engine.dart';
import 'package:rxpos/features/users/domain/users.dart';
import 'package:rxpos/features/auth/data/auth_repository.dart';
import 'package:rxpos/features/auth/domain/session.dart';

final base = Platform.environment['RXPOS_CLOUD'], ownerKey = Platform.environment['RXPOS_OWNER_KEY'];
const boss = 'routes-boss@test.rx', seller = 'routes-seller@test.rx', password = 'routes-pass-1234';

void main() {
  final skip = base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null;
  late AppDatabase db;
  late Session me;
  late CloudApi api, theirs;
  late String tenant;
  late Map<String, Object?> staff;
  final owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
  Future<Map<String, Object?>> own(String path, Map<String, Object?> body) async => ((await owner.post<Object?>(path, data: body)).data as Map).cast<String, Object?>();
  CloudApi as(String token) => CloudApi(Dio(BaseOptions(headers: {'Authorization': 'Bearer $token'}))..interceptors.add(FailureInterceptor()), base!);
  Future<Map<String, Object?>> signIn(String email) async =>
      ((await Dio().post<Object?>('$base/api/login', data: {'email': email, 'password': password, 'session': sessionVersion})).data as Map).cast<String, Object?>();

  setUpAll(() async {
    if (skip != null) return;
    final made = (await own('/tenants', {'name': 'Routes Pharmacy', 'admin': {'name': 'Rita Boss', 'email': boss, 'password': password}}))['tenant']! as Map;
    tenant = '${made['id']}';
    await own('/tenants/$tenant/records', {'records': [
      {'t': 'settings', 'id': 'settings', 'rec': {'name': 'Routes Pharmacy', 'clearance': {'on': true, 'days': 90, 'pct': 50}}},
      {'t': 'sales', 'id': 'old-sale', 'rec': {'number': 'R-1', 'date': '2026-12-01T09:00:00.000Z', 'cashier': 'Rita Boss', 'payment': 'Cash', 'total': 4000, 'paid': 4000, 'status': 'completed', 'branchId': 'main',
        'items': [{'productId': 'r-amox', 'name': 'Amoxa 500mg Caps', 'qty': 4, 'price': 1000}]}},
      {'t': 'products', 'id': 'r-amox', 'rec': {'name': 'Amoxa 500mg Caps', 'unit': 'Capsule', 'price': 1000, 'cost': 800}},
    ]});
    db = AppDatabase(NativeDatabase.memory());
    final out = await AuthRepository(dio: Dio(BaseOptions(baseUrl: base!)), db: db, cloudUrl: base!).signIn(email: boss, password: password);
    me = (out as SignedIn).session;
    api = as(me.token);
    // the staff member is added the way the Users page does, and goes up with the sync
    await saveUser(RecordStore(db), {'name': 'Sam Seller', 'email': seller, 'role': 'cashier'}, password: password, others: const [], by: me.userName, roleName: 'Cashier', branch: 'main');
    final sent = await SyncEngine(dio: Dio(BaseOptions(baseUrl: base!, headers: {'Authorization': 'Bearer ${me.token}'})), db: db, cloudUrl: base!).run();
    expect(sent.refused, 0);
    staff = await signIn(seller);
    theirs = as('${staff['token']}');
  });
  tearDownAll(() async {
    if (skip != null) return;
    await own('/tenants/$tenant/delete', {'confirm': 'routes-pharmacy'}).catchError((_) => <String, Object?>{});
    await db.close();
  });

  test('the check-up: the cloud says it is well, without a sign-in', () async {
    final r = await CloudApi(Dio(), base!).get('/api/health');
    expect((r['ok'], r['app']), (true, 'rxpos-cloud'));
  }, skip: skip);

  test('"Reset with Google" shows only when the cloud has it', () async {
    expect(await AuthRepository(dio: Dio(BaseOptions(baseUrl: base!)), db: db, cloudUrl: base!).googleReset(), isFalse);
  }, skip: skip);

  test('today\'s summary and last month\'s: read here, and only by who may see reports', () async {
    final day = await api.get('/api/summary'), month = await api.get('/api/summary?month=1');
    expect('${day['text']}', contains('Routes Pharmacy'));
    expect('${month['text']}', contains('Routes Pharmacy'));
    await expectLater(theirs.get('/api/summary'), throwsA(isA<Exception>()));
  }, skip: skip);

  test('the Google Sheet link: none at first, a new one replaces the old, and only who manages settings', () async {
    expect((await api.get('/api/daily-stock-link'))['url'], isNull);
    final one = '${(await api.post('/api/daily-stock-link', const {}))['url']}', two = '${(await api.post('/api/daily-stock-link', const {}))['url']}';
    expect(one, endsWith('.csv'));
    expect(two, isNot(one));
    expect((await api.get('/api/daily-stock-link'))['url'], two);
    await expectLater(theirs.get('/api/daily-stock-link'), throwsA(isA<Exception>()));
  }, skip: skip);

  test('a short-expiry offer on a till that is not told costs: the cloud never goes below cost', () async {
    expect((await theirs.post('/api/offer-price', {'id': 'r-amox', 'price': 1000}))['price'], 800);
  }, skip: skip);

  test('a file goes up in pieces and comes back byte for byte', () async {
    final bytes = Uint8List.fromList([for (var i = 0; i < 1400000; i++) (i * 31 + i ~/ 977) % 256]);
    final said = <double>[];
    final f = await uploadFile(api, bytes, 'made-up delivery.pdf', onProgress: said.add);
    expect((f['type'], f['size'], said.length), ('application/pdf', bytes.length, 3));
    final back = await Dio().get<List<int>>(api.fileUrl('${f['path']}'), options: Options(responseType: ResponseType.bytes));
    expect(back.data, bytes);
  }, skip: skip);

  test('AI: a plain answer when the cloud has none (nothing is changed by it)', () async {
    const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    Future<String> said(Future<Object?> f) => f.then((r) => 'answered: $r', onError: (Object e) => '$e'.replaceFirst('Exception: ', ''));
    for (final f in [said(api.post('/api/ai/names', {'items': [{'id': 'r-amox', 'name': 'Amoxa'}]})), said(api.aiVision('invoice', picture))]) {
      final words = await f;
      expect(words, allOf(isNot(startsWith('answered')), isNot(contains('status code'))));
      expect(words.length, greaterThan(15));
      expect(words, isNot(contains('DioException')));
    }
  }, skip: skip);

  test('the cloud decides by role, whatever a phone sends: prices, settings, someone else\'s sale and roles are refused from a cashier', () async {
    final before = '${(staff['user'] as Map)['id']}';
    Future<List<String>> refused(CloudApi who, List<Map<String, Object?>> changes) async {
      final r = await who.post('/api/sync', {'v': 2, 'deviceId': 'tampered', 'since': 999999999, 'changes': [
        for (final (i, c) in changes.indexed) {'op': 'op-$i-${DateTime.now().microsecondsSinceEpoch}', 'at': DateTime.now().toUtc().toIso8601String(), ...c}]});
      return [for (final k in (r['refusedKeys'] as List?) ?? const []) '$k'.split('|').last];
    }
    expect(await refused(theirs, [
      {'t': 'products', 'id': 'r-amox', 'rec': {'name': 'Amoxa 500mg Caps', 'unit': 'Capsule', 'price': 1, 'cost': 800}},
      {'t': 'settings', 'id': 'settings', 'rec': {'name': 'Taken over'}},
      // someone else's sale moved to another day; stock taken out with no sale behind it
      {'t': 'sales', 'id': 'old-sale', 'rec': {'number': 'R-1', 'date': '2026-12-20T09:00:00.000Z', 'cashier': 'Sam Seller', 'payment': 'Cash', 'total': 4000, 'paid': 4000, 'status': 'completed', 'branchId': 'main',
        'items': [{'productId': 'r-amox', 'name': 'Amoxa 500mg Caps', 'qty': 4, 'price': 1000}]}},
      {'t': 'movements', 'id': 'm-taken', 'rec': {'productId': 'r-amox', 'qty': -5, 'type': 'Sale', 'ref': 'R-none', 'saleId': 'no-such-sale', 'date': DateTime.now().toUtc().toIso8601String(), 'branchId': 'main', 'user': 'Sam Seller'}},
      {'t': 'users', 'id': before, 'rec': {'name': 'Sam Seller', 'email': seller, 'role': 'admin'}},
    ]), unorderedEquals(['r-amox', 'settings', 'old-sale', before]));
    // the stock line with no sale is kept (its sale may still be on the way) and put on the managers' list to check
    final all = recs((await api.post('/api/sync', {'v': 2, 'deviceId': 'boss', 'since': 0, 'changes': const <Object?>[], 'limit': 400}))['changes']);
    expect([for (final c in all) if (c['t'] == 'anomalies') '${(c['rec'] as Map)['saleNumber']} ${(c['rec'] as Map)['pushedBy']}'], contains('R-none Sam Seller'));
    // a drawer: nothing out of 0 or less, whoever sends it (1.57.1)
    expect(await refused(api, [
      for (final n in [0, -5000]) {'t': 'cashMoves', 'id': 'cash$n', 'rec': {'kind': 'out', 'amount': n, 'shiftId': 's1', 'date': DateTime.now().toUtc().toIso8601String(), 'user': 'Rita Boss', 'branchId': 'main'}},
    ]), unorderedEquals(['cash0', 'cash-5000']));
    // a till's document counters only go up, so no receipt number repeats (1.35)
    expect(await refused(api, [{'t': 'counters', 'id': 'till-7', 'rec': {'till': 7, 'R': 40, 'PF': 3}}]), isEmpty);
    expect(await refused(api, [{'t': 'counters', 'id': 'till-7', 'rec': {'till': 7, 'R': 12, 'PF': 3}}]), ['till-7']);
  }, skip: skip);

  test('ending sign-ins: one person\'s own, and by who manages staff on all their devices', () async {
    final own1 = await signIn(seller), a = as('${own1['token']}');
    await a.post('/api/logout', const {});
    await expectLater(a.post('/api/live-ticket', const {}), throwsA(isA<Exception>()));
    expect((await theirs.post('/api/live-ticket', const {}))['ticket'], isNotNull); // the other sign-in goes on
    await expectLater(theirs.post('/api/sessions/end', {'uid': me.userId}), throwsA(isA<Exception>()));
    await api.post('/api/sessions/end', {'uid': (staff['user'] as Map)['id']});
    await expectLater(theirs.post('/api/live-ticket', const {}), throwsA(isA<Exception>()));
    expect((await api.post('/api/live-ticket', const {}))['ticket'], isNotNull);
  }, skip: skip);
}
