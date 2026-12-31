// Every one of the pharmacy's 55 record types, against today's cloud code run on this machine (tool/cloud-tests.mjs):
// written on one phone, sent, and the same field for field in the cloud and on a second phone. What only the cloud may
// write (the plan, branches, fiscal receipts) is put there by the owner's own route and must reach both phones, and a
// phone that writes it is refused. Made-up pharmacy only; never the live cloud.
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/data/tables.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/sync/sync_engine.dart';
import 'package:rxpos/features/auth/data/auth_repository.dart';
import 'package:rxpos/features/auth/domain/session.dart';

final base = Platform.environment['RXPOS_CLOUD'], ownerKey = Platform.environment['RXPOS_OWNER_KEY'];
const email = 'every@test.rx', password = 'every-pass-1234';
const onlyTheCloud = {'license', 'branches', 'fiscal'};

/// What the cloud's own checks need of a record; every type also gets the same text, number, list and nested part
const needs = <String, Map<String, Object?>>{
  'products': {'name': 'Amoxa 500mg Caps', 'unit': 'Capsule', 'price': 500, 'cost': 300},
  'customers': {'name': 'Mrs Akello', 'phone': '0700000001'},
  'suppliers': {'name': 'Made-up Supplies'},
  'movements': {'productId': 'products-1', 'batchId': 'batches-1', 'qty': 4, 'type': 'Opening stock', 'branchId': 'main'},
  'cashMoves': {'kind': 'in'},
  'batches': {'productId': 'products-1', 'batch': 'E1', 'expiry': '2031-01-31', 'cost': 300},
};

/// The person signed in: someone's own settings (prefs) are kept under their own id
var uid = '';
String idOf(String t) => t == 'prefs' ? 'u:$uid' : t == 'license' ? t : '$t-1';

Map<String, Object?> sample(String t) => {
  if (t == 'prefs') 'userId': uid,
  'note': 'Kawumpuli – ŋŋ “$t” 1/2', 'date': '2026-12-01T08:00:00.000Z', 'amount': 1250.5, 'flag': true, 'tags': ['a', 'b'],
  'more': {'deep': {'n': 3, 'none': null}}, ...?needs[t],
};

void main() {
  final skip = base == null || ownerKey == null ? 'run by tool/cloud-tests.mjs' : null;

  test('every record type goes to the cloud and to a second phone, field for field', () async {
    final owner = Dio(BaseOptions(baseUrl: '$base/api/owner', headers: {'Authorization': 'Bearer $ownerKey'}));
    Future<Map<String, Object?>> own(String path, [Map<String, Object?>? body]) async =>
        ((await (body == null ? owner.get<Object?>(path) : owner.post<Object?>(path, data: body))).data as Map).cast<String, Object?>();
    final made = (await own('/tenants', {'name': 'Every Record Pharmacy', 'admin': {'name': 'Eve Admin', 'email': email, 'password': password}}))['tenant']! as Map;
    final id = '${made['id']}';
    addTearDown(() => own('/tenants/$id/delete', {'confirm': '${made['slug']}'}));
    await own('/tenants/$id/records', {'records': [for (final t in onlyTheCloud) if (t != 'license') {'t': t, 'id': '$t-1', 'rec': sample(t)}]});

    Future<(RecordStore, Future<int> Function())> phone() async {
      final db = AppDatabase(NativeDatabase.memory());
      addTearDown(db.close);
      final out = await AuthRepository(dio: Dio(BaseOptions(baseUrl: base!)), db: db, cloudUrl: base!).signIn(email: email, password: password);
      uid = (out as SignedIn).session.userId;
      final dio = Dio(BaseOptions(baseUrl: base!, headers: {'Authorization': 'Bearer ${out.session.token}'}));
      return (RecordStore(db), () async {
        var refused = 0;
        for (var i = 0; i < 8; i++) {
          final r = await SyncEngine(dio: dio, db: db, cloudUrl: base!).run();
          refused += r.refused;
          if (r.complete && r.sent == 0 && (await db.select(db.outbox).get()).isEmpty) break;
        }
        return refused;
      });
    }

    final (a, syncA) = await phone();
    final (b, syncB) = await phone();
    await syncA();
    await syncB();
    expect(recordTables.length, 55);
    final mine = [for (final t in recordTables) if (!onlyTheCloud.contains(t)) t], wrong = <String>[];
    final refused = <String>[];
    for (final t in mine) {
      await a.update((d) async => d.put(t, {'id': idOf(t), ...sample(t)}));
      if (await syncA() > 0) refused.add(t);
    }
    expect(refused, isEmpty, reason: 'an administrator may write these');
    await syncB();
    final cloud = await own('/tenants/$id/export');
    for (final t in recordTables) {
      // the plan: the cloud writes it whole when the pharmacy is made, the same on both phones
      final want = t == 'license' ? {'tenant': id, 'name': 'Every Record Pharmacy', 'status': 'active'} : sample(t), there = (cloud[t] as List? ?? const []).cast<Map>().where((r) => r['id'] == idOf(t)).firstOrNull;
      for (final (where, rec) in [('the cloud', there), ('phone A', await a.get(t, idOf(t))), ('phone B', await b.get(t, idOf(t)))]) {
        if (rec == null) {
          wrong.add('$t: not in $where');
          continue;
        }
        for (final MapEntry(:key, :value) in want.entries) {
          // an audit entry carries the cloud's own time, so nobody can back-date it
          if (t == 'audit' && key == 'date' && where != 'phone A') {
            if (DateTime.now().difference(DateTime.parse('${rec[key]}')).inMinutes.abs() > 5) wrong.add('audit.date in $where: ${rec[key]}');
            continue;
          }
          if (!equals(value).matches(rec[key], {})) wrong.add('$t.$key in $where: ${rec[key]} instead of $value');
        }
      }
    }
    expect(wrong, isEmpty);

    // what only the cloud writes is refused from a phone, and the cloud keeps its own
    for (final t in onlyTheCloud) {
      await a.update((d) async => d.put(t, {'id': idOf(t), ...sample(t), 'note': 'changed on a phone'}));
      expect(await syncA(), greaterThan(0), reason: t);
    }
    final after = await own('/tenants/$id/export');
    for (final t in onlyTheCloud) {
      expect((after[t]! as List).cast<Map>().firstWhere((r) => r['id'] == idOf(t))['note'], t == 'license' ? isNull : sample(t)['note'], reason: t);
    }
  }, skip: skip, timeout: const Timeout(Duration(minutes: 3)));
}
