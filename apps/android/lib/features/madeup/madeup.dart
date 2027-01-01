// "Try with made-up data": a fictional pharmacy inside the app (assets/madeup.json, made by tool/make-madeup.mjs).
// No password and nothing sent: its session carries [madeUpToken], which the cloud guard refuses to send anywhere, and
// its changes never reach a real pharmacy, because it opens only on a phone that holds no real pharmacy and is wiped
// when the person leaves it.
import 'dart:convert';


import 'package:drift/drift.dart';

import '../auth/data/pharmacy_notes.dart';
import '../../core/data/record_store.dart';
import '../../core/database/app_database.dart';
import '../../core/database/defaults.dart';
import '../../core/network/cloud_guard.dart';
import '../../core/sync/sync_config.dart';
import '../auth/domain/session.dart';

const madeUpTenant = 'made-up';
const madeUpAsset = 'assets/madeup.json';

extension MadeUpSession on Session {
  bool get madeUp => token == madeUpToken;
}

final _isoDate = RegExp(r'^\d{4}-\d{2}-\d{2}(T.*Z)?$');

/// [json] with every date moved by [days], whatever field it is in.
Object? shiftDates(Object? json, int days) => switch (json) {
      final Map<Object?, Object?> m => {for (final e in m.entries) '${e.key}': shiftDates(e.value, days)},
      final List<Object?> l => [for (final x in l) shiftDates(x, days)],
      final String s when _isoDate.hasMatch(s) => _shift(s, days),
      _ => json,
    };

String _shift(String s, int days) {
  final d = DateTime.parse(s.length == 10 ? '${s}T00:00:00.000Z' : s).add(Duration(days: days)).toIso8601String();
  return s.length == 10 ? d.substring(0, 10) : d;
}

/// Puts the made-up pharmacy on this phone (once; opening it again carries on where it was) and signs in to it.
Future<Session> openMadeUp(AppDatabase db, String asset, {DateTime? now}) async {
  now ??= DateTime.now();
  Future<String?> kv(String k) async => (await (db.select(db.kv)..where((x) => x.k.equals(k))).getSingleOrNull())?.v;
  final held = await kv('tenant');
  if (held != null && held != madeUpTenant) {
    throw StoreRefused('This phone already holds a real pharmacy. The made-up one opens only on a phone without one.');
  }
  final data = (jsonDecode(asset) as Map).cast<String, Object?>();
  final session = Session(token: madeUpToken, tenant: madeUpTenant, slug: madeUpTenant, pharmacy: '${(data['settings'] as Map)['name']}',
      userId: 'mu-u1', userName: 'Tia Sample', email: 'tia@madeup.test', role: 'admin', signedInAt: now.toUtc().toIso8601String());
  final today = DateTime.utc(now.year, now.month, now.day);
  final days = today.difference(DateTime.parse('${data['base']}T00:00:00.000Z')).inDays;
  final cfg = await SyncConfig.load(db);
  await db.transaction(() async {
    Future<void> put(String k, String v) => db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: k, v: v));
    if (held == null) {
      await db.batch((b) {
        for (final r in (data['records'] as List).cast<List<Object?>>()) {
          final rec = shiftDates(r[1], days)! as Map<String, Object?>;
          b.insert(db.records, RecordsCompanion.insert(t: '${r[0]}', id: '${rec['id']}', json: jsonEncode(rec), updatedAt: Value('${rec['updatedAt']}')), mode: InsertMode.insertOrReplace);
        }
      });
      await put(settingsKey, jsonEncode({...(data['settings'] as Map).cast<String, Object?>(), 'updatedAt': session.signedInAt}));
      await cfg.copyWith(till: 1).save(db); // so receipts get ordinary numbers
      await put('tenant', madeUpTenant);
    }
    await put('session', jsonEncode(session.toJson()));
  });
  return session;
}

/// Leaving it: the phone is empty again, ready for a real pharmacy or a fresh start.
Future<void> clearMadeUp(AppDatabase db) async {
  final cfg = await SyncConfig.load(db);
  await db.transaction(() async {
    await db.delete(db.records).go();
    await db.delete(db.tombstones).go();
    await db.delete(db.outbox).go();
    await db.delete(db.rejectedOps).go();
    // its notes go too: a kept sale or branch of the made-up pharmacy is nothing to a real one
    for (final r in await db.select(db.kv).get()) {
      if (pharmacyNote(r.k)) await (db.delete(db.kv)..where((x) => x.k.equals(r.k))).go();
    }
    await (db.delete(db.kv)..where((x) => x.k.isIn([settingsKey, 'session', 'link', 'tenant', 'token-user']))).go();
    await SyncConfig(deviceId: cfg.deviceId).save(db);
  });
  await ensureDefaults(db);
}
