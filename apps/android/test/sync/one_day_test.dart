// One simulated day of a busy till, and what it costs the shared cloud: the app's own sync, live line and pass renewal on
// a clock that jumps ahead. All pharmacies share the cloud's daily allowance (root MAINTENANCE.md, section 10).
import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/live/live_connection.dart';
import 'package:rxpos/core/network/dio_client.dart';
import 'package:rxpos/core/network/request_counter.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

class _Cloud implements HttpClientAdapter {
  _Cloud({required this.live});
  final bool live;
  int changes = 0, renewals = 0;
  final calls = <String, int>{};

  String _pass() => 'u.${base64Url.encode(utf8.encode(jsonEncode({'sub': 'u1', 'tn': 't1', 'exp': clock.now().add(const Duration(minutes: 15)).millisecondsSinceEpoch}))).replaceAll('=', '')}.s$renewals';

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    final p = o.uri.path;
    calls[p] = (calls[p] ?? 0) + 1;
    ResponseBody r(Object b, [int s = 200]) => ResponseBody.fromString(jsonEncode(b), s, headers: {'content-type': ['application/json']});
    switch (p) {
      case '/api/login':
        return r({'token': _pass(), 'refresh': 'r0', 'sid': 's1', 'tenant': 't1', 'slug': 'sample-one', 'pharmacy': 'Sample One', 'user': {'id': 'u1', 'name': 'Tia Sample', 'email': 'tia@test.rx', 'role': 'admin'}});
      case '/api/token/refresh':
        renewals++;
        return r({'token': _pass(), 'refresh': 'r$renewals', 'sid': 's1'});
      case '/api/live-ticket':
        return live ? r({'ticket': 't'}) : r({'error': 'not here'}, 404);
      case '/api/sync':
        final sent = ((o.data as Map)['changes'] as List).length;
        changes += sent;
        return r({'v': 2, 'epoch': 1, 'cursor': changes, 'changes': const <Object?>[], 'more': false, 'tenant': 't1', 'gzip': 1});
      case '/api/balances':
        return r({'W': (o.data as Map)['window'], 'asOf': 1, 'stock': const <Object?>[], 'customer': const <String, Object?>{}});
      case '/api/till':
        return r({'till': 1});
      default:
        return r({'error': 'not here'}, 404);
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  setUp(() => PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.2.0', buildNumber: '5', buildSignature: ''));

  Future<(RequestDay, _Cloud, int waiting)> day(WidgetTester tester, {required bool live}) async {
    final db = AppDatabase(NativeDatabase.memory()), cloud = _Cloud(live: live);
    final line = StreamController<Object?>.broadcast();
    ProviderContainer app({required bool auto}) {
      final c = ProviderContainer(overrides: [
        appDatabaseProvider.overrideWithValue(db),
        syncAutomaticallyProvider.overrideWithValue(auto),
        liveOnProvider.overrideWithValue(auto),
        appConfigProvider.overrideWithValue(const AppConfig(cloudUrl: 'http://192.168.1.10:8790')),
        liveConnectProvider.overrideWithValue((url, onSend) async {
          if (!live) throw StateError('no line');
          onSend((m) => scheduleMicrotask(() => line.add('pong')));
          return line.stream;
        }),
      ]);
      c.read(dioProvider).httpClientAdapter = cloud;
      return c;
    }

    // the password is hashed in another isolate, so signing in runs in real time; the day itself on the simulated clock
    await tester.runAsync(() async {
      final c = app(auto: false);
      await c.read(sessionControllerProvider.future);
      expect(await c.read(sessionControllerProvider.notifier).signIn(email: 'tia@test.rx', password: 'made-up-pass'), isA<SignedIn>());
      await Future<void>.delayed(const Duration(milliseconds: 200)); // its lists have read what they were reading, in real time
      await c.read(requestCounterProvider).flush();
      c.dispose();
      await Future<void>.delayed(const Duration(milliseconds: 200)); // and closed them
    });
    // on to 08:00 the next morning, whatever the time this runs at: the counter starts again at midnight
    final t = clock.now();
    await tester.pump(DateTime(t.year, t.month, t.day + 1, 8).difference(t));
    cloud.calls.clear();
    final c = app(auto: true);
    await c.read(sessionControllerProvider.future);
    c
      ..listen(syncControllerProvider, (_, _) {})
      ..listen(liveProvider, (_, _) {});
    final store = RecordStore(db);
    // 08:00 to 21:00: a sale every 4 minutes here, and something saved on another device every 3 minutes
    for (var m = 0; m < 13 * 60; m++) {
      if (m % 4 == 0) await store.update((d) => d.put('sales', {'id': 'sale-$m', 'number': 'R$m', 'date': clock.now().toUtc().toIso8601String(), 'total': 1000, 'items': const <Object?>[]}));
      if (live && m % 3 == 0) line.add(jsonEncode({'type': 'changed'}));
      await tester.pump(const Duration(minutes: 1));
    }
    final waiting = (await db.select(db.outbox).get()).length;
    // the evening in a pocket: the app is hidden and Android has not stopped it yet
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    for (var m = 0; m < 2 * 60; m++) {
      await tester.pump(const Duration(minutes: 1));
    }
    final d = c.read(requestCounterProvider).now;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    c.dispose();
    await tester.pump(const Duration(minutes: 2));
    await line.close();
    await db.close();
    return (d, cloud, waiting);
  }

  testWidgets('with the live connection a phone makes about 3,000 requests a day', (tester) async {
    final (d, cloud, waiting) = await day(tester, live: true);
    debugPrint('A day with the live connection: ${d.total} ${d.counts}');
    expect(waiting, 0, reason: 'every sale was sent');
    expect(cloud.changes, greaterThanOrEqualTo(195));
    expect(d.total, inInclusiveRange(1500, 3300));
    expect(d.slowed, isFalse);
    expect(cloud.renewals, inInclusiveRange(55, 75), reason: 'a 15-minute pass, renewed two minutes early');
    expect(d.total, cloud.calls.values.fold(0, (a, b) => a + b) + 1, reason: 'the live line itself is the one request the client does not make');
  });

  testWidgets('without it the phone slows down after 6,000, and every sale still goes', (tester) async {
    final (d, cloud, waiting) = await day(tester, live: false);
    debugPrint('A day without it: ${d.total} ${d.counts}');
    expect(waiting, 0);
    expect(cloud.changes, greaterThanOrEqualTo(195));
    expect(d.slowed, isTrue);
    expect(d.total, lessThan(7500));
  });
}
