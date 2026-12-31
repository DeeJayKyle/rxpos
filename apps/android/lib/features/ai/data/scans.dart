// Scans waiting to be read (src/ai/scans.ts): no internet, or the AI's allowance for the day is used up. The pictures
// wait in this phone's encrypted database, are read when the AI answers again, and then wait for a person to check
// them; nothing goes into stock or a sale by itself. A prescription is cropped to its medicines before it gets here.
// Read or not, a scan is forgotten after 7 days.
import 'dart:convert';

import 'package:drift/drift.dart' show Variable;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/app_database.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart';
import '../../auth/application/session_controller.dart';
import '../domain/reader.dart';

const maxWaiting = 12;
const _keep = Duration(days: 7);

class Scan {
  Scan({required this.id, required this.kind, required this.pages, required this.parts, required this.at, this.by = '', this.tries = 0, this.state = 'waiting', this.error = ''});
  factory Scan.of(Rec j) => Scan(id: '${j['id']}', kind: '${j['kind']}', pages: [for (final p in (j['pages'] as List?) ?? const []) '$p'], parts: recs(j['parts']),
      at: DateTime.fromMillisecondsSinceEpoch(num0(j['at']).toInt()), by: '${j['by'] ?? ''}', tries: num0(j['tries']).toInt(), state: '${j['state']}', error: '${j['error'] ?? ''}');
  final String id, kind, by;
  final List<String> pages;
  final List<Rec> parts;
  final DateTime at;
  final int tries;
  /// waiting, ready (read, for a person to check) or failed
  final String state, error;
  Rec get json => {'id': id, 'kind': kind, 'pages': pages, 'parts': parts, 'at': at.millisecondsSinceEpoch, 'by': by, 'tries': tries, 'state': state, 'error': error};
  /// what a scan that was read says, for the person to check
  Rec get result => merged(kind, parts);
}

class ScanStore {
  ScanStore(this._db, this._tenant);
  final AppDatabase _db;
  final String _tenant;
  static bool _busy = false;
  String get _prefix => 'ai:scan:$_tenant:';

  /// This pharmacy's scans on this phone, oldest first; those over 7 days old are dropped
  Future<List<Scan>> all() async {
    final rows = await _db.customSelect('SELECT k, v FROM kv WHERE substr(k, 1, ?1) = ?2', variables: [Variable.withInt(_prefix.length), Variable.withString(_prefix)]).get();
    final out = <Scan>[];
    for (final r in rows) {
      Scan? s;
      try {
        s = Scan.of(rec(jsonDecode(r.read<String>('v'))));
      } on FormatException {
        s = null;
      }
      if (s == null || DateTime.now().difference(s.at) > _keep) {
        await _delete(r.read<String>('k'));
      } else {
        out.add(s);
      }
    }
    return out..sort((a, b) => a.at.compareTo(b.at));
  }

  Future<void> _delete(String k) => (_db.delete(_db.kv)..where((x) => x.k.equals(k))).go();
  Future<void> _put(Scan s) => _db.into(_db.kv).insertOnConflictUpdate(KvCompanion.insert(k: _prefix + s.id, v: jsonEncode(s.json)));

  Future<Scan> keep(String kind, List<String> pages, {List<Rec> parts = const [], String by = ''}) async {
    if ((await all()).length >= maxWaiting) throw Exception('$maxWaiting scans are already waiting on this device. Check or remove some first.');
    final s = Scan(id: uid(), kind: kind, pages: pages, parts: parts, at: DateTime.now(), by: by);
    await _put(s);
    return s;
  }

  Future<void> drop(String id) => _delete(_prefix + id);

  /// Read what is waiting, oldest first; stops at the first "not now". → how many became ready to check
  Future<int> readWaiting(CloudApi api) async {
    if (_busy) return 0;
    _busy = true;
    var ready = 0;
    try {
      for (final s in await all()) {
        if (s.state != 'waiting') continue;
        final parts = [...s.parts];
        var stop = false, state = 'waiting', error = '';
        try {
          await readScan(api, s.kind, s.pages, parts: parts);
          state = 'ready';
        } on NotRead catch (e) {
          error = e.message.length > 200 ? e.message.substring(0, 200) : e.message;
          if (e.later || e.status == 401) {
            stop = true;
          } else {
            state = 'failed';
          }
        }
        // removed by the person while it was being read: it stays removed
        if ((await all()).any((x) => x.id == s.id)) {
          await _put(Scan(id: s.id, kind: s.kind, pages: state == 'ready' ? const [] : s.pages, parts: parts, at: s.at, by: s.by, tries: s.tries + 1, state: state, error: error));
          if (state == 'ready') ready++;
        }
        if (stop) break;
      }
    } finally {
      _busy = false;
    }
    return ready;
  }
}

final scanStoreProvider = Provider<ScanStore>((ref) => ScanStore(ref.watch(appDatabaseProvider), ref.watch(sessionControllerProvider).value?.tenant ?? ''));
/// The scans on this phone; invalidated when one is kept, read or removed
final waitingScansProvider = FutureProvider.autoDispose<List<Scan>>((ref) => ref.watch(scanStoreProvider).all());
