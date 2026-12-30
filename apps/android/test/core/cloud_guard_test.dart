// What this build may talk to: nothing with made-up data, a local cloud, and never the live cloud (Stage 0).
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/config/app_config.dart';
import 'package:rxpos/core/network/api_failure.dart';
import 'package:rxpos/core/network/cloud_guard.dart';
import 'package:rxpos/core/network/dio_client.dart';

class _Wire implements HttpClientAdapter {
  final sent = <Uri>[];
  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<List<int>>? body, Future<void>? cancel) async {
    sent.add(o.uri);
    return ResponseBody.fromString('{}', 200, headers: {'content-type': ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  test('local addresses are told apart as server/netaddr.js does', () {
    for (final h in ['localhost', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.9.9', '192.168.1.20', '169.254.1.1', '100.64.0.1', '::1', '[::1]', 'fd12::1', 'fe80::1', '::ffff:192.168.0.2', 'frontdesk', 'shop.local', 'hub.lan']) {
      expect(isLocalAddress(h), isTrue, reason: h);
    }
    for (final h in ['', 'rxposug.com', 'api.rxposug.com', '8.8.8.8', '172.32.0.1', '192.169.1.1', '100.128.0.1', '2001:db8::1', '10.0.0.999', '127.0.0.1.example.com']) {
      expect(isLocalAddress(h), isFalse, reason: h);
    }
  });

  test('every request of the real cloud client is judged before it leaves', () async {
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(db.close);
    Future<(Object?, List<Uri>)> send(String cloud, {String? token, String path = '/api/login'}) async {
      final c = ProviderContainer(overrides: [appConfigProvider.overrideWithValue(AppConfig(cloudUrl: cloud)), appDatabaseProvider.overrideWithValue(db)]);
      addTearDown(c.dispose);
      final wire = _Wire(), dio = c.read(dioProvider)..httpClientAdapter = wire;
      if (token != null) c.read(authTokenProvider.notifier).set(token);
      try {
        await dio.post<Object?>('$cloud$path');
        return (null, wire.sent);
      } on DioException catch (e) {
        return (e.error, wire.sent);
      }
    }

    for (final url in [AppConfig.defaultCloud, 'https://rxposug.com', 'https://www.rxposug.com', 'http://api.rxposug.com', 'https://example.com']) {
      final (error, sent) = await send(url);
      expect(error, isA<ApiFailure>().having((f) => f.kind, 'kind', ApiFailureKind.refused), reason: url);
      expect(sent, isEmpty, reason: url);
    }
    expect((await send('http://192.168.1.5:8791')).$2, hasLength(1));
    expect((await send('http://192.168.1.5:8791', token: madeUpToken)).$2, isEmpty, reason: 'made-up data is never sent, even to a local cloud');
  });

  test('weather, drug labels and fonts are silent with made-up data', () async {
    final c = ProviderContainer();
    addTearDown(c.dispose);
    final wire = _Wire(), dio = c.read(outsideDioProvider)..httpClientAdapter = wire;
    await dio.get<Object?>('https://example.com/a');
    c.read(authTokenProvider.notifier).set(madeUpToken);
    await expectLater(dio.get<Object?>('https://example.com/b'), throwsA(isA<DioException>()));
    expect(wire.sent.map((u) => u.path), ['/a']);
  });
}
