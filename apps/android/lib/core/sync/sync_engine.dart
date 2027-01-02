// Sync protocol 2 with the RxPOS cloud (same protocol and cloud as the React app, src/sync.js; docs/ARCHITECTURE.md §3).
// Each request carries one group of this device's waiting changes and brings back what changed elsewhere:
// - waiting changes come from the durable outbox, written in the same transaction as each change; one action (a sale
//   and its stock movements) is never split across requests; each change carries an op id the cloud remembers, so a
//   request repeated after a lost reply is applied once;
// - after a valid reply, in ONE transaction: refused changes move aside for review (never dropped), accepted ones leave
//   the outbox, the pulled records are merged, and the new position is saved; so a crash at any point means a resend
//   (deduplicated) or a re-download (idempotent), never a loss;
// - a full download starts from the beginning once and, if interrupted, resumes from where it stopped.
import 'dart:convert';
import 'dart:io' show gzip;

import 'package:dio/dio.dart';
import 'package:drift/drift.dart';

import '../database/app_database.dart';
import '../database/defaults.dart' show baseAt;
import '../network/api_failure.dart';
import '../rules/delivery_stock.dart';
import '../rules/history_window.dart';
import '../rules/ids.dart';
import 'closed_days.dart';
import 'merge.dart';
import 'remote_change.dart';
import 'sync_config.dart';

/// The React app talks to the cloud server directly rather than through the website (src/sync.js apiBase).
const ownSites = ['https://rxposug.com', 'https://www.rxposug.com'];
const liveCloud = 'https://api.rxposug.com';
const pushBatch = 400;

String syncBase(String cloudUrl) {
  final u = cloudUrl.replaceFirst(RegExp(r'/+$'), '');
  return ownSites.contains(u) ? liveCloud : u;
}

/// Outbox entries in request-sized groups, never splitting one action (txn) unless it alone is too big
/// (src/sync.js groupOutbox).
List<List<OutboxRow>> groupOutbox(List<OutboxRow> entries, [int max = pushBatch]) {
  final out = <List<OutboxRow>>[];
  var cur = <OutboxRow>[];
  for (var i = 0; i < entries.length;) {
    var j = i;
    while (j < entries.length && entries[j].txn == entries[i].txn) {
      j++;
    }
    final g = entries.sublist(i, j);
    if (cur.isNotEmpty && cur.length + g.length > max) {
      out.add(cur);
      cur = [];
    }
    if (g.length > max) {
      for (var k = 0; k < g.length; k += max) {
        out.add(g.sublist(k, k + max > g.length ? g.length : k + max));
      }
    } else {
      cur.addAll(g);
    }
    i = j;
  }
  if (cur.isNotEmpty) out.add(cur);
  return out;
}

class SyncProgress {
  const SyncProgress({required this.sent, required this.toSend, required this.received, required this.first, this.history = false});
  final int sent, toSend, received;
  /// the very first download on this device
  final bool first;
  /// Faster sync, stage 2: the core is in (the app can be used); older records are still coming.
  final bool history;

  String get label => sent < toSend
      ? 'Sending $sent of $toSend changes'
      : '${history ? 'Downloading older records' : first ? 'Downloading the pharmacy' : 'Downloading'}… $received records';
}

/// The cloud stores a change made under a clock that runs ahead as at most 5 minutes from now (worker/syncrules.ts
/// storedAt). The copy here gets that time too once it is sent: with its own time, days ahead, it would win over every
/// later change made on other devices, on this phone only. A record changed again meanwhile waits for that change.
Future<void> _capTimes(AppDatabase db, List<OutboxRow> sent, int serverTime) async {
  // a little under the cloud's own limit, so this copy is never newer than the cloud's
  final cap = DateTime.fromMillisecondsSinceEpoch(serverTime, isUtc: true).add(const Duration(minutes: 4, seconds: 50)).toIso8601String();
  for (final (t, id) in {for (final e in sent) if (e.at.compareTo(cap) > 0) (e.t, e.id)}) {
    if ((await (db.select(db.outbox)..where((o) => o.t.equals(t) & o.id.equals(id))).get()).isNotEmpty) continue;
    await (db.update(db.tombstones)..where((x) => x.t.equals(t) & x.id.equals(id) & x.at.isBiggerThanValue(cap))).write(TombstonesCompanion(at: Value(cap)));
    final row = await (db.select(db.records)..where((r) => r.t.equals(t) & r.id.equals(id) & r.updatedAt.isBiggerThanValue(cap))).getSingleOrNull();
    if (row == null) continue;
    final rec = (jsonDecode(row.json) as Map).cast<String, Object?>();
    if (rec['_f'] case final Map<Object?, Object?> f) rec['_f'] = {for (final x in f.entries) x.key: '${x.value}'.compareTo(cap) > 0 ? cap : x.value};
    await (db.update(db.records)..where((r) => r.t.equals(t) & r.id.equals(id))).write(RecordsCompanion(json: Value(jsonEncode({...rec, 'updatedAt': cap})), updatedAt: Value(cap)));
  }
}

