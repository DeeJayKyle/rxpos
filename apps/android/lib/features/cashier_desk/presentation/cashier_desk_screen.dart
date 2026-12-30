// The Cashier Desk page (src/pages/CashierDesk.tsx, src/components/DeskReport.tsx): sales waiting to be paid, paid ones to
// hand over, those sent back or run out, and the report. The payment itself is taken on the till, with the sale locked.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/cashier_desk.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/slip_code.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../sales_history/presentation/held_sales.dart' show ageText;
import '../../sales_pos/application/sale_controller.dart';
import '../../sales_pos/domain/cart.dart' show CartProblem;
import '../../sales_pos/presentation/checkout_dialogs.dart' show askReason;
import '../application/desk.dart';
import 'desk_parts.dart';

String _items(Object? n) => '$n item${n == 1 ? '' : 's'}';

class CashierDeskScreen extends ConsumerStatefulWidget {
  const CashierDeskScreen({super.key});
  @override
  ConsumerState<CashierDeskScreen> createState() => _CashierDeskScreenState();
}

class _CashierDeskScreenState extends ConsumerState<CashierDeskScreen> {
  final _q = TextEditingController(), _focus = FocusNode();
  bool _report = false;

  @override
  void dispose() {
    _q.dispose();
    _focus.dispose();
    super.dispose();
  }

  DeskActions get _act => ref.read(deskActionsProvider);
  bool _wholesale(Rec t) => t['mode'] == 'wholesale';
  void _toTill(Rec t) => context.go(_wholesale(t) ? '/pos/wholesale' : '/pos');

  Future<void> _pay(Rec t) async {
    try {
      await ref.read(saleControllerProvider(_wholesale(t)).notifier).openToken(t);
      if (mounted) _toTill(t);
    } catch (e) {
      if (mounted) say(context, e is CartProblem ? e.message : '$e', error: true);
    }
  }

  Future<void> _back(Rec t) async {
    final why = await askReason(context, title: 'Send ${t['token']} back?', message: '${t['userName']} can then change it or cancel it. Say why, e.g. "customer wants fewer tablets".', yes: 'Send back', min: 0);
    if (why == null || !mounted) return;
    if (await deskTry(context, () => _act.sendBack(t, why)) && mounted) say(context, '${t['token']} sent back to ${t['userName']}');
  }

  Future<void> _reopen(Rec t) async {
    try {
      // the token leaves the desk first, so it can't be paid while it is changed
      ref.read(saleControllerProvider(_wholesale(t)).notifier).mustBeFree();
      await _act.remove(t, reopened: true);
      final held = await ref.read(saleControllerProvider(_wholesale(t)).notifier).takeBack(t);
      if (!mounted) return;
      if (held) say(context, '${t['token']} is on hold above the sale');
      _toTill(t);
    } catch (e) {
      if (mounted) say(context, e is CartProblem ? e.message : '$e', error: true);
    }
  }

  Future<void> _cancel(Rec t, PharmacySettings st) async {
    if (!await confirmAction(context, 'Cancel ${t['token']}?', '${_items(t['count'])}, ${st.money(num0(t['total']))}. The stock kept for it is released.', 'Cancel token', danger: true, no: 'Keep it') || !mounted) return;
    await deskTry(context, () => _act.remove(t, reopened: false));
  }

