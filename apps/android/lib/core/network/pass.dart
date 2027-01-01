// Renewable sign-ins (src/session.ts). The cloud gives this phone a short pass (15 minutes) and a renewal key that works
// once. A pass about to run out is renewed before the next call: a new pass and the next key come back and are saved
// before they are used. Offline, or when the cloud can't be reached, the phone keeps working with what it has.
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;

import '../database/app_database.dart';

/// Asked for at sign-in; a cloud from before renewal ignores it and sends a long pass.
const sessionVersion = 2;
const renewEarly = Duration(minutes: 2);

/// A request marked with this goes out as it is: no pass added, none renewed.
const withoutPass = 'without-pass';

/// Where the sign-in and the pharmacy link are kept (kv); each holds token, refresh and sid.
const passPlaces = ['session', 'link'];

/// When a pass runs out (milliseconds), read from its body; 0 when it can't be read.
int passExpiry(String? key) {
  final parts = (key ?? '').split('.');
  if (parts.length < 2 || parts.first != 'u') return 0;
  try {
    final p = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts[1].replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')))));
    return p is Map && p['exp'] is num ? (p['exp'] as num).toInt() : 0;
  } catch (_) {
    return 0;
  }
}

typedef Pass = ({String key, String refresh, String sid});

class PassKeeper {
  PassKeeper({required this.db, this.dio, required this.address, this.onRenewed, this.offline, DateTime Function()? now}) : _now = now ?? clock.now;
  final AppDatabase db;
  Dio Function()? dio;

  /// The cloud's address (the server itself, never the website).
  final String address;
  final void Function(String key)? onRenewed;

  /// The phone has no network at all: nothing is renewed then (src/session.ts). The renewal key works once, so a renewal is
  /// only sent when its answer can arrive.
  final bool Function()? offline;
  final DateTime Function() _now;

  Future<Pass?>? _inflight;
  DateTime? _renewedAt;

  static bool renewable(Pass? p) => p != null && p.refresh.isNotEmpty && p.key.startsWith('u.');

  /// The pass this phone holds (signed in, or kept with the pharmacy after signing out).
  Future<Pass?> held() async {
    final rows = {for (final r in await (db.select(db.kv)..where((x) => x.k.isIn(passPlaces))).get()) r.k: r.v};
    for (final k in passPlaces) {
      final v = rows[k];
      if (v == null) continue;
      final j = (jsonDecode(v) as Map).cast<String, Object?>();
      return (key: '${j['token'] ?? ''}', refresh: '${j['refresh'] ?? ''}', sid: '${j['sid'] ?? ''}');
    }
    return null;
  }

  /// A pass good for at least two more minutes, renewed if needed; [refused]: the cloud refused this one, renew even so.
  /// Never throws. An ended sign-in keeps its old pass, so the next call says "sign in again".
  Future<String?> fresh({String? refused}) async {
    final p = await held();
    if (p == null || !renewable(p) || (offline?.call() ?? false)) return p?.key;
    if (refused != null) {
      if (p.key != refused) return p.key; // renewed by another call a moment ago
    } else {
      if (passExpiry(p.key) - _now().millisecondsSinceEpoch >= renewEarly.inMilliseconds) return p.key;
      // a phone whose clock runs ahead sees every pass as ending: it asks again only when the cloud refuses one
      final last = _renewedAt;
      if (last != null && _now().difference(last).abs() < const Duration(minutes: 12)) return p.key;
    }
    return (await (_inflight ??= _renew(p).whenComplete(() => _inflight = null)) ?? p).key;
  }

  Future<Pass?> _renew(Pass p) async {
    try {
      final res = await _post({'refresh': p.refresh});
      final j = res.data is Map ? (res.data as Map).cast<String, Object?>() : const <String, Object?>{};
      if (res.statusCode == 200 && j['token'] is String && j['refresh'] is String) {
        _renewedAt = _now();
        final next = (key: j['token']! as String, refresh: j['refresh']! as String, sid: '${j['sid'] ?? p.sid}');
        await _save(p, next);
        onRenewed?.call(next.key);
        return next;
      }
      if (res.statusCode == 409) {
        final now = await held(); // the background work of this app renewed it a moment ago: use what it saved
        return now != null && now.refresh != p.refresh ? now : null;
      }
      if (res.statusCode == 401 || res.statusCode == 403) await _save(p, (key: p.key, refresh: '', sid: '')); // ended: sign in again
      return null;
    } on DioException {
      return null; // offline or too slow: renewed on a later call
    }
  }

  Future<Response<Object?>> _post(Map<String, Object?> body) => dio!().post<Object?>('$address/api/token/refresh',
      data: body, options: Options(validateStatus: (_) => true, receiveTimeout: const Duration(seconds: 45), extra: const {withoutPass: true}));

  /// Only where the phone still holds [was]: not signed out, or signed in as someone else, while the renewal was on its way.
  Future<void> _save(Pass was, Pass next) => db.transaction(() async {
        for (final r in await (db.select(db.kv)..where((x) => x.k.isIn(passPlaces))).get()) {
          final j = (jsonDecode(r.v) as Map).cast<String, Object?>();
          if (j['token'] != was.key) continue;
          await (db.update(db.kv)..where((x) => x.k.equals(r.k))).write(KvCompanion(v: Value(jsonEncode({...j, 'token': next.key, 'refresh': next.refresh, 'sid': next.sid}))));
        }
      });

  /// End a sign-in in the cloud that this phone no longer uses. Never fails the caller.
  Future<void> end(String refresh) async {
    if (refresh.isEmpty) return;
    try {
      await _post({'refresh': refresh, 'end': true});
    } catch (_) {}
  }
}

/// Puts the pass on every cloud call, renewed first when it is about to run out; refused once, it is renewed and the call
/// sent again, once. A call that brings its own Authorization, or is marked [withoutPass], is left alone.
class PassInterceptor extends Interceptor {
  PassInterceptor(this.keeper, this.dio, this.signedIn);
  final PassKeeper keeper;
  final Dio dio;

  /// Is anyone signed in now?
  final bool Function() signedIn;
  static const _own = 'pass-added', _again = 'pass-again';

  @override
  Future<void> onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    if (options.extra[withoutPass] != true && (options.extra[_own] == true || !options.headers.containsKey('Authorization')) && signedIn()) {
      final key = await keeper.fresh();
      if (key != null && key.isNotEmpty) {
        options.headers['Authorization'] = 'Bearer $key';
        options.extra[_own] = true;
      }
    }
    handler.next(options);
  }

  Future<Response<Object?>?> _retry(RequestOptions o) async {
    if (o.extra[_own] != true || o.extra[_again] == true) return null;
    final was = '${o.headers['Authorization']}'.replaceFirst('Bearer ', '');
    final key = await keeper.fresh(refused: was);
    if (key == null || key == was) return null;
    o.extra[_again] = true;
    return dio.fetch<Object?>(o);
  }

  @override
  Future<void> onResponse(Response<Object?> response, ResponseInterceptorHandler handler) async {
    if (response.statusCode != 401) return handler.next(response);
    try {
      handler.next(await _retry(response.requestOptions) ?? response);
    } on DioException catch (e) {
      handler.reject(e);
    }
  }

  @override
  Future<void> onError(DioException err, ErrorInterceptorHandler handler) async {
    if (err.response?.statusCode != 401) return handler.next(err);
    try {
      final r = await _retry(err.requestOptions);
      r == null ? handler.next(err) : handler.resolve(r);
    } on DioException catch (e) {
      handler.next(e);
    }
  }
}
