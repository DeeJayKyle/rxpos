// What the pharmacy pays for RxPOS, and "Renew with MTN MoMo / Airtel Money" (src/components/PlanCard.tsx): the phone is
// asked to pay, and once the network says it was paid the plan moves on by itself (worker/billing.ts). And the notice
// under the top bar from 30 days before the plan ends (src/App.tsx PlanNotice). Both only remind; nothing locks.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart' show formatMoney;
import '../../../core/rules/plan.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../extras/domain/extras.dart' show normalizePhone;

const _net = {'mtn': 'MTN MoMo', 'airtel': 'Airtel Money'};

/// How it was paid; one the RxPOS provider wrote down has its own receipt number
String _paidWith(Map<String, Object?> i) =>
    i['provider'] == 'owner' ? '${i['method']}${truthy(i['receipt']) ? ', receipt ${i['receipt']}' : ''}' : '${_net[i['provider']]} ${i['phone']}';
const _status = {'PENDING': 'Waiting for approval', 'PAID': 'Paid', 'FAILED': 'Not paid', 'EXPIRED': 'No answer'};
/// How often a waiting payment is asked about, for 5 minutes; after that the cloud goes on by itself
const planAskEvery = Duration(seconds: 5), _askFor = Duration(minutes: 5);
String _amount(Rec i) => formatMoney(num0(i['amount']), currency: '${i['currency']}');

class PlanCard extends ConsumerStatefulWidget {
  const PlanCard({super.key, this.phone = ''});
  /// the pharmacy's own number, to start with
  final String phone;
  @override
  ConsumerState<PlanCard> createState() => _PlanCardState();
}

class _PlanCardState extends ConsumerState<PlanCard> {
  late final _phone = TextEditingController(text: widget.phone);
  Rec? _d, _waiting; // what the cloud said; the payment the phone is asked to approve
  String _error = '', _chosen = '';
  bool _busy = false;
  Timer? _ask;
  DateTime _since = DateTime.now();

  CloudApi get _api => ref.read(cloudApiProvider);
  bool get _pending => _waiting?['status'] == 'PENDING';

  @override
  void initState() {
    super.initState();
    _load(first: true);
  }

  @override
  void dispose() {
    _ask?.cancel();
    _phone.dispose();
    super.dispose();
  }

  Future<void> _load({bool first = false}) async {
    try {
      final d = await _api.billing();
      if (!mounted) return;
      setState(() {
        _d = d;
        if (first) _waiting = recs(d['invoices']).where((i) => i['status'] == 'PENDING').firstOrNull;
      });
      if (first) _watch();
    } on Exception catch (e) {
      if (mounted) setState(() => _error = '$e'.replaceFirst('Exception: ', ''));
    }
  }

  void _watch() {
    _ask?.cancel();
    if (!_pending) return;
    _since = DateTime.now();
    _ask = Timer.periodic(planAskEvery, (t) async {
      if (!_pending || DateTime.now().difference(_since) > _askFor) return t.cancel();
      try {
        final r = await _api.billingStatus('${_waiting!['id']}'), i = rec(r['invoice']);
        if (!mounted) return;
        setState(() {
          _waiting = i;
          final old = recs(_d?['invoices']);
          _d = {...?_d, 'plan': r['plan'], 'invoices': old.any((x) => x['id'] == i['id']) ? [for (final x in old) x['id'] == i['id'] ? i : x] : [i, ...old]};
        });
      } on Exception {
        // not now: the next time
      }
    });
  }