  Future<void> _find(DeskLists desk, bool mayPay) async {
    final code = asSlipCode(_q.text), token = asToken(_q.text);
    bool same(Rec t) => code.isNotEmpty ? slipCode(t['id']) == code : token.isNotEmpty && t['token'] == token;
    _q.clear();
    _focus.requestFocus();
    final paid = desk.paid.where((x) => same(x.token)).firstOrNull, wait = desk.waiting.where(same).firstOrNull;
    if (paid != null) {
      await deskTry(context, () => _act.handOver(paid));
    } else if (wait != null) {
      mayPay ? await _pay(wait) : say(context, '${wait['token']} is still waiting at the cashier');
    } else {
      say(context, [...desk.expired, ...desk.returned].any(same) ? 'That token ran out or was sent back. The dispenser must send it again.' : 'No token like that is open here', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, desk = ref.watch(deskProvider).lists;
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, me = ref.watch(sessionControllerProvider).value?.userId ?? '';
    if (d == null) return const PageSkeleton();
    if (!deskOnAt(d)) return const PageFrame(title: 'Cashier Desk', child: EmptyState('The cashier desk is off at this branch. An administrator switches it on in Settings.'));
    final st = d.settings, mayPay = can.contains('pos.pay'), mayReport = can.contains('reports') || can.contains('approve');

    Widget row(Rec t, List<Widget> buttons, {Rec? sale}) {
      final taking = sale == null ? takenBy(t, me) : '';
      return Padding(
        key: Key('token-${t['token']}'),
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Wrap(spacing: 12, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          ConstrainedBox(constraints: const BoxConstraints(minWidth: 64), child: Text('${t['token']}', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w900))),
          ConstrainedBox(
            constraints: const BoxConstraints(minWidth: 200, maxWidth: 420),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${st.money(num0((sale ?? t)['total']))} · ${_items(t['count'])}${truthy(t['customerName']) ? ' · ${t['customerName']}' : ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
              Text(
                '${t['userName']} · ${ageText('${t['sentAt']}')}${sale == null ? '' : ' · ${sale['number']}, paid to ${sale['cashier']}'}'
                '${truthy(t['returnedBy']) ? " · sent back by ${t['returnedBy']}${truthy(t['returnedWhy']) ? ': ${t['returnedWhy']}' : ''}" : ''}${taking.isEmpty ? '' : ' · $taking is taking the payment'}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ]),
          ),
          ...buttons,
        ]),
      );
    }

    List<Widget> own(Rec t) => t['userId'] == me || can.contains('approve')
        ? [
            TextButton.icon(onPressed: () => _reopen(t), icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Change')),
            TextButton.icon(onPressed: () => _cancel(t, st), icon: const Icon(Icons.delete_outline, size: 18), label: const Text('Cancel')),
          ]
        : const [];
    Widget section(String title, List<Widget> rows, [String empty = '']) => rows.isEmpty && empty.isEmpty
        ? const SizedBox.shrink()
        : _Block(title: rows.isEmpty ? title : '$title (${rows.length})', children: rows.isEmpty ? [Text(empty)] : [for (final (i, r) in rows.indexed) ...[if (i > 0) const Divider(height: 1), r]]);
    Widget again(Rec t) => OutlinedButton.icon(onPressed: () => deskTry(context, () => _act.sendAgain(t)), icon: const Icon(Icons.replay, size: 18), label: const Text('Send again'));

    final waiting = section('Waiting to pay', [
      for (final t in desk.waiting)
        row(t, [
          if (mayPay) ...[
            FilledButton.icon(onPressed: takenBy(t, me).isNotEmpty ? null : () => _pay(t), icon: const Icon(Icons.payments_outlined, size: 18), label: const Text('Take payment')),
            OutlinedButton.icon(onPressed: () => _back(t), icon: const Icon(Icons.undo, size: 18), label: const Text('Send back')),
          ],
          ...own(t),
        ]),
    ], 'Nobody is waiting to pay.');
    final paid = section('Paid: hand over the medicine', [
      for (final x in desk.paid)
        row(x.token, [
          Text('PAID', style: TextStyle(color: context.tones.ok, fontWeight: FontWeight.w800)),
          FilledButton.icon(onPressed: () => deskTry(context, () => _act.handOver(x)), icon: const Icon(Icons.inventory_2_outlined, size: 18), label: const Text('Hand over')),
        ], sale: x.sale),
    ], mayPay ? '' : 'Nothing to hand over yet.');

    return PageFrame(
      title: 'Cashier Desk',
      subtitle: 'Sales waiting to be paid, and paid ones to hand over',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (mayReport)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Align(
              alignment: Alignment.centerLeft,
              child: SegmentedButton<bool>(
                segments: const [ButtonSegment(value: false, label: Text('Desk')), ButtonSegment(value: true, label: Text('Report'))],
                selected: {_report},
                onSelectionChanged: (v) => setState(() => _report = v.first),
              ),
            ),
          ),
        if (_report && mayReport)
          DeskReportView(settings: st, branch: d.branch)
        else ...[
          Row(children: [
            Expanded(child: TextField(key: const Key('desk-find'), controller: _q, focusNode: _focus, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'Token (A12) or scan the slip'), onSubmitted: (_) => _find(desk, mayPay))),
            const SizedBox(width: 8),
            FilledButton(onPressed: () => _find(desk, mayPay), child: const Text('Open')),
          ]),
          const SizedBox(height: 12),
          if (mayPay) ...[waiting, paid] else ...[paid, waiting],
          section('Sent back by the cashier', [for (final t in desk.returned) row(t, [again(t), ...own(t)])]),
          section('Not paid in time (stock released)', [for (final t in desk.expired) row(t, [again(t), ...own(t)])]),
        ],
      ]),
    );
  }
}

