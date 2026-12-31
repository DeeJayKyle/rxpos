// The cloud calls the till makes besides sync (src/cloud.js): which services are set up, Mobile Money payment
// requests to the customer's phone, and SMS.
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../rules/js.dart' show rec, recs;
import '../sync/sync_engine.dart';
import 'api_failure.dart';
import 'dio_client.dart';

/// Audit P2-7, option 1: set by the app shell. Before a call that acts as a person in the cloud, someone signed in with a
/// PIN, fingerprint or offline password on a device holding another person's token confirms with their own password
/// (it throws when they don't). Sync and the till's own calls never wait for it.
Future<void> Function()? personGuard;

/// Calls that act as a person in the cloud (the classic app marks the same ones `personal` in src/cloud.js).
bool personalCall(String path, {required bool post}) =>
    path.startsWith('/api/2fa') || path.startsWith('/api/sessions/') || path.startsWith('/api/calendar-link') || path.startsWith('/api/daily-stock-link') ||
    (post && (path.startsWith('/api/reports/send') || path.startsWith('/api/summary')));

class CloudApi {
  CloudApi(this._dio, this._base);
  final Dio _dio;
  final String _base;

  /// [plain]: every failure comes out as the [ApiFailure] itself, with its status.
  /// [passRefusals]: "sign in again" and "refused" come out as the [ApiFailure] itself (no point asking again).
  Future<Map<String, Object?>> _call(String path, {Object? body, Duration timeout = const Duration(seconds: 20), bool passRefusals = false, bool plain = false}) async {
    if (personalCall(path, post: body != null)) await personGuard?.call();
    try {
      final o = Options(sendTimeout: timeout, receiveTimeout: timeout);
      final res = body == null ? await _dio.get<Object?>('$_base$path', options: o) : await _dio.post<Object?>('$_base$path', data: body, options: o);
      final j = res.data;
      return j is Map ? j.cast<String, Object?>() : const {};
    } on DioException catch (e) {
      final f = e.error;
      if (plain && f is ApiFailure) throw f;
      if (passRefusals && f is ApiFailure && (f.kind == ApiFailureKind.signInAgain || f.kind == ApiFailureKind.refused)) throw f;
      throw Exception(e.message ?? 'No connection to the RxPOS cloud.');
    }
  }

  /// Which services the cloud has (mtn, airtel, sms … true when set up).
  Future<Map<String, Object?>> config() => _call('/api/config', timeout: const Duration(seconds: 8));

  /// Ask the customer's phone to approve a payment; returns the provider's reference to poll.
  Future<String> payRequest({required String provider, required String phone, required double amount, required String reference, required String note, Map<String, Object?>? basket, String? deviceId}) async {
    final j = await _call(
      '/api/pay/request',
      body: {'provider': provider, 'phone': phone, 'amount': amount, 'reference': reference, 'note': note, 'basket': ?basket, 'deviceId': ?deviceId},
      timeout: const Duration(seconds: 30),
    );
    return '${j['ref'] ?? ''}';
  }

  /// PENDING, SUCCESSFUL or FAILED, with txid / reason. Throws [ApiFailure] when the cloud says sign in again or refuses.
  Future<Map<String, Object?>> payStatus(String provider, String ref) =>
      _call('/api/pay/status?provider=$provider&ref=${Uri.encodeComponent(ref)}', passRefusals: true);

  /// The network asked about one request again, now: the payment as the cloud knows it.
  Future<Map<String, Object?>> payVerify(String provider, String ref) async =>
      rec((await _call('/api/payments/verify-status', body: {'provider': provider, 'ref': ref}, timeout: const Duration(seconds: 30), plain: true))['payment']);

  /// Requests the network has not settled yet; payments received with no sale.
  Future<List<Map<String, Object?>>> payPending() async => recs((await _call('/api/payments/pending', timeout: const Duration(seconds: 15)))['payments']);
  Future<List<Map<String, Object?>>> payOpen() async => recs((await _call('/api/pay/open'))['payments']);

  /// Which sale records a payment ({provider, ref, saleId, saleNumber}), or how it was handled ({…, note}). Refused (409)
  /// when the payment is already another sale's.
  Future<void> payLink(Map<String, Object?> body) => _call('/api/pay/link', body: body, plain: true);

  /// URA EFRIS: [what] is 'sale' (its fiscal receipt), 'refund' (apply for its credit note) or 'credit' (is it approved?).
  Future<Map<String, Object?>> efris(String what, String id) => _call('/api/efris/$what', body: {'id': id}, timeout: const Duration(seconds: 45), plain: true);
  Future<Map<String, Object?>> efrisStatus() => _call('/api/efris/status', timeout: const Duration(seconds: 10));
  Future<Map<String, Object?>> efrisTest() => _call('/api/efris/test', body: const {}, timeout: const Duration(seconds: 45));

  Future<void> sendSms(List<String> to, String message) => _call('/api/sms', body: {'to': to, 'message': message});

  /// Any other call: POST [body] to [path].
  Future<Map<String, Object?>> post(String path, Object body, {Duration timeout = const Duration(seconds: 60)}) => _call(path, body: body, timeout: timeout);
  Future<Map<String, Object?>> get(String path) => _call(path);

  /// An invoice page (JPEG data URL) read by two AI models in the cloud: supplier, invoiceNo, date, total, items, …
  Future<Map<String, Object?>> aiInvoice(String image, [String text = '']) => _call('/api/ai/invoice', body: {'image': image, if (text.isNotEmpty) 'text': text}, timeout: const Duration(seconds: 120));

