import 'dart:async';

import 'package:clock/clock.dart';
import 'package:drift/drift.dart' show TableInfo;
import 'package:flutter/widgets.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../core/crash/crash_reports.dart';
import '../../../core/data/record_store.dart';
import '../../../core/live/live_up.dart';
import '../../../core/database/app_database.dart';
import '../../../core/network/api_failure.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/sync/background_send.dart' show backgroundSendingProvider;
import '../../../core/sync/sync_config.dart';
import '../../../core/sync/sync_engine.dart';
import '../../../core/utils/backoff.dart';
import '../../auth/application/session_controller.dart';
import '../../madeup/madeup.dart';

part 'sync_controller.g.dart';

/// The states shown in the top bar (docs/ARCHITECTURE.md §3.7).
enum SyncState { signedOut, syncing, synced, offline, needsAttention, signInAgain }

class SyncStatus {
  const SyncStatus({required this.state, this.pending = 0, this.rejected = 0, this.lastSync, this.error, this.progress, this.first = false, this.history = false, this.clockSkew = Duration.zero, this.slowed = false});
  final SyncState state;

  /// Many requests today: this phone looks for changes once a minute until tomorrow.
  final bool slowed;
  /// The first download of the pharmacy on this device (it has never synced, or that download was interrupted).
  final bool first;
  /// Faster sync, stage 2: the core is in and the app can be used; older records are still downloading.
  final bool history;
  final int pending, rejected;
  /// How far this phone's clock is ahead of the cloud's.
  final Duration clockSkew;
  final String? lastSync, error, progress;

  String get label => switch (state) {
        SyncState.signedOut => 'On this device',
        SyncState.syncing => progress ?? 'Syncing…',
        SyncState.synced => pending > 0 ? '$pending waiting' : slowed ? 'Synced · checks once a minute today' : 'Synced',
        SyncState.offline => pending > 0 ? 'Offline · $pending waiting' : 'Offline',
        SyncState.needsAttention => 'Needs attention',
        SyncState.signInAgain => 'Sign in again',
      };
}

/// Whether sync runs on its own (timers, after each change). Tests switch it off and call [SyncController.runNow].
@Riverpod(keepAlive: true)
bool syncAutomatically(Ref ref) => true;

@Riverpod(keepAlive: true)
SyncEngine syncEngine(Ref ref) =>
    SyncEngine(dio: ref.watch(dioProvider), db: ref.watch(appDatabaseProvider), cloudUrl: ref.watch(appConfigProvider).cloudUrl, client: thisApp);

Map<String, Object?>? _app;

/// This app, for the owner's list of devices (never compared with today's app: its own name).
Future<Map<String, Object?>> thisApp() async {
  if (_app != null) return _app!;
  try {
    final p = await PackageInfo.fromPlatform();
    return _app = {'build': int.tryParse(p.buildNumber) ?? 0, 'version': p.version, 'platform': 'Android app (new, test)'};
  } catch (_) {
    return const {'build': 0, 'version': '', 'platform': 'Android app (new, test)'};
  }
}

/// Runs sync (src/sync.ts, src/store.tsx): 0.4 s after a change, 1.5 s at most while changes keep coming; every 30 s while the
/// live connection works, every 5 s without it, every 60 s in the background; at once when the app comes back; after a
/// failure 2 s, doubling to 60 s, ± half. A refused sign-in stops it until the person signs in again.
@Riverpod(keepAlive: true)
class SyncController extends _$SyncController {
  static const active = Duration(seconds: 5), live = Duration(seconds: 30), background = Duration(seconds: 60);
  static const pushSoon = Duration(milliseconds: 400), pushAtMost = Duration(milliseconds: 1500);
  Timer? _timer, _push;
  DateTime? _pushSince, _lastRun;
  Future<SyncStatus>? _current;
  bool _again = false, _inBackground = false;
  int _failures = 0, _missed = 0;

  @override
  SyncStatus build() {
    final session = ref.watch(sessionControllerProvider).value;
    final auto = ref.watch(syncAutomaticallyProvider);
    ref.onDispose(() {
      _timer?.cancel();
      _push?.cancel();
    });
    _failures = _missed = 0;
    final closed = ref.read(backgroundSendingProvider), real = session != null && !session.madeUp;
    if (auto) unawaited((real ? closed.on() : closed.off()).catchError((_) {})); // sending with the app closed is an extra: never in the way
    if (session == null || session.madeUp) return const SyncStatus(state: SyncState.signedOut); // made-up data never syncs
    if (auto) {
      final sub = ref.read(recordStoreProvider).saved.listen((_) => _changed());
      final life = AppLifecycleListener(
        onResume: () {
          _inBackground = false;
          final last = _lastRun;
          last == null || clock.now().difference(last) > const Duration(seconds: 3) ? pull() : _schedule();
        },
        onHide: () {
          _inBackground = true;
          _schedule();
        },
      );
      ref.listen(liveUpProvider, (_, _) => _schedule());
      ref.onDispose(() {
        sub.cancel();
        life.dispose();
      });
      Future.microtask(runNow);
    }
    return const SyncStatus(state: SyncState.syncing);
  }

  /// Something was saved here: send it soon, together with what follows straight after.
  void _changed() {
    final now = clock.now(), since = _pushSince ??= now, left = pushAtMost - now.difference(since);
    _push?.cancel();
    _push = Timer(left < Duration.zero ? Duration.zero : left < pushSoon ? left : pushSoon, () {
      _pushSince = null;
      pull();
    });
  }

  /// Sync without being asked by a person: not while the sign-in is refused (that waits for the person).
  void pull() {
    if (state.state != SyncState.signInAgain) unawaited(runNow());
  }

