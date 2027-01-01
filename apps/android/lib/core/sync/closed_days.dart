// A change to an old record (a sale edited, an expense deleted) that waits on this phone while its day is closed elsewhere:
// the cloud would refuse the record but take its stock lines, and this phone would go on showing its own version. So every
// such change keeps the copy it replaced until the cloud has answered. Before sending one, sync first looks which days are
// closed (worker/syncrules.ts closedDayVerdict); a change the cloud would refuse is undone here as a whole, its stock with
// it, and listed for review in plain words. New sales and refunds still go: the cloud keeps those and tells the owner.
import 'dart:convert';

import 'package:drift/drift.dart';

import '../database/app_database.dart';
import '../data/record_store.dart' show appendOnlyTables;
import '../rules/day_close.dart';
import '../rules/js.dart';
import 'remote_change.dart';

/// What can be put back: the records a closed day protects, besides stock lines (they follow their document)
final guardedTables = lockedTables.difference(const {'movements'});
const _keepsGoing = {'settings', 'counters', 'prefs'};
const _mark = 'before|';
String _note(String txn, String t, String id) => '$_mark$txn|$t|$id';

Future<Rec?> _record(AppDatabase db, String t, String id) async {
  final r = await (db.select(db.records)..where((x) => x.t.equals(t) & x.id.equals(id))).getSingleOrNull();
  return r == null ? null : (jsonDecode(r.json) as Map).cast<String, Object?>();
}

/// Inside the saving transaction, before the records change: the copies this action replaces, when it touches an old record
Future<void> keepBefore(AppDatabase db, String txn, Iterable<(String, String)> keys) async {
  final all = keys.toList(), had = <(String, String), Rec>{};
  for (final k in all.where((k) => guardedTables.contains(k.$1))) {
    if (await _record(db, k.$1, k.$2) case final r?) had[k] = r;
  }
  if (had.isEmpty) return;
  for (final (t, id) in all) {
    if (appendOnlyTables.contains(t) || _keepsGoing.contains(t)) continue;
    final was = had[(t, id)] ?? await _record(db, t, id);
    if (was != null) await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: _note(txn, t, id), v: jsonEncode(was)));
  }
}

Future<Rec?> _before(AppDatabase db, OutboxRow e) async {
  final r = await (db.select(db.kv)..where((x) => x.k.equals(_note(e.txn, e.t, e.id)))).getSingleOrNull();
  return r == null ? null : (jsonDecode(r.v) as Map).cast<String, Object?>();
}

/// Does a change to an old record wait to be sent?
Future<bool> oldChangesWait(AppDatabase db) async => (await (db.select(db.kv)..where((x) => x.k.like('$_mark%'))..limit(1)).get()).isNotEmpty;

Future<void> forgetBefore(AppDatabase db, Iterable<OutboxRow> sent) async {
  for (final e in sent) {
    if (!appendOnlyTables.contains(e.t)) await (db.delete(db.kv)..where((x) => x.k.equals(_note(e.txn, e.t, e.id)))).go();
  }
}

String _identity(Rec r) {
  String s(Object? v) => '${v ?? ''}';
  final ins = rec(r['insurance']), rw = rec(r['rewards']), items = recs(r['items']);
  return jsonEncode([
    for (final k in const ['subtotal', 'discount', 'tax', 'total', 'paid', 'pointsEarned']) num0(r[k]),
    for (final k in const ['payment', 'customerId', 'type', 'branchId', 'returnOf', 'date', 'number', 'cashier', 'createdBy', 'proformaId', 'shiftId', 'bankId']) s(r[k]),
    [for (final i in items) [s(i['id']), num0(i['qty']), num0(i['price'])]],
    [s(ins['insurerId']), num0(ins['share'])],
    [for (final p in recs(r['payments'])) [s(p['method']), num0(p['amount']), s(p['bankId'])]],
    [num0(rw['points']), num0(rw['pointsValue']), s(rw['voucherId']), num0(rw['voucherValue'])],
    if (r['taxBreakdown'] is List) [num0(r['taxRate']), for (final i in items) s(i['taxCategory'])],
  ]);
}

/// A refund changes only the status and who and when; the money stays (worker/policy.ts isRefundOnly)
bool isRefundOnly(Rec old, Rec now) => old['status'] != 'refunded' && now['status'] == 'refunded' && _identity(old) == _identity(now);