class SyncResult {
  const SyncResult({required this.sent, required this.refused, required this.received, required this.applied, required this.full, this.complete = true, this.requeued = 0, this.clockSkew = Duration.zero});
  final int sent, refused, received, applied;
  /// How far this phone's clock is ahead of the cloud's (its changes are timed by it: one far behind loses them).
  final Duration clockSkew;
  /// Queued during this run and still to be sent: everything after a cloud restore, or stock lines the cloud asked for.
  final int requeued;
  final bool full;
  /// false when the run stopped at its request limit with more to send or to fetch: the next run carries on.
  final bool complete;
}

/// Records per page asked for (stage 1 of the faster sync; worker/index.js MAX_PAGE).
const pullLimit = 10000;

/// Stage 2: a full download's core has every sale from the last days (today's cash-up, returns); src/sync.js CORE_DAYS.
const coreDays = 3;

/// Stage 3: ready-made chunks downloaded side by side (src/sync.js CHUNKS_AT_ONCE).
const chunksAtOnce = 6;

/// A push bigger than this goes compressed, to a cloud that says it reads that (src/sync.ts GZIP_FROM).
const gzipFrom = 16 * 1024;

/// A good answer that isn't the cloud's: the sign-in page of a Wi-Fi network, or a proxy's. To the person that is no connection.
const _notTheCloud = ApiFailure(ApiFailureKind.offline, 'This network answers instead of the RxPOS cloud (does the Wi-Fi ask you to sign in?).');

/// Our own cloud answers JSON even when something is wrong there; anything else came from somewhere on the way.
ApiFailure _odd(Object? answer) => answer is Map ? const ApiFailure(ApiFailureKind.server, 'The cloud sent an unexpected reply. Nothing was changed; it is tried again.') : _notTheCloud;

class SyncEngine {
  SyncEngine({required this.dio, required this.db, required this.cloudUrl, this.maxRequests = 100000, this.client});

  final Dio dio;
  final AppDatabase db;
  final String cloudUrl;
  final int maxRequests;

  /// Which app this is, for the owner's list of devices: {build, version, platform}.
  final Future<Map<String, Object?>> Function()? client;
  bool _gzipOk = false;

