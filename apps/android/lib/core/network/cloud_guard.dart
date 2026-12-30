// The one place every request to a RxPOS cloud passes through: what this test build may talk to.
//   made-up data      nothing is ever sent
//   a local cloud     allowed (the shop's own network; the rule is server/netaddr.js)
//   the live cloud    only for the test pharmacies on this build's list (test_list.dart)
//   anything else     refused
// The live line, pictures, sounds and files opened in another app do not go through the cloud client: they ask
// [CloudGuard.refusal] themselves.
import 'dart:convert';

import 'package:dio/dio.dart';

import 'api_failure.dart';
import 'test_list.dart';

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

/// Why this build may not talk to the cloud at [uri] at all, or null when it may. [token]: the signed-in session's pass;
/// [listed]: this build has test pharmacies.
String? cloudRefusal(Uri uri, {String? token, bool listed = false}) {
  if (token == madeUpToken) return 'This is made-up data: nothing is sent.';
  if (isLocalAddress(uri.host)) return null;
  if (uri.scheme == 'https' || uri.scheme == 'wss') {
    if (uri.host == 'api.rxposug.com' && listed) return null;
  }
  if (uri.host == 'rxposug.com' || uri.host.endsWith('.rxposug.com')) return 'This test build has no test pharmacies, so it does not connect to the live RxPOS cloud. Use "Try with made-up data".';
  return 'This test build does not connect to ${uri.host.isEmpty ? 'that address' : uri.host}.';
}

/// The pharmacy a pass is for (its "tn"), or '' when it can't be read.
String passTenant(String? key) {
  final parts = (key ?? '').split('.');
  if (parts.length < 2 || parts.first != 'u') return '';
  try {
    return '${(jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts[1].replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', ''))))) as Map)['tn'] ?? ''}';
  } catch (_) {
    return '';
  }
}

/// Last in the cloud client's chain, so it judges exactly what would leave the phone; a refused request never does.
class CloudGuard extends Interceptor {
  CloudGuard(this.token, {this.list, bool Function(Uri uri)? listOnly}) : listOnly = listOnly ?? ((u) => !isLocalAddress(u.host));
  final String? Function() token;
  final TestList? list;

  /// Is this address open to listed pharmacies only? (the live cloud; tests ask the same of a local one)
  final bool Function(Uri uri) listOnly;

  static const _signIn = {'/api/login', '/api/password/forgot', '/api/password/reset'}, _anyone = {'/api/health', '/api/google-client'};

  /// Why a request may not leave the phone, or null when it may. [authorization]: its header, if it has one.
  Future<String?> refusal(Uri uri, {Object? body, String? authorization}) async {
    final list = this.list, listed = list != null && list.addresses.isNotEmpty;
    final why = cloudRefusal(uri, token: token(), listed: listed);
    if (why != null || !listOnly(uri)) return why;
    if (!listed) return 'This test build has no test pharmacies.';
    final path = uri.path;
    if (_anyone.contains(path)) return null;
    if (_signIn.contains(path)) {
      // without the pharmacy's address the cloud would look the email up in every pharmacy (worker/index.ts, pharmacyLogin)
      return body is Map && body['tenant'] is String && list.addresses.contains(body['tenant']) ? null : 'Choose one of the test pharmacies on this build\'s list.';
    }
    // a sign-in that was just refused here ends in the cloud, whichever pharmacy it was for
    if (path == '/api/token/refresh' && body is Map && body['end'] == true) return null;
    final held = await list.held();
    if (held.why != null) return held.why;
    if (authorization != null) {
      // only a person's pass, and only one for this pharmacy (never a pharmacy sync key)
      if (passTenant(authorization.replaceFirst('Bearer ', '')) != held.tenant) return 'This sign-in is not for the test pharmacy on this phone, so nothing is sent. Sign in with your password again.';
    } else if (path != '/api/token/refresh' && !path.startsWith('/api/files/') && path != '/api/live') {
      return 'Sign in to a test pharmacy first.';
    }
    if (path.startsWith('/api/files/') && path.split('/').elementAtOrNull(3) != held.tenant) return 'That file belongs to another pharmacy.';
    return null;
  }

  @override
  Future<void> onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    String? why;
    try {
      why = await refusal(options.uri, body: options.data, authorization: options.headers['Authorization'] as String?);
    } catch (_) {
      why = 'This phone could not check which pharmacy it holds, so nothing was sent.'; // never sent on a doubt
    }
    if (why == null) return handler.next(options);
    handler.reject(DioException(requestOptions: options, type: DioExceptionType.cancel, message: why, error: ApiFailure(ApiFailureKind.refused, why)));
  }
}

/// For the few public services the app reads (weather, drug labels, fonts): nothing at all goes out with made-up data.
class MadeUpGuard extends Interceptor {
  MadeUpGuard(this.token);
  final String? Function() token;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    final why = token() == madeUpToken
        ? 'This is made-up data: nothing is sent.'
        : options.uri.host == 'rxposug.com' || options.uri.host.endsWith('.rxposug.com')
            ? 'The RxPOS cloud is reached through its own client only.'
            : null;
    why == null ? handler.next(options) : handler.reject(DioException(requestOptions: options, type: DioExceptionType.cancel, message: why));
  }
}
