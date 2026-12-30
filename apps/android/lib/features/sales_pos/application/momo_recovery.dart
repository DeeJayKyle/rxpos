// Mobile Money received but not recorded (src/pages/POS.tsx, worker/payments.ts): the till closed after the customer
// approved. The cloud keeps every request with its basket. While a till is open it asks every 2 minutes for payments
// received with no sale: one this device already saved is linked to its sale; the rest are shown, and a person records
// the sale from the saved basket or marks the payment handled. One payment, one sale: the cloud refuses a second link.
import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/record_store.dart';
import '../../../core/network/api_failure.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/js.dart';
import '../../auth/application/session_controller.dart';
import '../../madeup/madeup.dart';

const _linksKey = 'pay-links';

/// This till is signed in to a cloud (the made-up pharmacy has none).
final momoCloudProvider = Provider<bool>((ref) {
  final s = ref.watch(sessionControllerProvider).value;
  return s != null && !s.madeUp;
});

String momoName(Object? provider) => provider == 'airtel' ? 'Airtel Money' : 'MTN MoMo';

class MomoOpen extends Notifier<List<Rec>> {
  bool _busy = false;

  @override
  List<Rec> build() {
    if (!ref.watch(momoCloudProvider)) return const [];
    final t = Timer.periodic(const Duration(minutes: 2), (_) => look());
    ref.onDispose(t.cancel);
    Future.microtask(look);
    return const [];
  }

  Future<List<Rec>> _queued() async {
    try {
      return recs(jsonDecode(await ref.read(deviceValueProvider(_linksKey).future) ?? '[]'));
    } catch (_) {
      return const [];
    }
  }

  Future<void> _keep(List<Rec> links) =>
      ref.read(deviceValueProvider(_linksKey).notifier).set(links.isEmpty ? null : jsonEncode(links.length > 50 ? links.sublist(links.length - 50) : links));

  static bool _later(ApiFailure f) => f.kind == ApiFailureKind.offline || f.kind == ApiFailureKind.server || f.kind == ApiFailureKind.signInAgain;

  /// Asks the cloud once. Offline, or a role that doesn't sell: nothing changes.
  Future<void> look() async {
    if (_busy) return;
    _busy = true;
    try {
      final api = ref.read(cloudApiProvider), store = ref.read(recordStoreProvider), queued = await _queued();
      if (queued.isNotEmpty) {
        final sent = <Object?>{};
        for (final l in queued) {
          try {
            await api.payLink(l);
            sent.add(l['ref']);
          } on ApiFailure catch (f) {
            if (!_later(f)) sent.add(l['ref']); // refused: asking again will not help
          }
        }
        await _keep([for (final l in await _queued()) if (!sent.contains(l['ref'])) l]);
      }
      final left = <Rec>[];
      for (final p in await api.payOpen()) {
        final s = (await store.where('sales', r'momo.ref', '${p['ref']}')).where((x) => rec(x['momo'])['provider'] == p['provider']).firstOrNull;
        if (s != null) {
          await link({'provider': p['provider'], 'ref': p['ref'], 'saleId': s['id'], 'saleNumber': s['number']}); // saved here, the link was lost
        } else {
          left.add(p);
        }
      }
      if (ref.mounted) state = left;
    } catch (_) {
      /* offline, refused, or the till was closed meanwhile */
    } finally {
      _busy = false;
    }
  }

  /// Tells the cloud which sale records a payment; kept on this device and sent again when the cloud can't be reached.
  /// Returns what to tell the person when the payment is already another sale's.
  Future<String?> link(Rec l) async {
    try {
      await ref.read(cloudApiProvider).payLink(l);
    } on ApiFailure catch (f) {
      if (f.status == 409) return '${f.message} Check Sales History for a second sale of the same payment.';
      if (_later(f)) await _keep([for (final x in await _queued()) if (x['ref'] != l['ref']) x, l]);
    }
    return null;
  }

  /// The payment is taken for this sale id before the sale is saved. Throws the cloud's refusal.
  Future<void> claim(Rec p, String saleId) async {
    try {
      await ref.read(cloudApiProvider).payLink({'provider': p['provider'], 'ref': p['ref'], 'saleId': saleId});
    } on ApiFailure catch (f) {
      if (f.status == 409) done(p);
      rethrow;
    }
  }

  Future<void> handled(Rec p, String note) async {
    await ref.read(cloudApiProvider).payLink({'provider': p['provider'], 'ref': p['ref'], 'note': note});
    done(p);
  }

  void done(Rec p) => state = [for (final x in state) if (x['ref'] != p['ref']) x];
}

final momoOpenProvider = NotifierProvider.autoDispose<MomoOpen, List<Rec>>(MomoOpen.new);