Object? _bare(Object? v, [bool top = true]) => switch (v) {
      final Map<Object?, Object?> m => {for (final k in m.keys.map((k) => '$k').toList()..sort()) if (!top || (k != 'updatedAt' && k != '_f')) k: _bare(m[k], false)},
      final List<Object?> l => [for (final x in l) _bare(x, false)],
      final num n => n.toDouble(),
      _ => v,
    };

/// Would the cloud refuse this, for a closed day?
bool refusedByClose(Rec was, Rec? now, String t, Set<String> closed) {
  if (!inClosedDay(was, closed)) return now != null && inClosedDay(now, closed);
  if (now == null) return true;
  return jsonEncode(_bare(was)) != jsonEncode(_bare(now)) && !(t == 'sales' && isRefundOnly(was, now));
}

/// What a record is called on the screen
String recordWords(String t, [Rec? r]) {
  final kind = switch (t) {
    'sales' => truthy(r?['returnOf']) ? 'Credit note' : 'Receipt', 'movements' => 'Stock line', 'purchases' => 'Delivery', 'expenses' => 'Expense', 'payments' => 'Payment',
    'bankTx' => 'Bank entry', 'supplierReturns' => 'Supplier return', 'cashMoves' => 'Cash movement', 'products' => 'Medicine', 'batches' => 'Batch',
    'customers' => 'Client', 'suppliers' => 'Supplier', 'drafts' => 'Held sale or token', 'shifts' => 'Shift', 'dayCloses' => 'Day close', 'users' => 'Staff account',
    'roles' => 'Role', 'settings' => 'Settings', 'audit' => 'Audit line', 'messages' => 'Message', 'transfers' => 'Transfer', 'stockCounts' || 'countItems' => 'Stock count',
    'purchaseOrders' => 'Purchase order', 'prescriptions' => 'Prescription', 'branches' => 'Branch', 'priceChanges' => 'Price change', _ => 'Record',
  };
  final name = [for (final k in const ['number', 'name', 'title', 'batch', 'description', 'category', 'token', 'day']) if (truthy(r?[k])) '${r![k]}'].firstOrNull;
  return name == null ? kind : '$kind $name';
}

String _amount(Rec r) => num0(r['total'] ?? r['amount']).toStringAsFixed(0).replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]},');

String _why(String t, Rec was, Rec? now) {
  final day = recordDay(was) ?? '', a = _amount(was), b = now == null ? '' : _amount(now);
  return '${recordWords(t, was)}: $day is closed, so this change was not made and everything is back as it was'
      '${now == null ? ' (it was to be deleted)' : a == b ? '' : ' (total $a, was to become $b)'}. To change it, an administrator first reopens the day.';
}

Future<void> _putBack(AppDatabase db, String t, String id, Rec? was) async {
  if (was == null) {
    await (db.delete(db.records)..where((x) => x.t.equals(t) & x.id.equals(id))).go();
    return;
  }
  await (db.delete(db.tombstones)..where((x) => x.t.equals(t) & x.id.equals(id))).go();
  await db.into(db.records).insertOnConflictUpdate(RecordsCompanion.insert(t: t, id: id, json: jsonEncode(was), updatedAt: Value(was['updatedAt'] as String?)));
}

Future<Set<String>> _closed(AppDatabase db) async => closedSet([
      for (final r in await (db.select(db.records)..where((x) => x.t.equals('dayCloses'))).get()) (jsonDecode(r.json) as Map).cast<String, Object?>(),
    ]);