  /// Send everything waiting and download everything new. Throws [ApiFailure] (offline, sign in again, refused,
  /// cloud problem); everything confirmed before the failure stays done, and the next run continues from there.
  Future<SyncResult> run({void Function(SyncProgress)? onProgress}) async {
    var cfg = await SyncConfig.load(db);
    final tenant = await _tenant(), about = await client?.call();
    var clockSkew = Duration.zero, asked = 0, widerNow = false;
    // Faster sync, stage 4: the history kept on this device (This device → history kept; 0: everything). A longer
    // window downloads the pharmacy again with it (the older records arrive and merge); a shorter one, or the window
    // moving on at a new month, removes the older records from this device only, never in the cloud (src/sync.js).
    if (cfg.lastSync != null && await repairRefused(db)) {
      cfg = cfg.copyWith(fullPull: 0, fullInProgress: false, clearPhase: true, clearBalances: true);
      await cfg.save(db);
    }
    final want = windowStart(cfg.monthsKept);
    if (cfg.window != want) {
      final longer = want.isEmpty || (cfg.window.isNotEmpty && want.compareTo(cfg.window) < 0);
      cfg = cfg.copyWith(window: want, clearBalances: true, fullPull: longer ? 0 : null, fullInProgress: longer ? false : null, clearPhase: longer);
      await cfg.save(db);
      if (want.isNotEmpty && !longer) await pruneWindow(db, want);
    }
    final full = cfg.needsFullPull;
    final first = cfg.lastSync == null;
    // Faster sync, stage 2: a full download comes in phases: the core (medicines, stock, clients, staff, debts; the app
    // can be used once it is in), then the history (older cash sales, audit log, messages…), then what changed since
    // the core ended. A cloud without phases sends everything at once (src/sync.js, the same steps).
    if (full && !cfg.fullInProgress) {
      cfg = cfg.copyWith(cursor: 0, fullInProgress: true, phase: 'core', coreCursor: 0,
          cutoff: '${DateTime.now().toUtc().subtract(const Duration(days: coreDays)).toIso8601String().substring(0, 10)}T00:00:00.000Z'); // whole days (stage 3 chunks)
      await cfg.save(db);
    }
    // the figures brought forward are asked for at once, side by side with the records, so stock, debts and cash are right on
    // the first screen; asked for again at the end, for a change to an old record made meanwhile
    var early = full && cfg.window.isNotEmpty && cfg.windowBalances == null ? _balances(cfg.window, cfg.deviceId) : null, earlyUsed = false;
    var phase = full ? cfg.phase : null; // a download begun by an older version carries on without phases
    Future<List<List<OutboxRow>>> waiting() async => groupOutbox(await (db.select(db.outbox)..orderBy([(o) => OrderingTerm(expression: o.seq)])).get());
    // a change to an old record waits here: first see which days were closed meanwhile (closed_days.dart), then send
    var look = await oldChangesWait(db);
    var batches = look ? <List<OutboxRow>>[] : await waiting();
    var toSend = batches.fold(0, (a, b) => a + b.length);
    var cursor = cfg.cursor;
    var epoch = cfg.epoch;
    var i = 0, sent = 0, refused = 0, received = 0, applied = 0, requests = 0;
    var complete = false;
    // Faster sync, stage 1 (docs/SYNC-SPEED-PLAN.md): bigger pages (a cloud before it sends 2,500), and while one page
    // is being saved the next one is already on its way. The cursor is still saved with each page's records.
    var gone = <String>{}; // of the batch being sent: its record is no longer on this device
    Future<SyncReply> ask(int since, List<OutboxRow> batch) async => _post({
          'deviceId': cfg.deviceId, 'client': ?about, 'since': since, 'changes': await _toChanges(batch, batch.isEmpty ? null : gone = {}), 'v': 2, 'limit': pullLimit, if (full) 'all': true,
          if (phase == 'core' || phase == 'history') ...{'phase': phase, 'cutoff': cfg.cutoff},
          if (full && cfg.window.isNotEmpty) 'window': cfg.window, // stage 4: the cloud leaves out older history
        });
    // stage 4: an old record arrived or was removed (a balance entry before the window may have changed), so the
    // brought-forward figures are asked for again at the end
    var needBalances = false;
    void noteOld(List<RemoteChange> changes) {
      final w = cfg.window;
      if (w.isEmpty || needBalances) return;
      needBalances = changes.any((x) => windowed.contains(x.t) &&
          (x.deleted || x.rec == null || recordDate(x.rec!).compareTo(w) < 0 || '${x.rec!['refundedAt'] ?? ''}'.isNotEmpty && '${x.rec!['refundedAt']}'.compareTo(w) < 0));
    }
    Future<SyncReply>? ahead;
    final chunked = <String>{}; // phases whose ready-made chunks were tried
    try {
      while (requests++ < maxRequests) {
        // stage 3: at the start of a phase of a full download, take the cloud's ready-made chunks (several at once),
        // then page from the last one as before. Each chunk is saved with its position, so a cut-off run resumes.
        if (full && ahead == null && i >= batches.length && (phase == 'core' || phase == 'history') && chunked.add(phase!)) {
          // stage 4: with the window, so the chunks leave out the older history this device doesn't keep
          final win = {if (cfg.window.isNotEmpty) 'window': cfg.window};
          final list = await _snapshotList({'deviceId': cfg.deviceId, 'phase': phase, 'cutoff': cfg.cutoff, ...win});
          if (list != null && (epoch == null || list.epoch == epoch)) {
            epoch = list.epoch ?? epoch;
            final todo = [for (final ch in list.chunks) if (ch.$2 > cursor) ch];
            Future<List<RemoteChange>> get((int, int) ch) =>
                _snapshotChunk({'deviceId': cfg.deviceId, 'phase': phase, 'cutoff': cfg.cutoff, 'from': ch.$1, 'to': ch.$2, ...win});
            final inFlight = [for (final ch in todo.take(chunksAtOnce)) get(ch)..ignore()];
            for (var k = 0; k < todo.length; k++) {
              final changes = await inFlight[k];
              if (k + chunksAtOnce < todo.length) inFlight.add(get(todo[k + chunksAtOnce])..ignore());
              cursor = todo[k].$2;
              noteOld(changes);
              await db.transaction(() async {
                await _still(tenant);
                applied += await applyRemote(db, changes);
                cfg = cfg.copyWith(cursor: cursor, epoch: epoch);
                await cfg.save(db);
              });
              received += changes.length;
              onProgress?.call(SyncProgress(sent: sent, toSend: toSend, received: received, first: first, history: phase == 'history'));
            }
          }
        }
        final batch = i < batches.length ? batches[i] : const <OutboxRow>[];
        final reply = await (ahead ?? ask(cursor, batch));
        ahead = null;
        i++;
        // only downloading, and more to come: ask for the next page now, so it travels while this one is saved
        if (i >= batches.length && reply.more && reply.epoch == epoch && requests < maxRequests) {
          ahead = ask(reply.cursor, const []);
        }
        if (tenant != null && reply.tenant != null && reply.tenant != tenant) {
          throw const ApiFailure(ApiFailureKind.refused, 'The cloud answered for another pharmacy, so nothing was saved. Sign out and sign in again.');
        }
        if (reply.serverTime case final t?) clockSkew = DateTime.now().difference(DateTime.fromMillisecondsSinceEpoch(t));
        final restored = reply.epoch != null && epoch != null && reply.epoch != epoch;
        // a cloud without phases ignored the phase and sent everything in order: carry on as one plain download
        final plain = !restored && (phase == 'core' || phase == 'history') && reply.phase != phase;
        if (plain) phase = null;
        final refusedKeys = reply.refusedKeys.toSet();
        final staleKeys = reply.staleKeys.toSet();
        var moved = false;
        await db.transaction(() async {
          await _still(tenant);
          final back = <OutboxRow>{};
          if (batch.isNotEmpty) {
            for (final e in batch) {
              if (refusedKeys.contains('${e.t}|${e.id}')) {
                await db.into(db.rejectedOps).insert(RejectedOpsCompanion.insert(op: e.op, t: e.t, id: e.id, at: e.at,
                    reason: const Value('Refused by the cloud: no permission for this change, or it is too large.')));
                back.add(e);
                refused++;
              } else if (staleKeys.contains('${e.t}|${e.id}')) {
                // 2026-11 audit: the cloud had a newer copy (sent in this reply, so this device now matches); the change
                // that lost is listed for review, never dropped silently
                await db.into(db.rejectedOps).insert(RejectedOpsCompanion.insert(op: e.op, t: e.t, id: e.id, at: e.at,
                    reason: const Value("Not applied: the cloud has a newer copy of this record (is this device's clock behind?). The cloud's copy is now on this device.")));
                refused++;
              } else if (gone.contains('${e.t}|${e.id}')) {
                await db.into(db.rejectedOps).insert(RejectedOpsCompanion.insert(op: e.op, t: e.t, id: e.id, at: e.at, reason: const Value('record not found on this device')));
                refused++;
              }
              await (db.delete(db.outbox)..where((o) => o.seq.equals(e.seq))).go();
            }
            if (reply.serverTime case final t?) await _capTimes(db, batch, t);
            sent += batch.length;
            if (reply.wanted.isNotEmpty) asked += await _queueWanted(reply.wanted);
          }
          if (restored) {
            // the cloud was restored from a backup: download everything again from the start and merge
            epoch = reply.epoch;
            cursor = 0;
            if (phase != null) phase = 'core';
          } else {
            epoch = reply.epoch ?? epoch;
            noteOld(reply.changes);
            applied += await applyRemote(db, reply.changes);
            received += reply.changes.length;
            cursor = reply.cursor;
          }
          for (final e in back) {
            final reason = reply.refusedWhy['${e.t}|${e.id}'];
            var why = await putBackRefused(db, e);
            if (reason != null) {
              final own = await takeBack(db, e, reply.putBack.where((x) => x.t == e.t && x.id == e.id).firstOrNull, reason);
              if (reason != 'closed' || why == null) why = own;
            }
            if (why != null) await (db.update(db.rejectedOps)..where((x) => x.op.equals(e.op))).write(RejectedOpsCompanion(reason: Value(why)));
          }
          await forgetBefore(db, batch);
          // a restore also means: once the download is done, send everything this device holds again (see below)
          cfg = cfg.copyWith(cursor: cursor, epoch: epoch, resendAfterRestore: restored ? true : null,
              phase: phase, clearPhase: phase == null, coreCursor: restored ? 0 : null);
          // 2026-11 audit: this device now receives tables it did not before (someone with more permissions syncs from
          // it): their older records are behind the cursor, so the next run downloads everything again and merges
          if (reply.view != null && reply.view != cfg.view) {
            final wider = cfg.view != null && SyncConfig.widened(cfg.view, reply.view);
            widerNow |= wider;
            cfg = cfg.copyWith(view: reply.view, fullPull: wider ? 0 : null, fullInProgress: wider ? false : null, clearBalances: wider);
          }
          // the core is in: the history next, from the start; then what changed since the core ended
          if (!restored && i >= batches.length && !reply.more && (phase == 'core' || phase == 'history')) {
            moved = true;
            if (phase == 'core') {
              phase = 'history';
              cfg = cfg.copyWith(phase: phase, coreCursor: cursor, cursor: 0);
              cursor = 0;
            } else {
              phase = 'tail';
              cursor = cfg.coreCursor;
              cfg = cfg.copyWith(phase: phase, cursor: cursor);
            }
          }
          await cfg.save(db);
        });
        onProgress?.call(SyncProgress(sent: sent, toSend: toSend, received: received, first: first, history: phase == 'history' || phase == 'tail'));
        if (restored) continue;
        if (early != null && i >= batches.length && !reply.more) {
          final bf = await early; // the core (or everything) is in
          early = null;
          if (bf != null && bf.isNotEmpty && bf['W'] == cfg.window) {
            cfg = cfg.copyWith(balances: bf);
            await _keep(cfg, tenant);
            earlyUsed = true;
          }
        }
        if (i >= batches.length && !reply.more) {
          if (moved) continue; // on to the next phase
          if (look) {
            look = false;
            refused += await db.transaction(() async {
              await _still(tenant);
              return setAsideClosed(db);
            });
            batches = await waiting();
            toSend = batches.fold(0, (a, b) => a + b.length);
            i = 0;
            if (batches.isNotEmpty) continue;
          }
          complete = true;
          break;
        }
      }
    } finally {
      ahead?.ignore(); // stopped early (an error, or the request limit): the page asked for ahead is not used
    }
    // Stopped at the request limit with more to send or fetch: what arrived and the cursor are saved (after every
    // batch above), but the run is not finished, so it must not be recorded as done: no lastSync, and a full download
    // stays in progress so the next run resumes it instead of starting a normal sync from a half-downloaded pharmacy.
    if (!complete) return SyncResult(sent: sent, refused: refused, received: received, applied: applied, full: full, complete: false, requeued: asked, clockSkew: clockSkew);
    cfg = cfg.copyWith(lastSync: DateTime.now().toUtc().toIso8601String(), lastError: '', fullPull: full && !widerNow ? fullPullVersion : null, // (a role given more part-way: the next run downloads it all)
        fullInProgress: false, clearPhase: true);
    // stage 4: brought-forward figures for the window, when there are none yet or an old record changed
    if (cfg.window.isNotEmpty && (needBalances || earlyUsed || cfg.windowBalances == null)) {
      final bf = await _balances(cfg.window, cfg.deviceId);
      if (bf != null && bf.isNotEmpty) {
        cfg = cfg.copyWith(balances: bf);
      } else if (bf != null) {
        // a cloud or hub without them: this device keeps everything (downloaded again in full, merged)
        cfg = cfg.copyWith(window: '', historyMonths: 0, clearBalances: true, fullPull: 0, fullInProgress: false);
      } // null: no answer this time; asked again after the next sync
    }
    // step 7: once in sync, a device without a till number asks for one (document numbers, core/rules/doc_numbers.dart).
    // A cloud or hub without /api/till, or no answer: old-style numbers for now, asked again after the next sync.
    if (cfg.till == null) {
      try {
        final r = await dio.post<Object?>('${syncBase(cloudUrl)}/api/till', data: {'deviceId': cfg.deviceId});
        final n = r.data is Map ? (r.data as Map)['till'] : null;
        if (n is num && n > 0) cfg = cfg.copyWith(till: n.toInt());
      } catch (_) {/* not this time */}
    }
    if (cfg.resendAfterRestore) {
      await _still(tenant);
      // The cloud was restored from an older backup. Changes saved after that backup were acknowledged and left the
      // outbox, so the restored cloud lost them and nothing would send them again. Now that this device has merged
      // everything the cloud still has, queue every record, deletion and the settings once more, in one transaction
      // with clearing the flag. Each goes with its own updatedAt, so the cloud keeps whichever copy is newer
      // (last writer wins), and add-only rows are never changed: resending what the cloud already has does nothing.
      final queued = await _resendEverything(cfg);
      return SyncResult(sent: sent, refused: refused, received: received, applied: applied, full: full, complete: queued == 0, requeued: queued + asked, clockSkew: clockSkew);
    }
    await _keep(cfg, tenant);
    return SyncResult(sent: sent, refused: refused, received: received, applied: applied, full: full, requeued: asked, clockSkew: clockSkew);
  }