  Future<void> _renew(String network) async {
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      final r = await _api.billingRenew(network, _phone.text.trim());
      if (!mounted) return;
      setState(() => _waiting = rec(r['invoice']));
      _watch();
    } on Exception catch (e) {
      if (mounted) setState(() => _error = '$e'.replaceFirst('Exception: ', ''));
    }
    await _load();
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context), tones = context.tones, muted = th.textTheme.bodySmall?.copyWith(color: th.colorScheme.onSurfaceVariant);
    final d = _d, plan = rec(d?['plan']), nets = rec(d?['networks']), on = [for (final k in _net.keys) if (nets[k] == true) k], priced = num0(plan['price']) > 0;
    final number = normalizePhone(_phone.text), guess = number.isEmpty ? '' : guessNetwork(number);
    final net = _chosen.isNotEmpty ? _chosen : on.contains(guess) ? guess : on.firstOrNull ?? '';
    final w = _waiting, invoices = recs(d?['invoices']);
    return Card(
      key: const Key('plan-card'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [const Icon(Icons.event_repeat_outlined, size: 18), const SizedBox(width: 8), Expanded(child: Text('Plan and renewals', style: th.textTheme.titleMedium))]),
          const SizedBox(height: 8),
          if (d == null && _error.isEmpty) const Text('Loading…'),
          if (d != null) ...[
            Text.rich(TextSpan(children: [
              TextSpan(text: truthy(plan['name']) ? '${plan['name']}' : 'RxPOS', style: const TextStyle(fontWeight: FontWeight.w700)),
              if (priced) TextSpan(text: ' · ${planMoney(plan)} ${planPeriods[plan['period']] ?? ''}'),
              if (truthy(plan['paidUntil'])) TextSpan(text: ' · paid until ${showDate(plan['paidUntil'])}'),
            ])),
            if (planLine(plan, today()).isNotEmpty) Text(planLine(plan, today()), style: muted),
          ],
          if (w != null)
            Semantics(
              liveRegion: true,
              child: Container(
                key: const Key('plan-payment'),
                width: double.infinity,
                margin: const EdgeInsets.only(top: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: (_pending ? tones.info : w['status'] == 'PAID' ? tones.ok : tones.warn).withValues(alpha: .12), borderRadius: BorderRadius.circular(8)),
                child: Text(switch (w['status']) {
                  'PENDING' => '${_net[w['provider']]} is asking ${w['phone']} to pay ${_amount(w)}. Enter the PIN on that phone.',
                  'PAID' => 'Paid, thank you. Your plan now runs until ${showDate(w['paidUntil'])}.',
                  _ => 'The payment did not go through${truthy(w['reason']) ? ': ${w['reason']}' : ''}. Nothing was charged for it; you can try again.',
                }),
              ),
            ),
          if (_error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error, style: TextStyle(color: th.colorScheme.error))),
          if (priced && on.isNotEmpty && !_pending) ...[
            const SizedBox(height: 12),
            Wrap(spacing: 10, runSpacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
              SizedBox(
                width: 220,
                child: TextField(
                  key: const Key('plan-phone'),
                  controller: _phone,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Number that pays', hintText: '0772 123456'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              if (on.length > 1)
                DropdownMenu<String>(
                  key: ValueKey('plan-net-$net'),
                  label: const Text('Network'),
                  initialSelection: net,
                  onSelected: (v) => setState(() => _chosen = v ?? ''),
                  dropdownMenuEntries: [for (final k in on) DropdownMenuEntry(value: k, label: _net[k]!)],
                ),
              FilledButton.icon(
                key: const Key('plan-renew'),
                onPressed: _busy || number.isEmpty ? null : () => _renew(net),
                icon: const Icon(Icons.phone_android, size: 18),
                label: Text(_busy ? 'Sending…' : 'Renew plan with ${_net[net]}'),
              ),
            ]),
          ],
          if (d != null && !(priced && on.isNotEmpty))
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text('To renew, contact your RxPOS provider${truthy(plan['contactPhone']) ? ' on ${plan['contactPhone']}' : ''}. Paying here is not switched on for this pharmacy yet.', style: muted),
            ),
          if (invoices.isNotEmpty) const Divider(height: 24),
          for (final i in invoices)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${showDateTime('${i['createdAt']}')} · ${_amount(i)}'),
                    Text('${_paidWith(i)}${truthy(i['paidUntil']) ? ' · paid until ${showDate(i['paidUntil'])}' : ''}', style: muted),
                  ]),
                ),
                const SizedBox(width: 8),
                Text(_status[i['status']] ?? '${i['status']}',
                    style: TextStyle(fontWeight: FontWeight.w700, color: switch (i['status']) { 'PAID' => tones.ok, 'PENDING' => tones.warn, 'FAILED' => th.colorScheme.error, _ => null })),
              ]),
            ),
        ]),
      ),
    );
  }
}

/// The renewal, for those who manage the pharmacy, from 30 days before the plan ends. "Later" hides it until tomorrow.
class PlanNotice extends ConsumerWidget {
  const PlanNotice({super.key});
  static const _later = 'planNotice';

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final plan = ref.watch(tableProvider('license')).value?.firstOrNull?['plan'], day = today(), hidden = ref.watch(deviceValueProvider(_later));
    if (plan is! Map || hidden.isLoading || hidden.value == day || !(ref.watch(permissionsProvider).value ?? const {}).contains('settings.manage')) return const SizedBox.shrink();
    final p = rec(plan), state = planState(p, day).state;
    if (!const {'due', 'grace', 'overdue'}.contains(state)) return const SizedBox.shrink();
    final color = state == 'due' ? context.tones.info : context.tones.warn;
    return Material(
      key: const Key('plan-notice'),
      color: color.withValues(alpha: .12),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
        child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, children: [
          Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.event_repeat_outlined, size: 18, color: color), const SizedBox(width: 10), Flexible(child: Text(planLine(p, day)))]),
          Wrap(children: [
            TextButton(onPressed: () => context.go('/settings?tab=online'), child: const Text('Renew')),
            TextButton(onPressed: () => context.go('/help'), child: const Text('Contact support')),
            TextButton(onPressed: () => ref.read(deviceValueProvider(_later).notifier).set(day), child: const Text('Later')),
          ]),
        ]),
      ),
    );
  }
}
