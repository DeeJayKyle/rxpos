import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/delivery_stock.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/line_colors.dart';
import '../../auth/application/session_controller.dart';
import '../../madeup/madeup.dart';
import '../../stock/domain/delivery.dart';
import '../../stock/domain/purchase_edit.dart';
import '../../sync_status/application/sync_controller.dart';

/// The deliveries whose stock never went in (src/deliverystock.ts): id → the missing lines. With a history window the
/// older ones are not judged: their stock lines are not on this phone.
final deliveriesMissingProvider = FutureProvider.autoDispose<Map<String, List<Rec>>>((ref) async {
  final store = ref.watch(recordStoreProvider);
  // the stock index: again when stock moves
  final (win, purchases, _) = await (ref.watch(balanceWindowProvider.future), ref.watch(tableProvider('purchases').future), ref.watch(stockIndexProvider.future)).wait;
  final w = win?.w ?? '';
  return deliveriesMissing(purchases, [...await store.where('movements', 'type', 'Purchase'), ...await store.where('movements', 'type', 'Purchase edit')], w);
});

/// "2 lines of this delivery never added their stock" (src/components/MissingStock.tsx), in View and in Edit. Stock must
/// never go in twice: the phone syncs first, the lines are worked out again when saving and must be the ones the person
/// saw, and each restored line has the same id on every device.
class MissingStockCard extends ConsumerStatefulWidget {
  const MissingStockCard({super.key, required this.purchaseId, this.onDone});
  final String purchaseId;
  final VoidCallback? onDone;
  @override
  ConsumerState<MissingStockCard> createState() => _MissingStockCardState();
}

class _MissingStockCardState extends ConsumerState<MissingStockCard> {
  bool _busy = false;

  Future<bool> _upToDate() async {
    if (ref.read(sessionControllerProvider).value?.madeUp ?? true) return true; // nowhere else the stock could be
    final r = await ref.read(syncControllerProvider.notifier).runNow();
    if (r.state == SyncState.synced) return true;
    if (mounted) say(context, 'Connect to the internet first, so the stock can’t go in twice.', error: true);
    return false;
  }

  Future<void> _putBack(PharmacySettings st) async {
    setState(() => _busy = true);
    final store = ref.read(recordStoreProvider);
    var number = '';
    try {
      if (!await _upToDate()) return;
      final cur = await store.get('purchases', widget.purchaseId);
      if (!mounted) return;
      final lines = (await ref.read(deliveriesMissingProvider.future))[widget.purchaseId] ?? const <Rec>[];
      if (cur == null || lines.isEmpty || !mounted) return;
      number = '${cur['number']}';
      final byHand = [for (final t in ['Adjustment', 'Inventory edit', 'Stock count']) ...await store.where('movements', 'type', t)];
      final counted = raisedSince(cur, lines, byHand).map((l) => l['name']).join(', ');
      if (!mounted) return;
      final one = lines.length == 1;
      if (!await confirmAction(context, 'Put back the stock of $number?',
          '${lines.length} ${one ? 'line' : 'lines'} of this delivery never added ${one ? 'its' : 'their'} stock. It goes in dated ${showDate(cur['date'])}, worth ${st.money(missingValue(lines))} at the delivery’s costs. Compare with the shelf first.',
          'Yes, put the stock back', no: 'Not now', effects: [
            if (counted.isNotEmpty) 'Check first: $counted had stock added by hand since this delivery, so it may be in already',
            for (final l in lines)
              '${l['name']}: ${jsText(num0(l['qty']))} × ${st.money(num0(l['cost']))}, batch ${truthy(l['batch']) ? l['batch'] : '—'}, expiry ${truthy(l['expiry']) ? showDate(l['expiry']) : '—'}',
          ]) || !mounted) {
        return;
      }
      final user = ref.read(sessionControllerProvider).value?.userName ?? '';
      final done = await putStockBack(store, cur, lines, mayEdit: (ref.read(permissionsProvider).value ?? const {}).contains('purchases.edit'), user: user, settings: st, todayDay: today());
      if (!mounted) return;
      if (!done) return say(context, 'This delivery’s stock has just changed. Nothing was added: look at it again.', error: true);
      say(context, 'The stock of $number is in');
      widget.onDone?.call();
    } catch (e) {
      if (mounted) say(context, 'The stock of $number was NOT put back: $e', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _right(Rec cur, List<Rec> lines) async {
    if (!await confirmAction(context, 'Is the stock of ${cur['number']} right already?',
        'Say yes only if the shelf and RxPOS agree, for example after a stock count. Nothing is added to stock, and this delivery is not flagged again.', 'Yes, stock is right', no: 'Go back') || !mounted) {
      return;
    }
    try {
      await stockIsRight(ref.read(recordStoreProvider), cur, lines, user: ref.read(sessionControllerProvider).value?.userName ?? '');
      if (!mounted) return;
      say(context, '${cur['number']} is marked as checked');
      widget.onDone?.call();
    } on DeliveryProblem catch (e) {
      if (mounted) say(context, 'Not saved: ${e.message}', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final lines = ref.watch(deliveriesMissingProvider).value?[widget.purchaseId] ?? const <Rec>[], st = ref.watch(settingsProvider).value;
    final cur = (ref.watch(tableProvider('purchases')).value ?? const []).where((p) => p['id'] == widget.purchaseId).firstOrNull;
    if (lines.isEmpty || st == null || cur == null) return const SizedBox();
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, receives = can.contains('stock.receive'), one = lines.length == 1;
    return Container(
      key: const Key('missing-stock'),
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: context.tones.warnSoft, borderRadius: BorderRadius.circular(10)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.warning_amber_rounded, color: context.tones.warn, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text.rich(TextSpan(children: [
            TextSpan(text: '${lines.length} ${one ? 'line' : 'lines'} of this delivery never added ${one ? 'its' : 'their'} stock', style: const TextStyle(fontWeight: FontWeight.w700)),
            TextSpan(text: ' (${st.money(missingValue(lines))} at cost). First open RxPOS on the device that received it${truthy(cur['receivedBy']) ? ' (${cur['receivedBy']})' : ''} and let it sync.'
                '${receives ? '' : ' Someone who may receive stock can put it back.'}'),
          ]))),
        ]),
        if (receives || can.contains('purchases.edit')) const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 4, children: [
          if (receives) FilledButton(key: const Key('put-stock-back'), onPressed: _busy ? null : () => _putBack(st), child: Text(_busy ? 'Checking…' : 'Put the stock back')),
          if (can.contains('purchases.edit')) TextButton(key: const Key('stock-is-right'), onPressed: _busy ? null : () => _right(cur, lines), child: const Text('Stock is right already')),
        ]),
      ]),
    );
  }
}

/// The mark on a delivery's row whose stock (or part of it) never went in
class NoStockMark extends StatelessWidget {
  const NoStockMark({super.key});
  @override
  Widget build(BuildContext context) =>
      Tooltip(message: "Some of this delivery's stock never went in. Open it to put the stock back.", child: TonePill('No stock', color: context.tones.block));
}