  /// This run's place in the download is saved only while the phone still holds the pharmacy it belongs to: in another
  /// one it would say "everything is here" before anything was.
  Future<void> _keep(SyncConfig cfg, String? tenant) => db.transaction(() async {
        await _still(tenant);
        await cfg.save(db);
      });

  Future<String?> _tenant() async => (await (db.select(db.kv)..where((x) => x.k.equals('tenant'))).getSingleOrNull())?.v;

  /// Does this phone still hold the pharmacy this run began with? What arrives late is never saved in another one's data.
  Future<void> _still(String? tenant) async {
    if (await _tenant() != tenant) throw const ApiFailure(ApiFailureKind.refused, 'This phone changed pharmacy while it was syncing. Nothing was mixed; it starts again.');
  }

  /// The cloud has a delivery but not its stock lines, and names them. The ones this phone still holds go up again (the cloud
  /// adds a stock line once, by its id) as one action, their batches first; ones already waiting are left alone.
  Future<int> _queueWanted(List<String> keys) async {
    final ids = {for (final k in keys) if (k.startsWith('movements|')) k.substring(10)}.toList();
    final waiting = {for (final o in await (db.select(db.outbox)..where((o) => o.t.equals('movements'))).get()) o.id};
    final moves = <RecordRow>[];
    for (var i = 0; i < ids.length; i += 500) {
      final part = ids.sublist(i, i + 500 > ids.length ? ids.length : i + 500);
      moves.addAll([for (final r in await (db.select(db.records)..where((x) => x.t.equals('movements') & x.id.isIn(part))).get()) if (!waiting.contains(r.id)) r]);
    }
    if (moves.isEmpty) return 0;
    final lots = {for (final m in moves) '${(jsonDecode(m.json) as Map)['batchId'] ?? ''}'}..remove('');
    final batches = <RecordRow>[];
    for (final id in lots) {
      final b = await (db.select(db.records)..where((x) => x.t.equals('batches') & x.id.equals(id))).getSingleOrNull();
      if (b != null) batches.add(b);
    }
    final txn = uid();
    for (final r in [...batches, ...moves]) {
      await db.into(db.outbox).insert(OutboxCompanion.insert(op: uid(), txn: txn, t: r.t, id: r.id, at: r.updatedAt ?? DateTime.now().toUtc().toIso8601String(), by: const Value('')));
    }
    return batches.length + moves.length;
  }

