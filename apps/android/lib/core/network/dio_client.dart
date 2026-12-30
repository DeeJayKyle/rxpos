import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart' show Provider;
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../config/app_config.dart';
import 'cloud_guard.dart';
import 'interceptors.dart';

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
  dio.interceptors.addAll([
    CloudGuard(() => ref.read(authTokenProvider)), // first: a refused request never leaves the phone
    AuthInterceptor(() => ref.read(authTokenProvider)),
    RetryInterceptor(dio),
    FailureInterceptor(),
  ]);
  return dio;
}

/// Whether signing in with an account is possible in this build, on the cloud it is set to.
final cloudOpenProvider = Provider<bool>((ref) => cloudRefusal(Uri.parse(ref.watch(appConfigProvider).cloudUrl)) == null);

/// A client for the public services the app reads (weather, drug labels, fonts): silent while made-up data is open.
Dio outsideDio(Ref ref, [BaseOptions? options]) => Dio(options)..interceptors.add(MadeUpGuard(() => ref.read(authTokenProvider)));

final outsideDioProvider = Provider<Dio>(outsideDio);