class _Block extends StatelessWidget {
  const _Block({required this.title, required this.children});
  final String title;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Card(
        margin: const EdgeInsets.only(bottom: 12),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)), const SizedBox(height: 4), ...children]),
        ),
      );
}

/// Waiting times, tokens nobody paid, medicine paid for and not collected.
class DeskReportView extends ConsumerStatefulWidget {
  const DeskReportView({super.key, required this.settings, required this.branch});
  final PharmacySettings settings;
  final String branch;
  @override
  ConsumerState<DeskReportView> createState() => _DeskReportViewState();
}

class _DeskReportViewState extends ConsumerState<DeskReportView> {
  int _days = 1;

  @override
  Widget build(BuildContext context) {
    final drafts = ref.watch(tableProvider('drafts')).value, sales = ref.watch(tableProvider('sales')).value;
    if (drafts == null || sales == null) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
    final now = DateTime.now(), st = widget.settings;
    final r = deskReport(drafts, sales, widget.branch, DateTime(now.year, now.month, now.day - _days + 1).toUtc().toIso8601String());
    Widget line(String a, String b, String amount, {Key? key}) => Padding(
          key: key,
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(a, style: const TextStyle(fontWeight: FontWeight.w700)), Text(b, style: Theme.of(context).textTheme.bodySmall)])),
            const SizedBox(width: 8),
            Text(amount, style: const TextStyle(fontWeight: FontWeight.w700)),
          ]),
        );
    final cards = [
      StatCard(label: 'Average wait to pay', value: minutesText(r.average), sub: '${r.paid} token${r.paid == 1 ? '' : 's'} paid · longest ${minutesText(r.longest)}', icon: Icons.schedule),
      StatCard(label: 'Waited over $longWait minutes', value: '${r.slow}', icon: Icons.hourglass_bottom, color: context.tones.warn),
      StatCard(label: 'Not paid in time', value: '${r.unpaid.length}', sub: r.unpaid.isEmpty ? null : '${st.money(r.unpaidValue)} not sold', icon: Icons.block, color: Theme.of(context).colorScheme.error),
      StatCard(label: 'Paid, not collected', value: '${r.collect.length}', sub: r.collectAverage == null ? null : 'usually collected in ${minutesText(r.collectAverage)}', icon: Icons.inventory_2_outlined, color: context.tones.warn),
    ];
    return Column(key: const Key('desk-report'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Wrap(spacing: 8, children: [
        for (final (n, name) in const [(1, 'Today'), (7, '7 days'), (30, '30 days')]) ChoiceChip(label: Text(name), selected: _days == n, onSelected: (_) => setState(() => _days = n)),
      ]),
      const SizedBox(height: 12),
      LayoutBuilder(builder: (_, box) {
        final n = box.maxWidth >= 900 ? 4 : box.maxWidth >= 480 ? 2 : 1;
        return Wrap(spacing: 12, runSpacing: 12, children: [for (final c in cards) SizedBox(width: (box.maxWidth - 12 * (n - 1)) / n, child: c)]);
      }),
      const SizedBox(height: 12),
      _Block(title: 'Paid for, not collected yet', children: [
        for (final x in r.collect) line('${x.token} · ${x.sale['number']}', '${truthy(x.sale['customerName']) ? x.sale['customerName'] : 'Walk-in'} · paid ${minutesText(x.mins)} ago', st.money(num0(x.sale['total']))),
        if (r.collect.isEmpty) const Text('Everything paid for has been handed over.'),
      ]),
      _Block(title: 'Not paid in time', children: [
        for (final t in r.unpaid.take(50)) line('${t['token']}', "${t['userName']}${truthy(t['returnedBy']) ? ', sent back by ${t['returnedBy']}' : ''} · ${showDateTime('${t['sentAt']}')}", st.money(num0(t['total']))),
        if (r.unpaid.isEmpty) const Text('Every token was paid, changed or cancelled.'),
      ]),
      _Block(title: 'By cashier', children: [
        for (final c in r.byCashier) line(c.cashier, '${c.paid} token${c.paid == 1 ? '' : 's'} paid · average wait ${minutesText(c.average)}', st.money(c.total)),
        if (r.byCashier.isEmpty) const Text('No token paid in this period.'),
      ]),
      Text('The wait runs from the token being sent to the payment. Tokens cancelled by staff are in the Audit Log.', style: Theme.of(context).textTheme.bodySmall),
    ]);
  }
}