  static const _resendPage = 1000;

  /// Everything this device holds, into the outbox (one action per record), and [cfg] saved with the flag cleared.
  Future<int> _resendEverything(SyncConfig cfg) => db.transaction(() async {
        var n = 0;
        Future<void> queue(String t, String id, String at, {bool deleted = false, String? txn}) async {
          await db.into(db.outbox).insert(OutboxCompanion.insert(op: uid(), txn: txn ?? uid(), t: t, id: id, at: at, deleted: Value(deleted), by: const Value('')));
          n++;
        }

        final now = DateTime.now().toUtc().toIso8601String();
        final live = <String>{};
        // deliveries first, each as one action with its batches and stock lines (src/deliverystock.ts resendOrder): cut off
        // part-way, the cloud never has a delivery whose stock did not go in. Only the few fields that match them are read.
        final parts = <Map<String, Object?>>[
          for (final r in await db.customSelect(
            "SELECT t, id, updated_at, CASE t WHEN 'purchases' THEN json ELSE json_object('type', json_extract(json, '\$.type'), 'ref', json_extract(json, '\$.ref'), "
            "'productId', json_extract(json, '\$.productId'), 'batchId', json_extract(json, '\$.batchId')) END rec FROM records "
            "WHERE t IN ('purchases', 'batches') OR (t = 'movements' AND json_extract(json, '\$.type') IN ('Purchase', 'Purchase edit')) ORDER BY t, id").get())
            {'t': r.read<String>('t'), 'id': r.read<String>('id'), 'at': r.readNullable<String>('updated_at') ?? now, 'rec': jsonDecode(r.read<String>('rec'))},
        ];
        for (final (ch, txn) in resendOrder(parts, uid)) {
          live.add('${ch['t']}|${ch['id']}');
          await queue('${ch['t']}', '${ch['id']}', '${ch['at']}', txn: txn);
        }
        // read in pages (by primary key) so a large pharmacy is never loaded into memory at once
        for (var after = (t: '', id: ''), first = true;; first = false) {
          final q = db.select(db.records)
            ..orderBy([(x) => OrderingTerm(expression: x.t), (x) => OrderingTerm(expression: x.id)])
            ..limit(_resendPage);
          final a = after;
          if (!first) q.where((x) => x.t.isBiggerThanValue(a.t) | (x.t.equals(a.t) & x.id.isBiggerThanValue(a.id)));
          final page = await q.get();
          for (final r in page) {
            if (!live.add('${r.t}|${r.id}')) continue; // went with its delivery
            if (r.updatedAt == baseAt || (jsonDecode(r.json) as Map)['_base'] == true) continue; // an untouched built-in default or catalogue row
            await queue(r.t, r.id, r.updatedAt ?? now);
          }
          if (page.length < _resendPage) break;
          after = (t: page.last.t, id: page.last.id);
        }
        for (var after = (t: '', id: ''), first = true;; first = false) {
          final q = db.select(db.tombstones)
            ..orderBy([(x) => OrderingTerm(expression: x.t), (x) => OrderingTerm(expression: x.id)])
            ..limit(_resendPage);
          final a = after;
          if (!first) q.where((x) => x.t.isBiggerThanValue(a.t) | (x.t.equals(a.t) & x.id.isBiggerThanValue(a.id)));
          final page = await q.get();
          for (final x in page) {
            // a record deleted and later made again keeps its old tombstone: the record is what this device has now
            if (live.contains('${x.t}|${x.id}')) continue;
            await queue(x.t, x.id, x.at, deleted: true);
          }
          if (page.length < _resendPage) break;
          after = (t: page.last.t, id: page.last.id);
        }
        if (await (db.select(db.kv)..where((x) => x.k.equals('settings'))).getSingleOrNull() != null) await queue('settings', 'settings', now);
        await cfg.copyWith(resendAfterRestore: false).save(db);
        return n;
      });

