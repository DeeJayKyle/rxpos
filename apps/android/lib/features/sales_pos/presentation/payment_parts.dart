// The till's payment area, the parts beyond one plain method (src/pages/POS.tsx): a payment split over several methods,
// the client's points and a voucher, and the offer on stock that expires soon (src/pages/pos/LineBadges.tsx).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/sale.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/clearance.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart' show num0;
import '../../../core/rules/loyalty.dart';
import '../../../core/rules/money.dart';
import '../../../core/theme/themes.dart';
import '../../auth/application/manager_approval.dart';
import '../../auth/presentation/approval_fields.dart';
import '../application/sale_controller.dart';
import '../domain/cart.dart';

/// An amount of money typed at the till, with commas. It follows [value] when that changes elsewhere (Rest, a held sale).
class AmountBox extends StatefulWidget {
  const AmountBox({super.key, required this.label, required this.value, required this.onChanged});
  final String label;
  final double? value;
  final ValueChanged<double?> onChanged;
  @override
  State<AmountBox> createState() => _AmountBoxState();
}

class _AmountBoxState extends State<AmountBox> {
  late final _text = TextEditingController(text: _shown(widget.value));

  static String _shown(double? v) => v == null ? '' : groupDigits(formatQty(v).replaceAll(',', ''));
  double? get _typed => _text.text.trim().isEmpty ? null : moneyValue(_text.text);

  @override
  void didUpdateWidget(AmountBox old) {
    super.didUpdateWidget(old);
    if (widget.value != _typed) _text.text = _shown(widget.value);
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _text,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        inputFormatters: [MoneyFormatter()],
        decoration: InputDecoration(labelText: widget.label, isDense: true),
        onChanged: (_) => widget.onChanged(_typed),
      );
}

/// "Split pay": each part's method and amount, and what is still due or the change.
class SplitParts extends StatelessWidget {
  const SplitParts({super.key, required this.sale, required this.controller, required this.data, required this.due});
  final SaleState sale;
  final SaleController controller;
  final PharmacyData data;
  final double due;

  @override
  Widget build(BuildContext context) {
    final st = data.settings, parts = sale.parts, methods = data.methods, tones = context.tones;
    final settled = settledOf(Checkout(method: splitMethod, parts: controller.partsOf(data)), due, st)!;
    final given = parts.fold(0.0, (a, p) => a + (p.amount ?? 0));
    return Column(key: const Key('split-parts'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final (n, p) in parts.indexed)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Row(children: [
            Expanded(
              flex: 4,
              child: DropdownButton<String>(
                key: Key('part-method-$n'),
                isExpanded: true,
                value: methods.any((m) => m.name == p.method) ? p.method : null,
                items: [for (final m in methods) DropdownMenuItem(value: m.name, child: Text(m.name, maxLines: 1, overflow: TextOverflow.ellipsis))],
                onChanged: (v) => controller.setPart(p.key, method: v),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(flex: 5, child: AmountBox(key: ValueKey('part-${p.key}'), label: 'Amount', value: p.amount, onChanged: (v) => controller.setPart(p.key, amount: v))),
            TextButton(key: Key('part-rest-$n'), onPressed: () => controller.restPart(p.key, due), child: const Text('Rest')),
            if (parts.length > 2) IconButton(tooltip: 'Remove part ${n + 1}', icon: const Icon(Icons.close, size: 18), onPressed: () => controller.removePart(p.key)),
          ]),
        ),
      Row(children: [
        TextButton.icon(onPressed: () => controller.addPart(data, due), icon: const Icon(Icons.add, size: 18), label: const Text('Add a part')),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            key: const Key('split-says'),
            settled.error == null
                ? [
                    settled.change > 0 ? 'Change ${st.money(settled.change)}' : 'Paid in full',
                    if (settled.credit > 0) 'on credit ${st.money(settled.credit)}',
                  ].join(' · ')
                : given < due
                    ? 'Still due ${st.money(due - given)}'
                    : settled.error!,
            textAlign: TextAlign.right,
            style: TextStyle(fontWeight: FontWeight.w700, color: settled.error == null ? tones.ok : tones.warn),
          ),
        ),
      ]),
    ]);
  }
}