  /// This phone has made many requests today (request_counter.dart): it looks for changes once a minute.
  bool get _slowed => ref.read(requestCounterProvider).now.slowed;

  /// Another device saved something. On a slowed phone the next look, at most a minute after the last, brings it.
  void heard() {
    if (!_slowed) return pull();
    if (_current == null && _timer?.isActive != true) _schedule();
  }

  Future<({int pending, int rejected})> _counts() async {
    final db = ref.read(appDatabaseProvider);
    Future<int> n(TableInfo t) async => (await db.customSelect('SELECT count(*) n FROM ${t.actualTableName}').getSingle()).read<int>('n');
    return (pending: await n(db.outbox), rejected: await n(db.rejectedOps));
  }

  /// Sync now. Asked for while a sync runs, it goes round once more and answers when that is done.
  Future<SyncStatus> runNow() {
    if (ref.read(sessionControllerProvider).value?.madeUp ?? true) return Future.value(state);
    if (_current case final c?) {
      _again = true;
      return c;
    }
    return _current = _rounds().whenComplete(() => _current = null);
  }

  Future<SyncStatus> _rounds() async {
    _timer?.cancel();
    do {
      _again = false;
      await _round();
    } while (_again && _failures == 0);
    _again = false;
    _schedule();
    return state;
  }

  Future<void> _round() async {
    _lastRun = clock.now();
    final before = state;
    try {
      final cfg = await SyncConfig.load(ref.read(appDatabaseProvider));
      final first = cfg.lastSync == null || cfg.fullInProgress;
      final later = cfg.fullInProgress && (cfg.phase == 'history' || cfg.phase == 'tail'); // resumed after the core
      state = SyncStatus(state: SyncState.syncing, lastSync: cfg.lastSync, pending: state.pending, rejected: state.rejected, first: first, history: later);
      final result = await ref.read(syncEngineProvider).run(
          onProgress: (p) => state = SyncStatus(state: SyncState.syncing, progress: p.label, lastSync: cfg.lastSync, first: first, history: p.history));
      if (!result.complete || result.requeued > 0) _again = true; // more to do: carry on straight away
      _failures = _missed = 0;
      final c = await _counts();
      final done = await SyncConfig.load(ref.read(appDatabaseProvider));
      state = SyncStatus(state: SyncState.synced, pending: c.pending, rejected: c.rejected, lastSync: done.lastSync, clockSkew: result.clockSkew, slowed: _slowed);
      unawaited(ref.read(crashReportsProvider).flush()); // crash reports waiting on this device go up too
    } on ApiFailure catch (f) {
      _failures++;
      _missed = f.kind == ApiFailureKind.offline ? _missed + 1 : 0;
      // one miss on a working connection (a dropped request, a phone changing networks) is not "Offline": it is tried again
      // in 2 s and what the bar said stays
      if (_blip) {
        final c = await _counts();
        state = SyncStatus(state: before.state == SyncState.synced ? SyncState.synced : SyncState.syncing, pending: c.pending, rejected: c.rejected, lastSync: before.lastSync, first: before.first, history: before.history);
        return;
      }
      await _failed(
          switch (f.kind) {
            ApiFailureKind.offline => SyncState.offline,
            ApiFailureKind.signInAgain => SyncState.signInAgain,
            _ => SyncState.needsAttention,
          },
          f.message);
    } catch (e, st) {
      // anything else (a bad record, a database error): show it, report it, and try again later instead of stopping
      _failures++;
      _missed = 0;
      unawaited(ref.read(crashReportsProvider).report(e, st));
      await _failed(SyncState.needsAttention, 'Sync stopped on an unexpected error; trying again shortly.');
    }
  }

  bool get _blip => _missed > 0 && (_missed < 2 || ref.read(liveUpProvider));

  /// After a failed round: record [message] and show [to]. Never throws, so the next round is always scheduled.
  Future<void> _failed(SyncState to, String message) async {
    var c = (pending: state.pending, rejected: state.rejected);
    String? lastSync = state.lastSync;
    try {
      c = await _counts();
      final db = ref.read(appDatabaseProvider);
      final cfg = await SyncConfig.load(db);
      lastSync = cfg.lastSync;
      await cfg.copyWith(lastError: message).save(db);
    } catch (_) {/* the database itself failed: show what we had */}
    state = SyncStatus(state: to, pending: c.pending, rejected: c.rejected, lastSync: lastSync, error: message);
  }

  void _schedule() {
    _timer?.cancel();
    if (!ref.read(syncAutomaticallyProvider) || state.state == SyncState.signInAgain || state.state == SyncState.signedOut) return;
    _timer = Timer(_failures == 0 ? nextPull(background: _inBackground, live: ref.read(liveUpProvider), slowed: _slowed) : _blip ? const Duration(seconds: 2) : backoff(_failures), pull);
  }

  static Duration nextPull({required bool background, required bool live, bool slowed = false}) => background || slowed ? SyncController.background : live ? SyncController.live : active;

  /// How much history this phone keeps (This device; months, 0: everything), taken up by the sync that follows
  Future<SyncStatus> keepHistory(int months) async {
    await _current;
    final db = ref.read(appDatabaseProvider);
    await (await SyncConfig.load(db)).copyWith(historyMonths: months).save(db);
    return runNow();
  }

  /// "Download everything again" (Sync & storage).
  Future<SyncStatus> downloadEverything() async {
    await _current; // a sync running now saves its position when it ends: ask after that
    await SyncConfig.requestFullPull(ref.read(appDatabaseProvider));
    return runNow();
  }
}
