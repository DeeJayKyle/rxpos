import 'package:dio/dio.dart';

import 'api_failure.dart';

/// Adds a fixed token to every call (the tests against a local cloud; the app itself uses pass.dart).
class AuthInterceptor extends Interceptor {
  AuthInterceptor(this.token);

  final String? Function() token;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    final t = token();
    if (t != null && t.isNotEmpty) options.headers['Authorization'] = 'Bearer $t';
    handler.next(options);
  }
}

/// Turns any failure into an [ApiFailure] with a plain message.
class FailureInterceptor extends Interceptor {
  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    if (err.error is ApiFailure) return handler.next(err); // already in plain words (the cloud guard's refusal)
    final status = err.response?.statusCode;
    final data = err.response?.data;
    final said = data is Map && data['error'] is String ? data['error'] as String : null;
    final ApiFailure f;
    if (status == null) {
      f = const ApiFailure(ApiFailureKind.offline, 'No connection to the RxPOS cloud. Work continues on this device.');
    } else if (status == 401) {
      f = ApiFailure(ApiFailureKind.signInAgain, said ?? 'Sign in again to keep syncing.', status: status);
    } else if (status >= 400 && status < 500) {
      f = ApiFailure(ApiFailureKind.refused, said ?? 'The cloud refused this ($status).', status: status);
    } else {
      f = ApiFailure(ApiFailureKind.server, said ?? 'The cloud had a problem ($status). It will be tried again.', status: status);
    }
    handler.next(err.copyWith(error: f, message: f.message));
  }
}