  /// The changes to send for a group of outbox entries: one per record, its current version, with the latest op id
  /// (src/sync.js toChanges).
  /// [gone] is given the entries whose record is no longer here with no delete of it waiting: they can't be sent, and are
  /// listed for review, never counted as if the cloud had them.
  Future<List<Map<String, Object?>>> _toChanges(List<OutboxRow> entries, [Set<String>? gone]) async {
    final latest = <String, OutboxRow>{};
    for (final e in entries) {
      latest['${e.t}|${e.id}'] = e;
    }
    final out = <Map<String, Object?>>[];
    for (final e in latest.values) {
      if (e.deleted) {
        out.add({'t': e.t, 'id': e.id, 'deleted': true, 'at': e.at, 'op': e.op, 'by': ?e.by, 'g': e.txn});
      } else if (e.t == 'settings') {
        final row = await (db.select(db.kv)..where((x) => x.k.equals('settings'))).getSingleOrNull();
        if (row == null) continue;
        final rec = (jsonDecode(row.v) as Map).cast<String, Object?>();
        out.add({'t': 'settings', 'id': 'settings', 'rec': rec, 'at': rec['updatedAt'] ?? e.at, 'op': e.op, 'by': ?e.by, 'g': e.txn});
      } else {
        final r = await (db.select(db.records)..where((x) => x.t.equals(e.t) & x.id.equals(e.id))).getSingleOrNull();
        if (r == null) {
          final later = await (db.select(db.outbox)..where((o) => o.t.equals(e.t) & o.id.equals(e.id) & o.seq.isBiggerThanValue(e.seq))..limit(1)).get();
          if (later.isEmpty) gone?.add('${e.t}|${e.id}');
          continue; // removed since: its delete is a later entry
        }
        final rec = (jsonDecode(r.json) as Map).cast<String, Object?>()..remove('_base');
        out.add({'t': e.t, 'id': e.id, 'rec': rec, 'at': rec['updatedAt'] ?? e.at, 'op': e.op, 'by': ?e.by, 'g': e.txn});
      }
    }
    return out;
  }

