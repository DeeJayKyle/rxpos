import 'dart:async';
import 'dart:convert';
import 'dart:isolate';

import 'package:flutter/foundation.dart' show kIsWeb;

import 'package:drift/drift.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../database/app_database.dart';
import '../entities/settings.dart';
import '../rules/branch_rights.dart';
import '../rules/dates.dart';
import '../rules/balances.dart';
import '../rules/doc_numbers.dart';
import '../rules/ids.dart';
import '../rules/cust_merge.dart';
import '../rules/price_log.dart';
import '../sync/closed_days.dart' show keepBefore;
import '../sync/field_merge.dart';
import '../sync/sync_config.dart';
import 'not_saved.dart';
import '../rules/stock.dart';

part 'record_store.g.dart';

/// Tables that only ever grow: a row is never changed or deleted (the cloud refuses it too).
const appendOnlyTables = {'movements', 'audit', 'controlled', 'priceChanges'};

const settingsKey = 'settings';

/// A change that was refused before anything was written.
class StoreRefused implements Exception {
  StoreRefused(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Everything one action changes (a sale, a delivery…), collected and then saved in one transaction.
class Edit {
  Edit(this._store, this.now);

  final RecordStore _store;
  /// The time every record in this action is stamped with.
  final String now;
  final _puts = <String, ({String t, Map<String, Object?> rec})>{};
  final _dels = <String, ({String t, String id})>{};
  Map<String, Object?>? _settings;
  final _device = <String, String?>{};

  /// A change that is the pharmacy's, not one branch's (a medicine's unit, two medicines made one, old shifts rebuilt): it may
  /// write at every branch.
  bool everyBranch = false;

  /// A note for this device only (never sent), saved in the same step as the action it belongs to; null forgets it. The
  /// till's copy of the sale in progress goes this way: a power cut can't leave a sale both saved and still on the till.
  void device(String key, String? v) => _device[key] = v;

  /// Add or replace a record. It gets an id if it has none and is stamped with [now].
  Map<String, Object?> put(String t, Map<String, Object?> rec) {
    final id = (rec['id'] as String?)?.isNotEmpty == true ? rec['id'] as String : uid();
    final r = {...rec, 'id': id, 'updatedAt': now};
    _dels.remove('$t|$id');
    _puts['$t|$id'] = (t: t, rec: r);
    return r;
  }

  /// Delete a record (a tombstone is kept so a later download does not bring it back). A standard-catalogue medicine
  /// is built into the app, so this pharmacy also remembers it removed it (catalogHidden, as src/store.jsx del).
  void del(String t, String id) {
    _puts.remove('$t|$id');
    _dels['$t|$id'] = (t: t, id: id);
    if (t == 'products' && RegExp(r'^cat-\d+$').hasMatch(id)) put('catalogHidden', {'id': id});
  }

  /// Record a stock movement (+ in, − out). Stock is always the sum of movements.
  Map<String, Object?> move({required String productId, required double qty, required String type, String ref = '',
      String note = '', String user = '', String? batchId, String branchId = mainBranch, Map<String, Object?> extra = const {}}) =>
      put('movements', {...extra, 'id': uid(), 'productId': productId, 'qty': qty == qty.roundToDouble() ? qty.toInt() : qty,
        'type': type, 'ref': ref, 'note': note, 'user': user, 'batchId': batchId, 'branchId': branchId, 'date': now});

  /// Write an audit log line.
  void audit(String user, String action, [String details = '', String branchId = mainBranch]) =>
      put('audit', {'id': uid(), 'date': now, 'user': user, 'action': action, 'details': details, 'branchId': branchId});

  /// A batch for a medicine: the existing one with the same number and expiry, or a new one.
  Future<Map<String, Object?>> addBatch({required String productId, required String batch, String expiry = '', double cost = 0}) async {
    final code = batch.trim();
    for (final p in _puts.values.where((p) => p.t == 'batches')) {
      if (p.rec['productId'] == productId && p.rec['batch'] == code && (p.rec['expiry'] ?? '') == expiry) return p.rec;
    }
    for (final b in await _store.rows('batches')) {
      if (b['productId'] == productId && b['batch'] == code && (b['expiry'] ?? '') == expiry) return b;
    }
    return put('batches', {'id': uid(), 'productId': productId,
      'batch': code.isEmpty ? 'B${today().replaceAll('-', '').substring(2)}' : code, 'expiry': expiry,
      'cost': cost == cost.roundToDouble() ? cost.toInt() : cost, 'received': today()});
  }

  /// Step 7: the next number for a document of this [kind] (R, PF, GRN, PO, TR, SC, RT) at [branchId], counted in
  /// this same transaction, so the count is saved with the document (core/rules/doc_numbers.dart).
  Future<String> number(String kind, {String branchId = mainBranch}) async {
    final till = (await SyncConfig.load(_store.db)).till;
    if (till == null || till <= 0) return legacyNumber(kind);
    final id = counterId(till);
    final cur = _puts['counters|$id']?.rec ?? (await _store.rows('counters')).where((c) => c['id'] == id).firstOrNull ?? {'id': id, 'till': till};
    final n = ((cur[kind] as num?) ?? 0).toInt() + 1;
    put('counters', {...cur, kind: n});
    final branch = _puts['branches|$branchId']?.rec ?? (await _store.rows('branches')).where((b) => b['id'] == branchId).firstOrNull;
    return formatNumber(kind, branchCode(branch), till, n);
  }

  /// Change the pharmacy's shared settings.
  void saveSettings(Map<String, Object?> settings) => _settings = {...settings, 'updatedAt': now};

  bool get isEmpty => _puts.isEmpty && _dels.isEmpty && _settings == null;
}

/// The pharmacy on this device: reads records, and saves each action atomically together with the outbox entries
/// that will send it to the cloud (src/store.jsx update() + src/storage.js commit()).
class RecordStore {
  RecordStore(this.db, {String Function()? clock}) : _clock = clock ?? (() => DateTime.now().toUtc().toIso8601String());

  final AppDatabase db;
  final String Function() _clock;
  final _saved = StreamController<void>.broadcast();

  /// Who is signed in, on which page and at which branch: kept with every price that changes (core/rules/price_log.dart).
  /// Set by the app; a change nobody made (a download, a test) notes nothing.
  ({String by, String how, String branch}) Function()? who;

  /// The staff id of the person signed in, sent with each change they make (worker/branchcheck.ts). Set by the app.
  String? Function()? maker;

  /// A built-in catalogue medicine as it ships, for the first time a pharmacy changes one (it has no record of its own
  /// until then): its prices then are what the new ones are compared with. Set by the app.
  Map<String, Object?>? Function(String id)? shipped;

  /// Fires after every saved action (sync sends it straight away).
  Stream<void> get saved => _saved.stream;

  static Map<String, Object?> _decode(String json) => (jsonDecode(json) as Map).cast<String, Object?>();

  /// The records of [t] whose [field] is [value] now ([t] and [field] are written out, so an index on them is used)
  Future<List<Map<String, Object?>>> where(String t, String field, String value) async {
    if (!_word.hasMatch(t) || !_path.hasMatch(field)) throw ArgumentError('$t.$field');
    return decodeAll([
      for (final r in await db.customSelect("SELECT json FROM records WHERE t = '$t' AND json_extract(json, '\$.$field') = ?1", variables: [Variable.withString(value)]).get())
        r.read<String>('json'),
    ]);
  }

  /// The records of [t] whose [field] is [value], followed as they change (nothing else of the table is read into memory)
  /// A client's records include those of clients merged into them (core/rules/cust_merge.dart).
  Stream<List<Map<String, Object?>>> watchWhere(String t, String field, String value) {
    final client = clientField[t] == field;
    if (!_word.hasMatch(t) || !_path.hasMatch(field)) throw ArgumentError('$t.$field');
    // asked again only when [t] changed (or, for a client's records, the clients)
    return db
        .customSelect("SELECT COALESCE(SUM(v), 0) AS v FROM rec_versions WHERE t IN ('$t'${client ? ", 'customers'" : ''})", readsFrom: {db.records})
        .watchSingle()
        .map((r) => r.read<int>('v'))
        .distinct()
        .asyncMap((_) async {
      if (!client) return where(t, field, value);
      final l = await db.customSelect(
          "SELECT json FROM records WHERE t = '$t' AND (json_extract(json, '\$.$field') = ?1 OR json_extract(json, '\$.$field') IN "
          "(SELECT id FROM records WHERE t = 'customers' AND COALESCE(json_extract(json, '\$.mergedInto'), '') <> ''))",
          variables: [Variable.withString(value)]).get();
      final list = await decodeAll([for (final r in l) r.read<String>('json')]);
      return [for (final r in asKept(t, list, await aliases())) if (r[field] == value) r];
    });
  }

  /// Clients merged into another: their id → the id of the client kept. Empty in most pharmacies.
  Future<Map<String, String>> aliases() async {
    final any = await db.customSelect("SELECT 1 FROM records WHERE t = 'customers' AND COALESCE(json_extract(json, '\$.mergedInto'), '') <> '' LIMIT 1").get();
    return any.isEmpty ? const {} : clientAliases(await rows('customers'));
  }

  /// [rows] with a merged client's records under the client kept
  Future<List<Map<String, Object?>>> keptRows(String t) async => asKept(t, await rows(t), await aliases());

  Future<List<Map<String, Object?>>> rows(String t) async =>
      decodeAll([for (final r in await (db.select(db.records)..where((x) => x.t.equals(t))).get()) r.json]);

  /// A record type, live. It reads again only when that type changed (its version: createTableVersions), and then only
  /// the records that changed; a long list is decoded off the screen's thread, so syncing never makes the app stutter.
  Stream<List<Map<String, Object?>>> watch(String t) => _watch(t, '', keep: (_) => true);

  /// Named, because SQLite can't tell by itself that a few days are far fewer rows than all sales
  static const _salesByDate = 'records INDEXED BY sales_by_date';

  /// The sales dated from [from] (ISO text) on, live, found by their date index: what a page about recent days needs.
  Stream<List<Map<String, Object?>>> watchSalesFrom(String from) =>
      _watch('sales', "AND json_extract(json, '\$.date') >= ?1", source: _salesByDate, vars: [Variable.withString(from)], keep: (r) => '${r['date'] ?? ''}'.compareTo(from) >= 0);

  /// The sales a cashier took for a token (core/rules/cashier_desk.dart), live.
  Stream<List<Map<String, Object?>>> watchDeskSales() =>
      _watch('sales', "AND COALESCE(json_extract(json, '\$.desk.id'), '') <> ''", keep: (r) => r['desk'] is Map && '${(r['desk']! as Map)['id'] ?? ''}'.isNotEmpty);

  Future<List<Map<String, Object?>>> deskSaleRows() async => decodeAll([
        for (final r in await db.customSelect("SELECT json FROM records WHERE t = 'sales' AND COALESCE(json_extract(json, '\$.desk.id'), '') <> ''").get()) r.read<String>('json'),
      ]);

  /// The day of the first sale here that was not refunded (ISO text), or null.
  Stream<String?> watchFirstSale() => version('sales').asyncMap((_) async => (await db
          .customSelect("SELECT json_extract(json, '\$.date') AS d FROM $_salesByDate WHERE t = 'sales' AND json_extract(json, '\$.date') > '' "
              "AND COALESCE(json_extract(json, '\$.status'), '') <> 'refunded' ORDER BY json_extract(json, '\$.date') LIMIT 1")
          .getSingleOrNull())
      ?.read<String>('d')).distinct();

  /// More changed records than this and the whole list is read again (a first download, a sign-out).
  static const _manyChanges = 1500;

  /// [sql] (with [vars]) and [keep] must mean the same: which records of [t] belong. Listen once: it remembers its list.
  Stream<List<Map<String, Object?>>> _watch(String t, String sql,
      {required bool Function(Map<String, Object?>) keep, List<Variable> vars = const [], String source = 'records'}) {
    assert(_word.hasMatch(t));
    Map<String, Map<String, Object?>>? held;
    var at = 0;
    return version(t).asyncMap<List<Map<String, Object?>>?>((v) async {
      if (held case final had?) {
        final changed = await db.customSelect(
            'SELECT c.id AS id, c.v AS v, r.json AS json FROM rec_changes c LEFT JOIN records r ON r.t = c.t AND r.id = c.id WHERE c.t = ?1 AND c.v > ?2 ORDER BY c.v LIMIT ${_manyChanges + 1}',
            variables: [Variable.withString(t), Variable.withInt(at)]).get();
        if (changed.length <= _manyChanges && v >= at) {
          var moved = false;
          for (final c in changed) {
            at = c.read<int>('v');
            final id = c.read<String>('id'), json = c.readNullable<String>('json'), rec = json == null ? null : _decode(json);
            if (rec != null && keep(rec)) {
              had[id] = rec;
              moved = true;
            } else {
              moved = had.remove(id) != null || moved;
            }
          }
          return moved ? [...had.values] : null;
        }
      }
      // [v] was read before the records: a change in between is simply read once more next time
      final got = await db.customSelect("SELECT id, json FROM $source WHERE t = '$t' $sql", variables: vars).get();
      final list = await decodeAll([for (final r in got) r.read<String>('json')]);
      held = {for (final (i, r) in got.indexed) r.read<String>('id'): list[i]};
      at = v;
      return list;
    }).where((l) => l != null).cast();
  }

  static final _word = RegExp(r'^\w+$'), _path = RegExp(r'^\w+(\.\w+)*$'); // a field inside another: momo.ref

  /// Step 13: stock per branch, batch and medicine, added up by SQLite (the same keys as StockIndex.of: an empty
  /// branch is the main branch, a movement without a batch counts under `lb-<medicine>`, quantities read as numbers
  /// like toNum). Re-runs when records change; returns a few thousand totals, not every movement.
  /// Faster sync, stage 4: on a device keeping recent history (kv "sync": window W with the cloud's brought-forward
  /// figures for W), stock = the movements dated from W + the brought-forward stock (src/stockindex.js); a movement
  /// before W that is still on the device is in the brought-forward figure already, so it is not counted twice.
  static const _window = '''
WITH w AS (SELECT COALESCE((SELECT json_extract(v, '\$.window') FROM kv WHERE k = 'sync'
  AND COALESCE(json_extract(v, '\$.window'), '') <> '' AND json_extract(v, '\$.balances.W') = json_extract(v, '\$.window')), '') AS start)''';
  static const _line = '''
CASE WHEN COALESCE(CAST(json_extract(json, '\$.branchId') AS TEXT), '') = '' THEN 'main' ELSE CAST(json_extract(json, '\$.branchId') AS TEXT) END AS br,
    COALESCE(CAST(json_extract(json, '\$.batchId') AS TEXT), 'lb-' || COALESCE(CAST(json_extract(json, '\$.productId') AS TEXT), '')) AS bk,
    COALESCE(CAST(json_extract(json, '\$.productId') AS TEXT), '') AS pid,
    COALESCE(CAST(json_extract(json, '\$.qty') AS REAL), 0.0) AS q''';
  static const _inWindow = "(w.start = '' OR COALESCE(CAST(json_extract(json, '\$.date') AS TEXT), '') >= w.start)";
  static const _stockSql = '''
$_window
SELECT br, bk, pid, TOTAL(q) AS q, COALESCE((SELECT v FROM rec_versions WHERE t = 'movements'), 0) AS ver FROM (
  SELECT $_line
  FROM records, w WHERE t = 'movements' AND $_inWindow
  UNION ALL
  SELECT CAST(json_extract(s.value, '\$.branch') AS TEXT), CAST(json_extract(s.value, '\$.batch') AS TEXT),
    COALESCE(CAST(json_extract(s.value, '\$.product') AS TEXT), ''), CAST(json_extract(s.value, '\$.qty') AS REAL)
  FROM kv, w, json_each(kv.v, '\$.balances.stock') s WHERE kv.k = 'sync' AND w.start <> ''
) GROUP BY br, bk, pid''';

  /// The movements changed since a version: whether each was only added, and whether it counts (dated in the window).
  static const _addedSql = '''
$_window
SELECT $_line, c.v AS v, c.fresh AS fresh, $_inWindow AS counts
FROM rec_changes c, w LEFT JOIN records r ON r.t = c.t AND r.id = c.id WHERE c.t = 'movements' AND c.v > ?1 ORDER BY c.v LIMIT ${_manyChanges + 1}''';

  ({String branch, String batchKey, String productId, double qty}) _total(QueryRow r) =>
      (branch: r.read<String>('br'), batchKey: r.read<String>('bk'), productId: r.read<String>('pid'), qty: r.read<double>('q'));

  /// Stock, live: worked out again only when stock movements or the history window change (not on every sale record,
  /// customer or sync position written). Movements that were only added since are added to the figures; anything else
  /// (a change, a removal, a new window, a big download) adds everything up again.
  Stream<StockIndex> watchStock() {
    StockIndex? held;
    var at = -1;
    String? window;
    return db
        .customSelect(
            "SELECT COALESCE((SELECT v FROM rec_versions WHERE t = 'movements'), 0) AS v, COALESCE((SELECT COALESCE(json_extract(v, '\$.window'), '') || '|' || "
            "COALESCE(json_extract(v, '\$.balances.W'), '') || '|' || COALESCE(length(json_extract(v, '\$.balances.stock')), 0) FROM kv WHERE k = 'sync'), '') AS win",
            readsFrom: {db.records, db.kv})
        .watchSingle()
        .map((r) => (v: r.read<int>('v'), win: r.read<String>('win')))
        .distinct()
        .asyncMap((now) async {
      if (held case final had? when at >= 0 && now.v >= at && now.win == window) {
        final added = await db.customSelect(_addedSql, variables: [Variable.withInt(at)]).get();
        if (added.length <= _manyChanges && added.every((r) => r.read<int>('fresh') == 1)) {
          if (added.isNotEmpty) at = added.last.read<int>('v');
          return held = had.plus([for (final r in added) if (r.read<int>('counts') == 1) _total(r)]);
        }
      }
      // the version comes with the totals: a movement saved a moment later is added next time, never twice
      final rows = await db.customSelect(_stockSql, readsFrom: {db.records, db.kv}).get();
      at = rows.isEmpty ? -1 : rows.first.read<int>('ver');
      window = now.win;
      return held = StockIndex.fromTotals(rows.map(_total));
    });
  }

  Future<StockIndex> stock() async => StockIndex.fromTotals((await db.customSelect(_stockSql, readsFrom: {db.records, db.kv}).get()).map(_total));

  /// Faster sync, stage 4: the brought-forward figures of a device keeping recent history (kv "sync": the window and
  /// the cloud's figures for it), or null (no window, or its figures not in yet: the plain sums apply).
  static ({String key, BalanceWindow? win}) _windowOf(String? v) {
    if (v == null) return (key: '', win: null);
    final j = (jsonDecode(v) as Map).cast<String, Object?>();
    final w = j['window'], b = (j['balances'] as Map?)?.cast<String, Object?>();
    if (w is! String || w.isEmpty || b?['W'] != w) return (key: '', win: null);
    return (key: '$w|${b!['asOf']}|${jsonEncode(b)}'.hashCode.toString(), win: BalanceWindow.of(b));
  }

  /// Fires only when the window or its figures change (the sync settings are saved after every downloaded page).
  Stream<BalanceWindow?> watchBalanceWindow() => (db.select(db.kv)..where((x) => x.k.equals('sync'))).watchSingleOrNull()
      .map((r) => _windowOf(r?.v)).distinct((a, b) => a.key == b.key).map((x) => x.win);

  Future<BalanceWindow?> balanceWindow() async =>
      _windowOf((await (db.select(db.kv)..where((x) => x.k.equals('sync'))).getSingleOrNull())?.v).win?.merged(await aliases());

  /// Fires when any record of type [t] changes, without reading them.
  Stream<int> version(String t) => db
      .customSelect('SELECT COALESCE((SELECT v FROM rec_versions WHERE t = ?1), 0) AS v', variables: [Variable.withString(t)], readsFrom: {db.records})
      .watchSingle()
      .map((r) => r.read<int>('v'))
      .distinct();

  /// Stock movements dated from [from] (ISO text) on, not the whole history.
  Future<List<Map<String, Object?>>> movementsFrom(String from) async => decodeAll([
        for (final r in await db.customSelect("SELECT json FROM records WHERE t = 'movements' AND json_extract(json, '\$.date') >= ?1", variables: [Variable.withString(from)], readsFrom: {db.records}).get())
          r.read<String>('json'),
      ]);

  /// Sales dated from [from] (ISO text) on
  Future<List<Map<String, Object?>>> salesFrom(String from) async => decodeAll([
        for (final r in await db.customSelect("SELECT json FROM records WHERE t = 'sales' AND json_extract(json, '\$.date') >= ?1", variables: [Variable.withString(from)], readsFrom: {db.records}).get())
          r.read<String>('json'),
      ]);

  /// Sales dated from [from] on, and older ones refunded since then
  Future<List<Map<String, Object?>>> salesTouchedFrom(String from) async => decodeAll([
        for (final r in await db.customSelect(
            "SELECT json FROM records WHERE t = 'sales' AND (json_extract(json, '\$.date') >= ?1 OR json_extract(json, '\$.refundedAt') >= ?1)", variables: [Variable.withString(from)], readsFrom: {db.records}).get())
          r.read<String>('json'),
      ]);

  /// Per medicine, when stock last came in at a branch: [{productId, type, qty: 1, branchId, date}]
  Future<List<Map<String, Object?>>> lastIns(String branch) async => [
        for (final r in await db.customSelect(
            "SELECT json_extract(json, '\$.productId') AS p, json_extract(json, '\$.type') AS ty, MAX(json_extract(json, '\$.date')) AS at FROM records WHERE $_atBranch "
            "AND json_extract(json, '\$.type') IN ('Purchase', 'Opening stock', 'Transfer in') AND json_extract(json, '\$.qty') > 0 GROUP BY p, ty",
            variables: [Variable.withString(branch)], readsFrom: {db.records}).get())
          {'productId': r.readNullable<String>('p'), 'type': r.read<String>('ty'), 'qty': 1, 'branchId': branch, 'date': r.readNullable<String>('at')},
      ];

  static const _atBranch = "t = 'movements' AND COALESCE(NULLIF(json_extract(json, '\$.branchId'), ''), 'main') = ?1";

  /// A branch's last delivery and first movement ('' when none), and how many lines were sold after that moment.
  Future<({String lastIn, String first, int sales})> deliveryFacts(String branch) async {
    final r = await db.customSelect(
      "SELECT COALESCE(MAX(CASE WHEN json_extract(json, '\$.type') = 'Purchase' AND json_extract(json, '\$.qty') > 0 THEN json_extract(json, '\$.date') END), '') AS lastIn, "
      "COALESCE(MIN(json_extract(json, '\$.date')), '') AS first FROM records WHERE $_atBranch",
      variables: [Variable.withString(branch)], readsFrom: {db.records},
    ).getSingle();
    final lastIn = r.read<String>('lastIn'), first = r.read<String>('first');
    final n = await db.customSelect(
      "SELECT COUNT(*) AS n FROM records WHERE $_atBranch AND json_extract(json, '\$.type') = 'Sale' AND json_extract(json, '\$.date') > ?2",
      variables: [Variable.withString(branch), Variable.withString(lastIn.isEmpty ? first : lastIn)], readsFrom: {db.records},
    ).getSingle();
    return (lastIn: lastIn, first: first, sales: n.read<int>('n'));
  }

  Future<Map<String, Object?>?> get(String t, String id) async {
    final r = await (db.select(db.records)..where((x) => x.t.equals(t) & x.id.equals(id))).getSingleOrNull();
    return r == null ? null : _decode(r.json);
  }

  // Lookups served by the schema-2 indexes (the expressions must match the index definitions exactly).
  Future<List<Map<String, Object?>>> _byJsonKey(String t, String path, String value) async => [
        for (final r in await db.customSelect(
          "SELECT json FROM records WHERE t = ? AND json_extract(json, '\$.$path') = ?",
          variables: [Variable.withString(t), Variable.withString(value)],
          readsFrom: {db.records},
        ).get())
          _decode(r.read<String>('json')),
      ];

  /// The pharmacy's own medicine with this barcode (the built-in catalogue is searched in memory).
  Future<Map<String, Object?>?> productByBarcode(String barcode) async => (await _byJsonKey('products', 'barcode', barcode)).firstOrNull;

  Future<List<Map<String, Object?>>> movementsOf(String productId) => _byJsonKey('movements', 'productId', productId);

  Future<List<Map<String, Object?>>> batchesOf(String productId) => _byJsonKey('batches', 'productId', productId);

  Future<Map<String, Object?>> settingsRecord() async {
    final r = await (db.select(db.kv)..where((x) => x.k.equals(settingsKey))).getSingleOrNull();
    return r == null ? <String, Object?>{} : _decode(r.v);
  }

  Future<PharmacySettings> settings() async => PharmacySettings.fromRecord(await settingsRecord());

  /// The whole record, for settings the app reads as they are (the menu an administrator set)
  Stream<Map<String, Object?>> watchSettingsRecord() =>
      (db.select(db.kv)..where((x) => x.k.equals(settingsKey))).watch().map((rs) => rs.isEmpty ? const {} : _decode(rs.single.v));

  Stream<PharmacySettings> watchSettings() => (db.select(db.kv)..where((x) => x.k.equals(settingsKey))).watch().map(
      (rs) => PharmacySettings.fromRecord(rs.isEmpty ? const {} : _decode(rs.single.v)));

  /// Run [change] and save everything it did in ONE transaction: records, deletions (with tombstones), settings and
  /// the outbox entries (all sharing one txn id, so they reach the cloud together). If anything fails, nothing is
  /// saved and the error is passed on: the caller (e.g. the till) keeps the sale and says it was NOT recorded.
  /// Nobody changes another branch's records (or records something there) while working at this one (rules/branch_rights.dart).
  Future<void> _ownBranch(Edit d) async {
    final here = who?.call().branch;
    if (here == null || d.everyBranch) return;
    Future<void> check(String t, String id, Map<String, Object?>? rec) async {
      if (!branchTables.contains(t)) return;
      final before = await get(t, id);
      for (final r in [?before, ?rec]) {
        final at = branchOf(r);
        if (at == here) continue;
        final there = (await get('branches', at))?['name'] ?? 'another branch';
        throw StoreRefused('This belongs to $there. To change it, switch to $there first (the branch at the top of the screen).');
      }
    }

    for (final p in d._puts.values) {
      await check(p.t, '${p.rec['id']}', p.rec);
    }
    for (final x in d._dels.values) {
      await check(x.t, x.id, null);
    }
  }

  /// Changing the branch this device works at: the sale being made stays with the branch it was made for.
  Future<void> keepForBranch({required String from, required String to}) => db.transaction(() async {
        const keys = ['device:pos-sale-retail', 'device:pos-sale-wholesale'];
        Future<void> rename(String a, String b) async {
          final row = await (db.select(db.kv)..where((x) => x.k.equals(a))).getSingleOrNull();
          await (db.delete(db.kv)..where((x) => x.k.equals(b))).go();
          if (row == null) return;
          await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: b, v: row.v));
          await (db.delete(db.kv)..where((x) => x.k.equals(a))).go();
        }

        for (final k in keys) {
          await rename(k, '$k@$from');
          await rename('$k@$to', k);
        }
      });

