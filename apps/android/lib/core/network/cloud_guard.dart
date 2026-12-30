// The one place every request to a RxPOS cloud passes through: what this test build may talk to.
//   made-up data      nothing is ever sent
//   a local cloud     allowed (the shop's own network; the rule is server/netaddr.js)
//   the live cloud    closed in this build (it opens for the listed test pharmacies at the end of Stage 1)
//   anything else     refused
import 'package:dio/dio.dart';

import 'api_failure.dart';

/// The token of the made-up pharmacy's session (never a real pass: those start with "u.").
const madeUpToken = 'made-up';

/// Is this host name or IP address on a local network (not reachable from the internet)? Same as server/netaddr.js.
bool isLocalAddress(String host) {
  var h = host.trim().toLowerCase().replaceAll(RegExp(r'^\[|\]$'), '');
  if (h.isEmpty) return false;
  if (h == 'localhost' || ['.localhost', '.local', '.lan', '.home.arpa'].any(h.endsWith)) return true;
  if (h.startsWith('::ffff:')) h = h.substring(7);
  final m = RegExp(r'^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$').firstMatch(h);
  if (m != null) {
    final a = [for (var i = 1; i <= 4; i++) int.parse(m[i]!)];
    if (a.every((x) => x <= 255)) {
      final [p, q, _, _] = a;
      return p == 127 || p == 10 || (p == 172 && q >= 16 && q <= 31) || (p == 192 && q == 168) || (p == 169 && q == 254) || (p == 100 && q >= 64 && q <= 127);
    }
  }
  if (h.contains(':')) return h == '::1' || RegExp(r'^f[cd][0-9a-f]{2}:').hasMatch(h) || RegExp(r'^fe[89ab][0-9a-f]:').hasMatch(h);
  return !h.contains('.');
}

/// Why this build may not send a request to [uri], or null when it may. [token]: the signed-in session's pass.
String? cloudRefusal(Uri uri, {String? token}) {
  if (token == madeUpToken) return 'This is made-up data: nothing is sent.';
  if (isLocalAddress(uri.host)) return null;
  if (uri.host == 'rxposug.com' || uri.host.endsWith('.rxposug.com')) return 'This test build does not connect to the live RxPOS cloud yet. Use "Try with made-up data".';
  return 'This test build does not connect to ${uri.host.isEmpty ? 'that address' : uri.host}.';
}

/// First in the cloud client's chain, so a refused request never leaves the phone.
class CloudGuard extends Interceptor {
  CloudGuard(this.token);
  final String? Function() token;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    final why = cloudRefusal(options.uri, token: token());
    if (why == null) return handler.next(options);
    handler.reject(DioException(requestOptions: options, type: DioExceptionType.cancel, message: why, error: ApiFailure(ApiFailureKind.refused, why)));
  }
}

/// For the few public services the app reads (weather, drug labels, fonts): nothing at all goes out with made-up data.
class MadeUpGuard extends Interceptor {
  MadeUpGuard(this.token);
  final String? Function() token;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) => token() == madeUpToken
      ? handler.reject(DioException(requestOptions: options, type: DioExceptionType.cancel, message: 'This is made-up data: nothing is sent.'))
      : handler.next(options);
}
