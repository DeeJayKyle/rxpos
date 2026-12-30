// URA EFRIS: the queue that gets every sale its fiscal receipt and every refund its credit note (src/efrisqueue.tsx). The
// cloud fiscalises a sale from its own copy, so the sale is synced first; the cloud answers a sale it already did with the
// same receipt, so two tills on the same queue never make two. Nothing is asked of the cloud when nothing waits.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/network/api_failure.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/efris.dart';
import '../../../core/rules/js.dart';
import '../../auth/application/session_controller.dart';
import '../../sync_status/application/sync_controller.dart';
import 'momo_recovery.dart' show momoCloudProvider;

final efrisQueueProvider = NotifierProvider<EfrisQueue, int>(EfrisQueue.new);

/// The state counts the passes that brought a fiscal receipt.
class EfrisQueue extends Notifier<int> {
  static const every = Duration(minutes: 1);
  bool _busy = false, _on = false;
  Timer? _soon;

  @override
  int build() {
    _on = ref.watch(momoCloudProvider) && efrisOn(ref.watch(settingsProvider).value?.raw);
    if (!_on) return 0;
    final first = Timer(const Duration(seconds: 5), pass), timer = Timer.periodic(every, (_) => pass());
    ref.onDispose(() {
      first.cancel();
      timer.cancel();
      _soon?.cancel();
    });
    return 0;
  }

  /// After a sale or a refund.
  void kick() {
    if (!_on) return;
    _soon?.cancel();
    _soon = Timer(Duration.zero, pass);
  }

  Future<void> pass() async {
    if (_busy || !_on) return;
    _busy = true;
    try {
      final store = ref.read(recordStoreProvider), can = await ref.read(permissionsProvider.future), settings = await store.settingsRecord();
      final sales = await store.rows('sales'), fiscal = await store.rows('fiscal'), now = DateTime.now().millisecondsSinceEpoch;
      final fresh = can.contains('pos.sell') || can.contains('pos.wholesale') ? unfiscalised(settings: settings, sales: sales, fiscal: fiscal, now: now) : const <Rec>[];
      final credits = can.contains('sales.refund') ? creditsToDo(settings: settings, sales: sales, fiscal: fiscal, now: now) : (apply: const <Rec>[], check: const <Rec>[]);
      if (fresh.isEmpty && credits.apply.isEmpty && credits.check.isEmpty) return;
      await ref.read(syncControllerProvider.notifier).runNow(); // the new sales reach the cloud first
      var changed = 0;
      final api = ref.read(cloudApiProvider);
      Future<bool> each(List<Rec> list, String what) async {
        for (final x in list.take(10)) {
          try {
            if ((await api.efris(what, '${x['id']}'))['fiscal'] != null) changed++;
          } catch (e) {
            if ('${e is ApiFailure ? e.message : e}'.toLowerCase().contains('not reached the cloud yet')) continue; // that sale syncs first
            return false; // offline, or the cloud or URA is down: the next pass
          }
        }
        return true;
      }

      if (await each(fresh, 'sale') && await each(credits.apply, 'refund')) await each(credits.check, 'credit');
      if (changed > 0) {
        await ref.read(syncControllerProvider.notifier).runNow(); // and their fiscal receipts come back
        state++;
      }
    } catch (_) {
      // the next pass
    } finally {
      _busy = false;
    }
  }

  /// An automatic print waits, at most [most], for the sale's fiscal number, so the slip carries its FDN and QR. Offline
  /// it prints at once and says the fiscal receipt is still to come.
  Future<void> waitFor(String saleId, {Duration most = const Duration(seconds: 15)}) async {
    if (!_on || ref.read(syncControllerProvider).state == SyncState.offline) return;
    final store = ref.read(recordStoreProvider), until = DateTime.now().add(most);
    while (DateTime.now().isBefore(until) && await store.get('fiscal', saleId) == null) {
      await Future<void>.delayed(const Duration(milliseconds: 500));
    }
  }
}
