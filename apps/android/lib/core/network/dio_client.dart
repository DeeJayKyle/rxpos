import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart' show Provider, StreamProvider;
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../config/app_config.dart';
import '../database/app_database.dart';
import '../speed/slow_net.dart' show noNetProvider;
import '../sync/sync_engine.dart' show syncBase;
import 'cloud_guard.dart';
import 'request_counter.dart';
import 'test_list.dart';
import 'interceptors.dart';
import 'pass.dart';

part 'dio_client.g.dart';

@Riverpod(keepAlive: true)
AppConfig appConfig(Ref ref) => const AppConfig();

/// The signed-in device's cloud token (set by sign-in, restored from the device database at start-up).
@Riverpod(keepAlive: true)
class AuthToken extends _$AuthToken {
  @override
  String? build() => null;

  void set(String? token) => state = token;
}

/// Keeps the phone's 15-minute pass fresh (pass.dart).
@Riverpod(keepAlive: true)
PassKeeper passKeeper(Ref ref) => PassKeeper(
      db: ref.watch(appDatabaseProvider),
      address: syncBase(ref.watch(appConfigProvider).cloudUrl),
      offline: () => ref.read(noNetProvider),
      onRenewed: (key) {
        if (ref.read(authTokenProvider) != null) ref.read(authTokenProvider.notifier).set(key);
      },
    );

/// The one HTTP client for the RxPOS cloud.
@Riverpod(keepAlive: true)
Dio dio(Ref ref) {
  final config = ref.watch(appConfigProvider);
  final dio = Dio(BaseOptions(
    baseUrl: config.cloudUrl,
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 60),
    contentType: Headers.jsonContentType,
    responseType: ResponseType.json,
  ));
  // the client and the keeper need each other: the client gives itself (a provider can't read what depends on it)
  final keeper = ref.watch(passKeeperProvider)..dio = () => dio;
  dio.interceptors.addAll([
    PassInterceptor(keeper, dio, () => (ref.read(authTokenProvider) ?? '').isNotEmpty),
    FailureInterceptor(),
    ref.watch(cloudGuardProvider), // it judges what would really leave, pass included; a refused request never does
    CountingInterceptor(ref.watch(requestCounterProvider)),
  ]);
  return dio;
}

/// Whether signing in with an account is possible in this build, on the cloud it is set to.
final cloudOpenProvider = Provider<bool>((ref) => cloudRefusal(Uri.parse(syncBase(ref.watch(appConfigProvider).cloudUrl)), listed: ref.watch(testPharmaciesProvider).isNotEmpty) == null);

/// The test pharmacies of this build (their web addresses).
final testPharmaciesProvider = Provider<List<String>>((_) => parseTestPharmacies(configuredTestPharmacies));

final testListProvider = Provider<TestList>((ref) => TestList(ref.watch(appDatabaseProvider), ref.watch(testPharmaciesProvider)));

/// The one guard every request to a cloud passes (cloud_guard.dart).
final cloudGuardProvider = Provider<CloudGuard>((ref) => CloudGuard(() => ref.read(authTokenProvider), list: ref.watch(testListProvider)));

/// Is the cloud this build is set to open to the listed pharmacies only (the live one), and not to any?
final listOnlyProvider = Provider<bool>((ref) => ref.watch(cloudGuardProvider).listOnly(Uri.parse(syncBase(ref.watch(appConfigProvider).cloudUrl))));

final requestCounterProvider = Provider<RequestCounter>((ref) {
  final c = RequestCounter(ref.watch(appDatabaseProvider));
  ref.onDispose(c.dispose);
  return c;
});

/// Today's requests to the cloud, as This Device shows them.
final requestDayProvider = StreamProvider<RequestDay>((ref) => ref.watch(requestCounterProvider).watch());

/// A client for the public services the app reads (weather, drug labels, fonts): silent while made-up data is open.
Dio outsideDio(Ref ref, [BaseOptions? options]) => Dio(options)..interceptors.add(MadeUpGuard(() => ref.read(authTokenProvider)));

final outsideDioProvider = Provider<Dio>(outsideDio);