  /// Stage 4: the cloud's brought-forward figures at window start [w]; {} when it has none (a hub or an older cloud:
  /// 404), null when there was no good answer this time (src/sync.js fetchBalances).
  Future<Map<String, Object?>?> _balances(String w, String deviceId) async {
    try {
      final res = await dio.post<Object?>('${syncBase(cloudUrl)}/api/balances', data: {'window': w, 'deviceId': deviceId},
          options: Options(validateStatus: (code) => code != null && (code < 300 || code == 404)));
      if (res.statusCode == 404) return const {};
      final d = res.data;
      return d is Map && d['W'] == w && d['stock'] is List ? d.cast<String, Object?>() : null;
    } catch (_) {
      return null;
    }
  }

  /// Stage 3: the ready-made chunks of a full download's phase (from, to), or null when the cloud has none (a hub,
  /// an older cloud, or any problem): the download then pages as before (src/sync.js snapshotList).
  Future<({String? epoch, List<(int, int)> chunks})?> _snapshotList(Map<String, Object?> body) async {
    try {
      final res = await dio.post<Object?>('${syncBase(cloudUrl)}/api/snapshot', data: body);
      final d = res.data;
      if (d is! Map || d['chunks'] is! List) return null;
      return (
        epoch: d['epoch']?.toString(),
        chunks: [for (final c in d['chunks'] as List) if (c is Map && c['from'] is num && c['to'] is num) ((c['from'] as num).toInt(), (c['to'] as num).toInt())],
      );
    } catch (_) {
      return null;
    }
  }

