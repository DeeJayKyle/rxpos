// How many requests this phone made to the cloud today, by kind, and the last one that failed. All pharmacies share one
// daily allowance (root MAINTENANCE.md, section 10), so above [slowFrom] in a day this test build looks for changes only
// once a minute. Sending never waits for it.
import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Variable;

import '../database/app_database.dart';
import 'api_failure.dart';

const requestsKey = 'device:requests';
const slowFrom = 6000;

/// What a request is for, in the words This Device uses.
String requestKind(String path) => switch (path) {
      '/api/sync' => 'Sync',
      '/api/login' || '/api/logout' || '/api/token/refresh' || '/api/password/forgot' || '/api/password/reset' => 'Sign-in',
      '/api/live' || '/api/live-ticket' => 'Live connection',
      '/api/balances' || '/api/till' || '/api/history' => 'Download',
      _ when path.startsWith('/api/snapshot') => 'Download',
      _ when path.startsWith('/api/files') => 'Files',
      _ => 'Other',
    };

class RequestDay {
  const RequestDay({required this.day, this.counts = const {}, this.problem = ''});
  final String day;
  final Map<String, int> counts;

  /// The last request that failed today: "14:05 Sync: No connection…"; '' when none did.
  final String problem;

  int get total => counts.values.fold(0, (a, b) => a + b);
  bool get slowed => total > slowFrom;
}

class RequestCounter {
  RequestCounter(this.db);
  final AppDatabase db;
  RequestDay _saved = const RequestDay(day: '');
  Map<String, int> _new = {};
  String? _problem;
  Timer? _timer;
  bool _read = false;
  final _changes = StreamController<RequestDay>.broadcast();

  static String _today() => clock.now().toIso8601String().substring(0, 10);

  /// Today as far as known now.
  RequestDay get now {
    final old = _saved.day == _today() ? _saved : RequestDay(day: _today());
    return RequestDay(day: old.day, problem: _problem ?? old.problem, counts: {for (final k in {...old.counts.keys, ..._new.keys}) k: (old.counts[k] ?? 0) + (_new[k] ?? 0)});
  }

  /// Today, and again whenever it is saved.
  Stream<RequestDay> watch() async* {
    await flush();
    yield now;
    yield* _changes.stream;
  }

  void count(String path) {
    final k = requestKind(path);
    _new[k] = (_new[k] ?? 0) + 1;
    _later();
  }

  void failed(String path, String why) {
    final t = clock.now();
    _problem = '${'${t.hour}'.padLeft(2, '0')}:${'${t.minute}'.padLeft(2, '0')} ${requestKind(path)}: $why';
    _later();
  }

  /// Nothing is kept after closing: a request still on its way must not start the timer again
  void _later() => _closed ? null : _timer ??= Timer(const Duration(seconds: 5), () => unawaited(flush()));

  /// Adds what was counted since to what the phone keeps (the app and its background work each add their own).
  Future<void> flush() async {
    _timer?.cancel();
    _timer = null;
    final add = _new, problem = _problem, day = _today();
    if (_read && add.isEmpty && problem == null) return;
    _new = {};
    _problem = null;
    try {
      await db.transaction(() async {
        final row = await db.customSelect('SELECT v FROM kv WHERE k = ?', variables: [const Variable<String>(requestsKey)]).getSingleOrNull();
        final j = row == null ? const <String, Object?>{} : (jsonDecode(row.read<String>('v')) as Map).cast<String, Object?>();
        final same = j['day'] == day, was = same ? (j['n'] as Map).cast<String, int>() : const <String, int>{};
        final n = {for (final k in {...was.keys, ...add.keys}) k: (was[k] ?? 0) + (add[k] ?? 0)};
        final next = RequestDay(day: day, counts: n, problem: problem ?? (same ? '${j['problem'] ?? ''}' : ''));
        if (add.isNotEmpty || problem != null) {
          await db.customStatement('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', [requestsKey, jsonEncode({'day': day, 'n': n, 'problem': next.problem})]);
        }
        _saved = next;
      });
      _read = true;
    } catch (_) {
      // not saved now: counted again with the next ones
      for (final e in add.entries) {
        _new[e.key] = (_new[e.key] ?? 0) + e.value;
      }
      _problem ??= problem;
    }
    if (!_changes.isClosed) _changes.add(now);
  }

  bool _closed = false;
  void dispose() {
    _closed = true;
    _timer?.cancel();
    _changes.close();
  }
}

/// After the guard in the cloud client's chain: only what really leaves is counted.
class CountingInterceptor extends Interceptor {
  CountingInterceptor(this.counter);
  final RequestCounter counter;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    counter.count(options.uri.path);
    handler.next(options);
  }

  @override
  void onResponse(Response<Object?> response, ResponseInterceptorHandler handler) {
    final s = response.statusCode ?? 0;
    if (s >= 400) counter.failed(response.requestOptions.uri.path, response.data is Map && (response.data as Map)['error'] is String ? '${(response.data as Map)['error']}' : 'the cloud answered $s');
    handler.next(response);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    final f = err.error;
    counter.failed(err.requestOptions.uri.path, f is ApiFailure ? f.message : err.message ?? err.type.name);
    handler.next(err);
  }
}