  Future<T> update<T>(FutureOr<T> Function(Edit d) change) => db.transaction(() async {
        final d = Edit(this, _clock());
        final result = await change(d);
        if (d.isEmpty) return result;
        final txn = uid(), priced = <Map<String, Object?>>[];
        Map<String, String>? alias;
        await _ownBranch(d);
        final by = d.everyBranch ? '' : maker?.call();
        await keepBefore(db, txn, [for (final p in d._puts.values) (p.t, p.rec['id'] as String), for (final x in d._dels.values) (x.t, x.id)]);
        Future<void> save(({String t, Map<String, Object?> rec}) p) async {
          final id = p.rec['id'] as String;
          // a merged client's record, shown as the kept client's, goes back with the client it was made with
          if (clientField.containsKey(p.t) && (alias ??= await aliases()).isNotEmpty) p = (t: p.t, rec: ownClient(p.t, await get(p.t, id), p.rec, alias!));
          final before = fieldTables.contains(p.t) ? await get(p.t, id) : null;
          if (p.t == 'products' && priced.length < 2000) priced.addAll(priceDiff(before ?? shipped?.call(id), p.rec));
          if (appendOnlyTables.contains(p.t) && await get(p.t, id) != null) {
            throw StoreRefused('${p.t} can only be added to, never changed ($id).');
          }
          // step 14: a medicine, client, supplier or batch remembers when each field changed (core/sync/field_merge.dart)
          final rec = fieldTables.contains(p.t) ? stampFields(before, p.rec, d.now) : p.rec;
          await db.into(db.records).insertOnConflictUpdate(
              RecordsCompanion.insert(t: p.t, id: id, json: jsonEncode(rec), updatedAt: Value(d.now)));
          await db.into(db.outbox).insert(OutboxCompanion.insert(op: uid(), txn: txn, t: p.t, id: id, at: d.now, by: Value(by)));
        }

        for (final p in d._puts.values) {
          await save(p);
        }
        // 1.57: one line for each price that changed, saved and sent with the change itself
        final w = priced.isEmpty ? null : who?.call();
        if (w != null && w.by.isNotEmpty) {
          for (final c in priced) {
            final id = uid();
            await save((t: 'priceChanges', rec: {'id': id, 'date': d.now, ...c, 'by': w.by, 'how': w.how, 'branchId': w.branch, 'updatedAt': d.now}));
          }
        }
        for (final x in d._dels.values) {
          if (appendOnlyTables.contains(x.t)) throw StoreRefused('${x.t} can never be deleted (${x.id}).');
          await (db.delete(db.records)..where((r) => r.t.equals(x.t) & r.id.equals(x.id))).go();
          await db.into(db.tombstones).insertOnConflictUpdate(TombstonesCompanion.insert(t: x.t, id: x.id, at: d.now));
          await db.into(db.outbox)
              .insert(OutboxCompanion.insert(op: uid(), txn: txn, t: x.t, id: x.id, deleted: const Value(true), at: d.now, by: Value(by)));
        }
        if (d._settings case final s?) {
          await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: settingsKey, v: jsonEncode(s)));
          await db.into(db.outbox).insert(OutboxCompanion.insert(op: uid(), txn: txn, t: 'settings', id: 'settings', at: d.now, by: Value(by)));
        }
        for (final MapEntry(:key, value: v) in d._device.entries) {
          if (v == null) {
            await (db.delete(db.kv)..where((x) => x.k.equals('device:$key'))).go();
          } else {
            await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: 'device:$key', v: v));
          }
        }
        return result;
      }).then((r) {
        _saved.add(null);
        return r;
      }, onError: (Object e, StackTrace st) => Error.throwWithStackTrace(notSaved(e) ?? e, st)); // nothing of it was kept
}

@Riverpod(keepAlive: true)
RecordStore recordStore(Ref ref) => RecordStore(ref.watch(appDatabaseProvider));

/// Decode stored records; a long list (a sync's worth of sales, the medicine list) on another isolate, handed back
/// without copying, so the screen keeps drawing meanwhile. The web has no isolates: decoded here.
Future<List<Map<String, Object?>>> decodeAll(List<String> json) async {
  List<Map<String, Object?>> run(List<String> js) => [for (final j in js) (jsonDecode(j) as Map).cast<String, Object?>()];
  if (kIsWeb || json.length < 1500) return run(json);
  return Isolate.run(() => run(json));
}