  /// One chunk's records (sent compressed; the HTTP client undoes it).
  Future<List<RemoteChange>> _snapshotChunk(Map<String, Object?> body) async {
    final Response<Object?> res;
    try {
      res = await dio.post<Object?>('${syncBase(cloudUrl)}/api/snapshot/chunk', data: body, options: Options(receiveTimeout: const Duration(seconds: 90)));
    } on DioException catch (e) {
      final f = e.error;
      throw f is ApiFailure ? f : const ApiFailure(ApiFailureKind.offline, 'No connection to the RxPOS cloud.');
    }
    final d = res.data;
    if (d is! Map || d['changes'] is! List) throw _odd(d);
    return [for (final x in d['changes'] as List) ?RemoteChange.tryParse(x)];
  }

  Future<SyncReply> _post(Map<String, Object?> body, {bool plain = false}) async {
    final Response<Object?> res;
    // a big push goes compressed, as plain bytes: the cloud recognises gzip itself (worker/body.ts)
    final text = !plain && _gzipOk && (body['changes']! as List).isNotEmpty ? utf8.encode(jsonEncode(body)) : const <int>[];
    final packed = text.length > gzipFrom;
    try {
      res = await dio.post<Object?>('${syncBase(cloudUrl)}/api/sync', data: packed ? Uint8List.fromList(gzip.encode(text)) : body,
          options: Options(receiveTimeout: const Duration(seconds: 45), contentType: packed ? 'application/octet-stream' : null));
      _gzipOk = res.data is Map && (res.data! as Map)['gzipUploads'] == true;
    } on DioException catch (e) {
      if (packed && const {400, 415}.contains(e.response?.statusCode)) {
        _gzipOk = false; // it turned out not to read it: this push again, as plain JSON
        return _post(body, plain: true);
      }
      final f = e.error;
      throw f is ApiFailure ? f : const ApiFailure(ApiFailureKind.offline, 'No connection to the RxPOS cloud.');
    }
    return SyncReply.parse(res.data) ??
        (throw _odd(res.data));
  }
}

/// Stage 4: remove from this device the history before window start [w] it no longer keeps (core/rules/history_window.dart
/// keeps; never in the cloud). Records with a change still waiting to be sent stay until it has gone. Returns how many.
Future<int> pruneWindow(AppDatabase db, String w) => db.transaction(() async {
      // only records dated before w can go (their date is one of these fields: recordDate), then the rule decides
      final old = await db.customSelect('''
SELECT t, id, json FROM records WHERE t IN (${windowed.map((t) => "'$t'").join(', ')})
  AND COALESCE(NULLIF(CAST(json_extract(json, '\$.date') AS TEXT), ''), NULLIF(CAST(json_extract(json, '\$.at') AS TEXT), ''),
      NULLIF(CAST(json_extract(json, '\$.startedAt') AS TEXT), ''), NULLIF(CAST(json_extract(json, '\$.createdAt') AS TEXT), ''), '') < ?
  AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.t = records.t AND o.id = records.id)''', variables: [Variable.withString(w)], readsFrom: {db.records, db.outbox}).get();
      var n = 0;
      for (final r in old) {
        final t = r.read<String>('t'), id = r.read<String>('id');
        if (keeps(t, (jsonDecode(r.read<String>('json')) as Map).cast<String, Object?>(), w)) continue;
        await (db.delete(db.records)..where((x) => x.t.equals(t) & x.id.equals(id))).go();
        n++;
      }
      return n;
    });
