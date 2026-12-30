import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/reassign.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_control.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../application/stock_watch.dart';

/// Move [qty] units between two batches of one medicine: two adjustments that cancel out, never a change to the sales
Future<void> reassignBatch(RecordStore store, Oversold o, {required String name, required String lot, required BatchStock target, required double qty, required String user, required String branch}) =>
    store.update((d) {
      final ref = 'RB-${uid().substring(0, 8).toUpperCase()}', to = target.batch;
      final note = '${lot.isEmpty ? 'stock without a batch' : lot} was sold below zero (${o.sales.map((s) => s.ref).where((r) => r.isNotEmpty).join(', ')}); the units came from ${to.isEmpty ? 'stock without a batch' : to}';
      void move(String? batch, double n) => d.move(productId: o.productId, qty: n, type: 'Adjustment', ref: ref, note: note, user: user, batchId: batch, branchId: branch, extra: {'reason': reassign});
      move(target.legacy ? null : target.id, -qty);
      move(o.batchId, qty);
      d.audit(user, 'Batch reassigned', '$name: ${formatQty(qty)} moved from batch ${to.isEmpty ? '—' : to} to ${lot.isEmpty ? '—' : lot}, sold below zero ($ref)', branch);
    });

/// Sync & stock conflicts (src/components/StockConflicts.tsx): each batch that two tills sold below zero, the sales that
/// did it side by side, and which batch the units really came from.
class StockConflictsDialog extends ConsumerWidget {
  const StockConflictsDialog({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = ref.watch(stockWatchProvider).value?.short ?? const <Oversold>[];
    return AlertDialog(
      title: const Text('Sync & stock conflicts'),
      content: SizedBox(
        width: 640,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('These batches were sold below zero, usually because two tills sold the last packs while one was offline. Look at the shelf, then choose the batch the extra units came from. The sales stay as they are: the correction is added to the stock history.',
                style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 8),
            for (final o in list) _Conflict(o, key: ValueKey('conflict-${o.productId}-${o.batchId ?? ''}')),
            if (list.isEmpty) Text('Everything is put right. No batch is below zero.', style: TextStyle(color: context.tones.ok)),
          ]),
        ),
      ),
      actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))],
    );
  }
}

class _Conflict extends ConsumerStatefulWidget {
  const _Conflict(this.o, {super.key});
  final Oversold o;
  @override
  ConsumerState<_Conflict> createState() => _ConflictState();
}

class _ConflictState extends ConsumerState<_Conflict> {
  String _pick = '';
  bool _busy = false;

  /// The till that made a receipt, from its number (R-NTD-03-000412 → Till 3)
  static String _till(String ref) => switch (RegExp(r'^R-[A-Z0-9]+-(\d+)-\d+$').firstMatch(ref)?.group(1)) { null => '', final n => 'Till ${int.parse(n)}' };

  Future<void> _save(PharmacyData d, String name, String lot, BatchStock? target) async {
    final o = widget.o;
    double at(String? id) => d.stock.index.ofBatch(d.branch, id ?? 'lb-${o.productId}');
    final plan = reassignPlan(fromId: o.batchId, short: -at(o.batchId), targetId: target?.id, targetQty: target == null ? 0 : at(target.legacy ? null : target.id));
    if (plan.error != null) return say(context, plan.error!, error: true);
    setState(() => _busy = true);
    try {
      final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      await reassignBatch(ref.read(recordStoreProvider), o, name: name, lot: lot, target: target!, qty: plan.qty, user: user, branch: d.branch);
      if (mounted) say(context, plan.left > 0 ? '${formatQty(plan.qty)} reassigned; ${formatQty(plan.left)} still short: choose another batch or count the stock' : '$name: batch put right', error: plan.left > 0);
    } catch (e) {
      if (mounted) say(context, 'Nothing was changed: $e', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, can = ref.watch(permissionsProvider).value ?? const <String>{}, o = widget.o;
    if (d == null) return const SizedBox();
    final name = d.byId[o.productId]?.name ?? 'A medicine', quiet = Theme.of(context).textTheme.bodySmall;
    final lot = d.stock.batchRecords(o.productId).where((b) => b.id == o.batchId).firstOrNull?.batch ?? '';
    final targets = reassignTargets(d.stock.batchesOf(o.productId), o.batchId, today()), target = targets.where((b) => b.id == _pick).firstOrNull ?? targets.firstOrNull;
    final sales = {for (final s in ref.watch(tableProvider('sales')).value ?? const <Rec>[]) if (o.sales.any((x) => x.ref == s['number'])) s['number']: s};
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('$name${lot.isEmpty ? '' : ' · batch $lot'}', style: const TextStyle(fontWeight: FontWeight.w700)),
          Text('${formatQty(o.balance)} in stock', style: TextStyle(color: context.tones.block, fontWeight: FontWeight.w700)),
          for (final s in o.sales)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(s.ref.isEmpty ? 'Sale' : s.ref, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text('${[_till(s.ref), s.user].where((x) => x.isNotEmpty).join(' · ')}${_till(s.ref).isEmpty && s.user.isEmpty ? 'Unknown till' : ''} · ${showDateTime(s.date)}', style: quiet),
                Text('${formatQty(s.qty)} taken${sales[s.ref] == null ? '' : ' · ${truthy(sales[s.ref]!['customerName']) ? sales[s.ref]!['customerName'] : 'Walk-in'}'}', style: quiet),
              ]),
            ),
          const SizedBox(height: 12),
          if (!can.contains('stock.adjust'))
            Text('Someone who may adjust stock puts this right.', style: quiet)
          else if (target == null) ...[
            Text('No other batch of this medicine has stock. Count it to put the stock right.', style: quiet),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () {
                  final router = GoRouter.of(context);
                  Navigator.pop(context);
                  router.go('/stock-count');
                },
                child: const Text('Count stock'),
              ),
            ),
          ] else ...[
            DropdownButtonFormField<String>(
              key: ValueKey('from-${targets.map((b) => b.id).join()}'),
              initialValue: target.id,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'The extra units came from'),
              items: [for (final b in targets) DropdownMenuItem(value: b.id, child: Text('${b.batch.isEmpty ? 'No batch' : b.batch}${b.expiry.isEmpty ? '' : ' · expires ${showDate(b.expiry)}'} · ${formatQty(b.qty)} in stock', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _pick = v ?? ''),
            ),
            const SizedBox(height: 8),
            FilledButton.icon(key: Key('reassign-${o.productId}'), onPressed: _busy ? null : () => _save(d, name, lot, target), icon: const Icon(Icons.swap_horiz), label: const Text('Reassign batch')),
          ],
        ]),
      ),
    );
  }
}