/// What the client's points and a voucher take off, and the buttons to use them. Nothing when neither can be used.
class RewardRows extends ConsumerWidget {
  const RewardRows({super.key, required this.sale, required this.controller, required this.data, required this.totals, required this.due, required this.onSay});
  final SaleState sale;
  final SaleController controller;
  final PharmacyData data;
  final Totals totals;
  final double due;
  final void Function(String msg, {bool error}) onSay;

  Future<void> _voucher(BuildContext context, List<Map<String, Object?>> all) async {
    final code = await askVoucherCode(context);
    if (code == null) return;
    final r = checkVoucher(all, code, today());
    if (r.error != null) return onSay(r.error!, error: true);
    final v = r.voucher!, only = '${v['customerId'] ?? ''}';
    if (only.isNotEmpty && only != sale.customerId) {
      final who = data.customers.where((c) => c.id == only).firstOrNull?.name ?? 'another client';
      return onSay('Voucher ${v['code']} is for $who: choose that client first', error: true);
    }
    controller.voucher(v);
    final room = totals.subtotal - totals.discount, worth = num0(v['value']);
    onSay('Voucher ${v['code']}: ${data.settings.money(worth < room ? worth : room)} off');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (sale.lines.isEmpty) return const SizedBox.shrink();
    final st = data.settings, cfg = loyaltyOf(st.raw), member = sale.customerId != walkIn && cfg.on, rw = totals.rewards;
    final all = ref.watch(tableProvider('vouchers')).value ?? const [], day = today();
    final some = all.any((v) => voucherState(v, day) == VoucherState.active);
    final have = member ? ref.watch(clientPointsProvider(sale.customerId)).value ?? 0 : 0.0;
    final can = member ? maxRedeem(have, totals.subtotal - totals.discount - rw.voucherValue, cfg) : 0, earns = pointsFor(due, cfg, sale.customerId);
    String n(num v) => groupDigits(formatQty(v.toDouble()).replaceAll(',', ''));
    Widget taken(String what, String tip, double off, VoidCallback remove) => Row(children: [
          Expanded(
            child: Row(children: [
              Flexible(child: Text(what, maxLines: 1, overflow: TextOverflow.ellipsis)),
              TextButton(onPressed: remove, child: Text('Remove', semanticsLabel: tip)),
            ]),
          ),
          Text('− ${st.money(off)}'),
        ]);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (rw.points > 0) taken('Loyalty points (${n(rw.points)})', 'Remove the points', rw.pointsValue, () => controller.usePoints(0)),
      if (sale.voucher != null) taken('Voucher ${sale.voucher!['code']}', 'Remove the voucher', rw.voucherValue, () => controller.voucher(null)),
      if ((member && (can > 0 || rw.points > 0)) || some)
        Wrap(key: const Key('rewards'), spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (member) Text('${n(have)} points${earns > 0 ? ' · earns ${n(earns)}' : ''}', style: Theme.of(context).textTheme.bodySmall),
          if (member && rw.points == 0 && can > 0)
            TextButton(key: const Key('use-points'), onPressed: () => controller.usePoints(can), child: Text('Use ${n(can)} points (− ${st.money(can * cfg.worth)})')),
          if (sale.voucher == null)
            TextButton.icon(key: const Key('use-voucher'), onPressed: () => _voucher(context, all), icon: const Icon(Icons.confirmation_number_outlined, size: 18), label: const Text('Voucher')),
        ]),
    ]);
  }
}

/// The voucher's code, typed or scanned; null when cancelled.
Future<String?> askVoucherCode(BuildContext context) {
  final code = TextEditingController();
  return showAppDialog<String>(
    context: context,
    builder: (c) => StatefulBuilder(builder: (c, set) {
      final ok = code.text.trim().length >= 3;
      return AlertDialog(
        title: const Text('Voucher'),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Type or scan the voucher code.'),
          TextField(
            key: const Key('voucher-code'),
            controller: code,
            autofocus: true,
            textCapitalization: TextCapitalization.characters,
            decoration: const InputDecoration(labelText: 'Code', hintText: 'V-'),
            onChanged: (_) => set(() {}),
            onSubmitted: (_) => ok ? Navigator.pop(c, code.text) : null,
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
          FilledButton(onPressed: ok ? () => Navigator.pop(c, code.text) : null, child: const Text('Use voucher')),
        ],
      );
    }),
  );
}

