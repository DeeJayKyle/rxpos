// Mobile Money received with no sale: the till's banner and its list (src/pages/POS.tsx "Received, not recorded"), and
// the requests still waiting for an answer in Sales History (src/components/PendingPayments.tsx).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/record_store.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/entities/settings.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart' show formatQty;
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart';
import '../../auth/application/session_controller.dart';
import '../application/momo_recovery.dart';
import 'checkout_dialogs.dart' show askReason;

class MomoBanner extends ConsumerWidget {
  const MomoBanner({super.key, required this.settings, required this.onLoad});
  final PharmacySettings settings;
  final Future<bool> Function(Rec payment) onLoad;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final open = ref.watch(momoOpenProvider);
    if (open.isEmpty) return const SizedBox.shrink();
    final c = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: true,
      container: true,
      child: Container(
        key: const Key('momo-unrecorded'),
        margin: const EdgeInsets.fromLTRB(8, 8, 8, 0),
        padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
        decoration: BoxDecoration(color: c.errorContainer, borderRadius: BorderRadius.circular(10)),
        child: Row(children: [
          Icon(Icons.phone_android, size: 18, color: c.onErrorContainer),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              open.length == 1
                  ? 'A Mobile Money payment of ${settings.money(num0(open.first['amount']))} was received but no sale was recorded.'
                  : '${open.length} Mobile Money payments were received but no sale was recorded.',
              style: TextStyle(color: c.onErrorContainer),
            ),
          ),
          TextButton(
            onPressed: () => showAppDialog<void>(context: context, builder: (_) => _Received(settings: settings, onLoad: onLoad)),
            child: const Text('Review'),
          ),
        ]),
      ),
    );
  }
}

class _Received extends ConsumerWidget {
  const _Received({required this.settings, required this.onLoad});
  final PharmacySettings settings;
  final Future<bool> Function(Rec payment) onLoad;

  Future<void> _handled(BuildContext context, WidgetRef ref, Rec p) async {
    final amount = settings.money(num0(p['amount']));
    final note = await askReason(context, title: 'How was this payment handled?',
        message: '$amount from ${p['phone']}. For example: refunded to the customer, or recorded by hand as sale R-…. This is kept with the payment and in the audit log.', yes: 'Mark handled');
    if (note == null) return;
    try {
      await ref.read(momoOpenProvider.notifier).handled(p, note);
      final me = ref.read(sessionControllerProvider).value, branch = await ref.read(deviceBranchProvider.future);
      await ref.read(recordStoreProvider).update((d) => d.audit(me?.userName ?? '', 'Mobile Money payment marked handled',
          '${momoName(p['provider'])} $amount from ${p['phone']}${truthy(p['txid']) ? ', transaction ${p['txid']}' : ''}: $note', branch));
    } catch (e) {
      if (context.mounted) say(context, '$e', error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final open = ref.watch(momoOpenProvider), t = Theme.of(context).textTheme;
    return AlertDialog(
      title: const Text('Mobile Money received, not recorded'),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            if (open.isEmpty) const Text('Nothing waiting.'),
            for (final (i, p) in open.indexed) ...[
              if (i > 0) const Divider(height: 24),
              Text('${settings.money(num0(p['amount']))} · ${momoName(p['provider'])} · ${p['phone']}', style: t.titleMedium),
              Text([showDateTime('${p['createdAt']}'), if (truthy(p['cashier'])) '${p['cashier']}', if (truthy(p['txid'])) 'transaction ${p['txid']}'].join(' · '), style: t.bodySmall),
              const SizedBox(height: 4),
              Text(recs(rec(p['basket'])['cart']).isEmpty
                  ? 'No basket was saved with this payment.'
                  : [for (final l in recs(rec(p['basket'])['cart'])) '${formatQty(num0(l['qty']))} × ${l['name']}'].join(', ')),
              const SizedBox(height: 8),
              Wrap(spacing: 8, runSpacing: 4, children: [
                FilledButton(
                  onPressed: recs(rec(p['basket'])['cart']).isEmpty
                      ? null
                      : () async {
                          if (await onLoad(p) && context.mounted) Navigator.pop(context);
                        },
                  child: const Text('Load the basket to record the sale'),
                ),
                OutlinedButton(onPressed: () => _handled(context, ref, p), child: const Text('Handled another way')),
              ]),
            ],
          ]),
        ),
      ),
      actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))],
    );
  }
}

/// Sales History: requests the network has not answered yet, each checked again on a tap.
class PendingPayments extends ConsumerStatefulWidget {
  const PendingPayments({super.key, required this.settings});
  final PharmacySettings settings;
  @override
  ConsumerState<PendingPayments> createState() => _PendingPaymentsState();
}

class _PendingPaymentsState extends ConsumerState<PendingPayments> {
  List<Rec> _list = const [];
  String _busy = '';

  @override
  void initState() {
    super.initState();
    if (ref.read(momoCloudProvider)) {
      ref.read(cloudApiProvider).payPending().then((l) {
        if (mounted) setState(() => _list = l);
      }, onError: (_) {});
    }
  }

  Future<void> _verify(Rec p) async {
    setState(() => _busy = '${p['ref']}');
    try {
      final now = await ref.read(cloudApiProvider).payVerify('${p['provider']}', '${p['ref']}');
      if (mounted) setState(() => _list = [for (final x in _list) x['ref'] == p['ref'] ? {...x, ...now, 'looked': true} : x]);
    } catch (e) {
      if (mounted) say(context, '$e', error: true);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_list.isEmpty) return const SizedBox.shrink();
    final t = Theme.of(context), tones = context.tones;
    Widget answer(Rec p) => switch (p['status']) {
          'SUCCESSFUL' => truthy(p['saleNumber'])
              ? Text('Paid · sale ${p['saleNumber']}', style: TextStyle(color: tones.ok))
              : TextButton(onPressed: () => context.go('/pos'), child: const Text('Paid. Record it at the till')),
          'FAILED' => Text('Not paid${truthy(p['reason']) ? ': ${p['reason']}' : ''}', style: TextStyle(color: t.colorScheme.error)),
          _ => OutlinedButton.icon(
              onPressed: _busy.isNotEmpty ? null : () => _verify(p),
              icon: const Icon(Icons.refresh, size: 18),
              label: Text(_busy == p['ref'] ? 'Checking…' : 'Verify payment now'),
            ),
        };
    return Card(
      key: const Key('pending-payments'),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * .35),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Mobile Money waiting for an answer (${_list.length})', style: t.textTheme.titleMedium),
            for (final p in _list)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Wrap(spacing: 12, runSpacing: 4, alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text('${widget.settings.money(num0(p['amount']))} · ${momoName(p['provider'])} · ${p['phone']}\n${showDateTime('${p['createdAt']}')}${truthy(p['cashier']) ? ' · ${p['cashier']}' : ''}'
                      '${p['looked'] == true && p['status'] == 'PENDING' ? ' · not approved yet' : ''}'),
                  answer(p),
                ]),
              ),
          ]),
        ),
      ),
    );
  }
}