  /// A prescription photo read by AI.
  Future<Map<String, Object?>> aiPrescription(String image) => _call('/api/ai/prescription', body: {'image': image}, timeout: const Duration(seconds: 90));

  /// A page read by Gemini, or by the cloud's other reader ([kind]: invoice or prescription). A prescription must be
  /// cropped to its medicines first (features/ai/presentation/crop_box.dart); both readers get the cropped picture.
  Future<Map<String, Object?>> aiScan(String kind, String image, [String text = '']) =>
      _call('/api/ai/scan', body: {'kind': kind, 'image': image, if (kind == 'prescription') 'cropped': true, if (text.isNotEmpty && kind != 'prescription') 'text': text}, timeout: const Duration(seconds: 90), plain: true);
  Future<Map<String, Object?>> aiVision(String kind, String image, [String text = '']) => _call('/api/ai/vision', body: {'mode': kind, 'image': image, if (text.isNotEmpty && kind != 'prescription') 'text': text}, timeout: const Duration(seconds: 120), plain: true);
  Future<Map<String, Object?>> aiDrugs(String mode, List<String> drugs) => _call('/api/ai/drug-info', body: {'mode': mode, 'drugs': drugs}, timeout: const Duration(seconds: 40), plain: true);

  /// The pharmacy's own RxPOS plan: what is paid, and a renewal by Mobile Money (worker/billing.ts)
  Future<Map<String, Object?>> billing() => _call('/api/billing', plain: true);
  Future<Map<String, Object?>> billingRenew(String provider, String phone) => _call('/api/billing/renew', body: {'provider': provider, 'phone': phone}, timeout: const Duration(seconds: 40), plain: true);
  Future<Map<String, Object?>> billingStatus(String id) => _call('/api/billing/status', body: {'id': id}, timeout: const Duration(seconds: 30), plain: true);

  /// The address of a file kept in the pharmacy's cloud.
  String fileUrl(String path) => path.startsWith('http') ? path : '$_base${path.startsWith('/') ? '' : '/'}$path';
}

final cloudApiProvider = Provider<CloudApi>((ref) => CloudApi(ref.watch(dioProvider), syncBase(ref.watch(appConfigProvider).cloudUrl)));

/// MTN or Airtel from a Ugandan number (like src/cloud.js guessNetwork).
String guessNetwork(String msisdn) {
  final local = msisdn.replaceFirst(RegExp(r'^256'), '').replaceFirst(RegExp(r'^0'), '');
  return RegExp(r'^(7[045]|20)').hasMatch(local) ? 'airtel' : 'mtn';
}

/// Waits for the customer to approve a Mobile Money request: every [every], up to [tries] times (React: 4 s × 45).
/// Returns the confirmed payment ({provider, phone, ref, txid}); throws with the reason otherwise. [cancelled] stops it.
Future<Map<String, Object?>> requestMomo(
  CloudApi api, {
  required String provider,
  required String phone,
  required double amount,
  required String pharmacy,
  Duration every = const Duration(seconds: 4),
  int tries = 45,
  bool Function()? cancelled,
  void Function(String ref)? onRef,
  Map<String, Object?>? basket,
  String? deviceId,
}) async {
  final reference = 'PP${DateTime.now().millisecondsSinceEpoch.toRadixString(36).toUpperCase()}';
  final ref = await api.payRequest(provider: provider, phone: phone, amount: amount, reference: reference, note: '$pharmacy payment', basket: basket, deviceId: deviceId);
  onRef?.call(ref);
  var failures = 0;
  for (var i = 0; i < tries; i++) {
    await Future<void>.delayed(every);
    if (cancelled?.call() ?? false) throw const MomoCancelled();
    final Map<String, Object?> s;
    try {
      s = await api.payStatus(provider, ref);
      failures = 0;
    } on ApiFailure {
      rethrow; // sign in again / refused: asking again will not help
    } catch (_) {
      // a dropped check is not "still waiting" for ever: after a few in a row, say so (the payment may have gone through)
      if (++failures >= maxStatusFailures) {
        throw Exception('Couldn’t check the payment status. Ask the customer whether the payment went through before charging again.');
      }
      continue;
    }
    final paid = momoAnswer(s, provider: provider, phone: phone, ref: ref);
    if (paid != null) return paid;
  }
  throw Exception('No answer from the customer’s phone. Try again or record the payment manually.');
}

/// What the network says about a request: the confirmed payment, or null while it waits. Throws [MomoOver] when that
/// request can no longer pay for this sale.
Map<String, Object?>? momoAnswer(Map<String, Object?> s, {required String provider, required String phone, required String ref}) {
  if (s['status'] == 'SUCCESSFUL') {
    if ('${s['saleId'] ?? ''}'.isNotEmpty) throw MomoOver('This payment is already recorded as sale ${s['saleNumber'] ?? s['saleId']} on another till.');
    return {'provider': provider, 'phone': phone, 'ref': ref, 'txid': '${s['txid'] ?? ''}'};
  }
  if (s['status'] == 'FAILED') throw MomoOver('The customer declined or the payment failed${(s['reason'] ?? '') == '' ? '' : ': ${s['reason']}'}');
  return null;
}

/// The request is settled and cannot pay for this sale: a new one may be sent.
class MomoOver implements Exception {
  const MomoOver(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Status checks that may fail in a row before the cashier is told the status couldn't be checked.
const maxStatusFailures = 3;

class MomoCancelled implements Exception {
  const MomoCancelled();
}