/// The batches a line comes from when it needs more than one, so the right packs are handed over.
class SplitBadge extends StatelessWidget {
  const SplitBadge(this.takes, {super.key});
  final List<Allocation> takes;

  static String _month(String iso) => iso.length < 7 ? '' : ', exp ${iso.substring(5, 7)}/${iso.substring(2, 4)}';

  @override
  Widget build(BuildContext context) {
    final from = takes.where((t) => t.qty > 0).toList();
    if ({for (final t in from) t.batchId}.length < 2) return const SizedBox.shrink();
    return _Badge(
      key: const Key('batch-split'),
      icon: Icons.layers_outlined,
      text: from.map((t) => '${formatQty(t.qty)} from ${t.batch.isEmpty ? 'stock without a batch' : t.batch}${_month(t.expiry)}').join(' + '),
    );
  }
}

/// The offer on a line of short-dated stock: nothing changes until it is tapped.
class OfferBadge extends StatelessWidget {
  const OfferBadge({super.key, required this.line, required this.offer, required this.onGive, required this.onRemove});
  final CartLine line;
  final ClearanceOffer? offer;
  final VoidCallback onGive, onRemove;

  @override
  Widget build(BuildContext context) {
    final given = line.clearance, o = offer;
    if (given != null) {
      return Row(key: const Key('offer-given'), mainAxisSize: MainAxisSize.min, children: [
        Flexible(child: _Badge(icon: Icons.event_available, text: 'Short-expiry offer −${formatQty(num0(given['pct']))}%')),
        TextButton(onPressed: onRemove, child: const Text('Remove')),
      ]);
    }
    if (o == null) return const SizedBox.shrink();
    final when = o.days == 0 ? 'today' : 'in ${o.days} day${o.days == 1 ? '' : 's'}';
    if (!o.all) return _Badge(icon: Icons.event_busy_outlined, text: '${formatQty(o.short)} expire $when', warn: true);
    return TextButton.icon(
      key: const Key('offer'),
      style: TextButton.styleFrom(foregroundColor: context.tones.warn, minimumSize: const Size(0, 48)),
      onPressed: onGive,
      icon: const Icon(Icons.event_busy_outlined, size: 18),
      label: Text('Expires $when: offer ${formatQty(o.pct)}% off?'),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({super.key, required this.icon, required this.text, this.warn = false});
  final IconData icon;
  final String text;
  final bool warn;
  @override
  Widget build(BuildContext context) {
    final color = warn ? context.tones.warn : Theme.of(context).colorScheme.onSurfaceVariant;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 14, color: color),
        const SizedBox(width: 4),
        Flexible(child: Text(text, style: Theme.of(context).textTheme.bodySmall?.copyWith(color: color, fontWeight: FontWeight.w600))),
      ]),
    );
  }
}

/// Someone who may not change prices: a manager approves the offer with their PIN. The approver's name, or null.
Future<String?> askOfferApproval(BuildContext context, WidgetRef ref, CartLine line, ClearanceOffer offer, String me) async {
  final approval = await managerApproval(ref, 1);
  if (approval == null) return me;
  if (!context.mounted) return null;
  final box = ApprovalBox(approval);
  try {
    return await showAppDialog<String>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, set) => AlertDialog(
            title: Text('${formatQty(offer.pct)}% off ${line.name}'),
            content: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text("This stock expires in ${offer.days} day${offer.days == 1 ? '' : 's'}. Your role can't change prices, so a manager approves the offer."),
                const SizedBox(height: 12),
                ApprovalFields(box: box, legend: 'Manager approval', name: 'offer', toDo: 'give the offer', onChanged: () => set(() {})),
              ]),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
              FilledButton(
                onPressed: box.nobody
                    ? null
                    : () async {
                        final by = await box.check();
                        if (!c.mounted) return;
                        by == null ? set(() {}) : Navigator.pop(c, by);
                      },
                child: const Text('Give the offer'),
              ),
            ],
          )),
    );
  } finally {
    box.dispose();
  }
}