/// Undo the waiting changes a closed day refuses, each with everything saved with it. Returns how many records.
Future<int> setAsideClosed(AppDatabase db) => db.transaction(() async {
      final closed = await _closed(db);
      if (closed.isEmpty) return 0;
      final waiting = await (db.select(db.outbox)..orderBy([(o) => OrderingTerm(expression: o.seq)])).get();
      final byKey = <(String, String), List<OutboxRow>>{}, byTxn = <String, List<OutboxRow>>{};
      for (final e in waiting) {
        (byKey[(e.t, e.id)] ??= []).add(e);
        (byTxn[e.txn] ??= []).add(e);
      }
      final bad = <(String, String)>{}, undone = <String>{};
      for (final MapEntry(key: k, value: es) in byKey.entries) {
        if (!guardedTables.contains(k.$1)) continue;
        final was = await _before(db, es.first); // none: made here and never sent, so it goes as a late one
        if (was != null && refusedByClose(was, await _record(db, k.$1, k.$2), k.$1, closed)) bad.add(k);
      }
      if (bad.isEmpty) return 0;
      // whatever was saved with them, and every later change to the same documents
      for (var todo = [...bad]; todo.isNotEmpty;) {
        final next = <(String, String)>[];
        for (final k in todo) {
          for (final e in byKey[k]!) {
            if (!undone.add(e.txn)) continue;
            next.addAll([for (final x in byTxn[e.txn]!) if (guardedTables.contains(x.t) && (x.t, x.id) != k) (x.t, x.id)]);
          }
        }
        todo = next;
      }
      final seen = <(String, String)>{};
      for (final e in waiting.where((e) => undone.contains(e.txn) && !_keepsGoing.contains(e.t))) {
        final k = (e.t, e.id);
        if (seen.add(k)) {
          final was = await _before(db, e);
          if (bad.contains(k)) {
            await db.into(db.rejectedOps).insert(RejectedOpsCompanion.insert(op: e.op, t: e.t, id: e.id, at: e.at, reason: Value(_why(e.t, was!, await _record(db, e.t, e.id)))));
          }
          // a medicine or client changed again since, in something that does go: that version stays
          if (!byKey[k]!.any((x) => !undone.contains(x.txn))) await _putBack(db, e.t, e.id, was);
        }
        await (db.delete(db.outbox)..where((o) => o.seq.equals(e.seq))).go();
      }
      await forgetBefore(db, waiting.where((e) => undone.contains(e.txn)));
      return bad.length;
    });

/// The cloud refused [e] even so (the day was closed a moment ago, or the role may not): this phone shows the cloud's copy
/// again. What to tell the person, or null when there is nothing to put back.
Future<String?> putBackRefused(AppDatabase db, OutboxRow e) async {
  if (!guardedTables.contains(e.t)) return null;
  final was = await _before(db, e);
  if (was == null || (await (db.select(db.outbox)..where((o) => o.t.equals(e.t) & o.id.equals(e.id) & o.seq.isBiggerThanValue(e.seq))..limit(1)).get()).isNotEmpty) return null;
  final now = await _record(db, e.t, e.id), why = refusedByClose(was, now, e.t, await _closed(db));
  await _putBack(db, e.t, e.id, was);
  return why ? _why(e.t, was, now) : '${recordWords(e.t, was)}: the cloud did not accept this change (your role may not make it), so the record is back as it was.';
}

/// The cloud refused [e] with its whole action (worker/branchcheck.ts): this phone shows [cloud]'s copy again, or nothing
/// when the cloud never had the record. What to tell the person.
Future<String> takeBack(AppDatabase db, OutboxRow e, RemoteChange? cloud, String reason) async {
  final was = await _record(db, e.t, e.id) ?? cloud?.rec;
  final waits = await (db.select(db.outbox)..where((o) => o.t.equals(e.t) & o.id.equals(e.id) & o.seq.isBiggerThanValue(e.seq))..limit(1)).get();
  if (waits.isEmpty && !_keepsGoing.contains(e.t)) {
    await (db.delete(db.tombstones)..where((x) => x.t.equals(e.t) & x.id.equals(e.id))).go();
    await _putBack(db, e.t, e.id, cloud == null || cloud.deleted ? null : cloud.rec);
  }
  return reason == 'closed'
      ? '${recordWords(e.t, was)}: that day is closed, so this change was not made and everything is back as it was.'
      : '${recordWords(e.t, was)}: it belongs to ${reason.replaceFirst('branch:', '')}, where the person who did this doesn\'t work, so it was not made and everything is back as it was.';
}

/// Builds up to 28 kept showing their own version of a change the cloud had refused, and being newer it stayed through every
/// sync. Once: those records lose their place to the cloud's copy, which the full download that follows brings. Returns
/// whether there were any.
Future<bool> repairRefused(AppDatabase db) => db.transaction(() async {
      const done = 'refused-repaired';
      if (await (db.select(db.kv)..where((x) => x.k.equals(done))).getSingleOrNull() != null) return false;
      await db.into(db.kv).insert(KvCompanion.insert(k: done, v: '1'));
      final waiting = {for (final o in await db.select(db.outbox).get()) (o.t, o.id)};
      var any = false;
      for (final e in await db.select(db.rejectedOps).get()) {
        if (!guardedTables.contains(e.t) || waiting.contains((e.t, e.id)) || !(e.reason ?? '').startsWith('Refused by the cloud')) continue;
        await (db.update(db.records)..where((x) => x.t.equals(e.t) & x.id.equals(e.id))).write(const RecordsCompanion(updatedAt: Value('')));
        await (db.delete(db.tombstones)..where((x) => x.t.equals(e.t) & x.id.equals(e.id))).go();
        any = true;
      }
      return any;
    });
