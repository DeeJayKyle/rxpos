// Loyalty points and vouchers (src/pages/Loyalty.tsx): the pharmacy's points rules (Settings & payment methods) and its
// vouchers (Loyalty vouchers). The till takes both off a sale; this page sets them up.
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/json_fields.dart' show numOut;
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart' show num0, truthy;
import '../../../core/rules/loyalty.dart';
import '../../../core/rules/money.dart' show formatQty;
import '../../../core/rules/typed_dates.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';

const _states = [('active', 'Active'), ('used', 'Used'), ('expired', 'Expired'), ('cancelled', 'Cancelled'), ('all', 'All')];

class LoyaltyScreen extends ConsumerStatefulWidget {
  const LoyaltyScreen({super.key});
  @override
  ConsumerState<LoyaltyScreen> createState() => _LoyaltyScreenState();
}

class _LoyaltyScreenState extends ConsumerState<LoyaltyScreen> {
  String _show = 'active';

  RecordStore get _store => ref.read(recordStoreProvider);
  Future<String> get _me async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';
  Future<String> get _branch async => (await ref.read(pharmacyProvider.future)).branch;

  Future<void> _issue(List<Rec0> vouchers, List<({String id, String name})> clients, PharmacySettings st) async {
    final day = today();
    final v = await editRecord(context, title: 'Issue vouchers', save: 'Issue',
        note: 'Each voucher gets its own code and is used once, on one sale. If the sale is smaller than the voucher, the rest is not kept.',
        initial: {'expiry': localDate(DateTime.now().add(const Duration(days: 90))), 'customerId': '', 'count': 1},
        fields: [
          FormFieldSpec('value', 'Worth', kind: FieldKind.money, required: true, validate: (t, _) => moneyValue(t) > 0 ? null : 'Enter what the voucher is worth'),
          FormFieldSpec('expiry', 'Valid until', kind: FieldKind.date, validate: (t, _) {
            final d = parseTypedDate(t, dateOrder);
            return t.trim().isNotEmpty && d.isNotEmpty && d.compareTo(day) < 0 ? 'The expiry date is in the past' : null;
          }),
          FormFieldSpec('customerId', 'For one client only (optional)', kind: FieldKind.choice, options: [('', 'Anyone with the code'), for (final c in clients) (c.id, c.name)]),
          const FormFieldSpec('count', 'How many', kind: FieldKind.number, hint: '1 to 50'),
          const FormFieldSpec('note', 'Note (why it was given)', hint: 'e.g. December promotion'),
        ]);
    if (v == null || !mounted) return;
    final value = num0(v['value']), count = num0(v['count']).floor().clamp(1, 50), only = '${v['customerId'] ?? ''}', until = '${v['expiry'] ?? ''}';
    final taken = {for (final x in vouchers) '${x['code']}'}, made = <String>[];
    while (made.length < count) {
      final code = voucherCode();
      if (taken.add(code)) made.add(code);
    }
    final me = await _me, branch = await _branch;
    try {
      await _store.update((d) {
        for (final code in made) {
          d.put('vouchers', {
            'id': uid(), 'code': code, 'value': numOut(value), 'expiry': until,
            if (only.isNotEmpty) ...{'customerId': only, 'customerName': clients.firstWhere((c) => c.id == only).name},
            'note': '${v['note'] ?? ''}'.trim(), 'createdAt': d.now, 'createdBy': me, 'branchId': branch,
          });
        }
        d.audit(me, 'Vouchers issued', '${made.length} × ${st.money(value)}${until.isEmpty ? '' : ', until $until'}: ${made.join(', ')}', branch);
      });
      if (!mounted) return;
      setState(() => _show = 'active');
      say(context, made.length == 1 ? 'Voucher ${made.single} issued' : '${made.length} vouchers issued');
    } catch (e) {
      if (mounted) say(context, 'The vouchers were not saved: $e', error: true);
    }
  }

  Future<void> _cancel(Rec0 v, PharmacySettings st) async {
    if (!await confirmAction(context, 'Cancel voucher ${v['code']}?', 'It can no longer be used at the till (${st.money(num0(v['value']))}).', 'Cancel voucher', danger: true, no: 'Keep it')) return;
    final me = await _me, branch = await _branch;
    var used = false;
    await _store.update((d) async {
      final now = await _store.get('vouchers', '${v['id']}') ?? v; // a till may have used it meanwhile
      if (used = voucherState(now, today()) == VoucherState.used) return;
      d.put('vouchers', {...now, 'cancelled': true, 'cancelledAt': d.now, 'cancelledBy': me});
      d.audit(me, 'Voucher cancelled', '${v['code']}, ${st.money(num0(v['value']))}', branch);
    });
    if (used && mounted) say(context, 'Voucher ${v['code']} was already used', error: true);
  }

  Future<void> _copy(Rec0 v) async {
    await Clipboard.setData(ClipboardData(text: '${v['code']}'));
    if (mounted) say(context, '${v['code']} copied');
  }

  @override
  Widget build(BuildContext context) {
    final all = ref.watch(tableProvider('vouchers')).value, data = ref.watch(pharmacyProvider).value;
    if (all == null || data == null) return const PageSkeleton();
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, st = data.settings, cfg = loyaltyOf(st.raw), day = today(), th = Theme.of(context), tones = context.tones;
    final vouchers = [...all]..sort((a, b) => '${b['createdAt'] ?? ''}'.compareTo('${a['createdAt'] ?? ''}'));
    final shown = [for (final v in vouchers) if (_show == 'all' || voucherState(v, day).name == _show) v];
    final clients = [for (final c in data.customers) if (c.id != 'walk-in') (id: c.id, name: c.name)]..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    final names = {for (final c in clients) c.id: c.name};
    Widget row(Rec0 v) {
      final s = voucherState(v, day), code = '${v['code']}';
      return ListTile(
        key: ValueKey('voucher-$code'),
        contentPadding: EdgeInsets.zero,
        title: Text('$code · ${st.money(num0(v['value']))}', style: const TextStyle(fontWeight: FontWeight.w700)),
        subtitle: Text([
          if (truthy(v['expiry'])) 'Valid until ${showDate(v['expiry'])}' else 'No end',
          if (truthy(v['customerId'])) '${v['customerName'] ?? names[v['customerId']] ?? ''}' else 'Anyone',
          if (truthy(v['note'])) '${v['note']}',
        ].join(' · ')),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
          Text([_states.firstWhere((x) => x.$1 == s.name).$2, if (s == VoucherState.used && truthy(v['usedNumber'])) '${v['usedNumber']}'].join('\n'),
              textAlign: TextAlign.right, style: TextStyle(fontWeight: FontWeight.w700, color: s == VoucherState.active ? tones.ok : s == VoucherState.used ? null : tones.warn)),
          IconButton(tooltip: 'Copy $code', onPressed: () => _copy(v), icon: const Icon(Icons.copy, size: 18)),
          if (s == VoucherState.active && can.contains('vouchers')) IconButton(tooltip: 'Cancel $code', onPressed: () => _cancel(v, st), icon: const Icon(Icons.block, size: 18)),
        ]),
      );
    }

    return PageFrame(
      title: 'Loyalty & Vouchers',
      subtitle: 'Points and vouchers used at the till',
      actions: [
        if (can.contains('vouchers'))
          FilledButton.icon(key: const Key('issue-vouchers'), onPressed: () => _issue(vouchers, clients, st), icon: const Icon(Icons.confirmation_number_outlined), label: const Text('Issue vouchers')),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (can.contains('settings.manage')) _RulesCard(rules: cfg, settings: st),
        if (cfg.on) _TopClients(rules: cfg, settings: st, names: names),
        _Section(icon: Icons.confirmation_number_outlined, title: 'Vouchers', children: [
          Wrap(spacing: 8, runSpacing: 4, children: [
            for (final (k, label) in _states) ChoiceChip(label: Text(label), selected: _show == k, onSelected: (_) => setState(() => _show = k)),
          ]),
          if (shown.isEmpty)
            Padding(padding: const EdgeInsets.all(16), child: Text(vouchers.isEmpty ? 'No vouchers yet. Vouchers you create show here until they are used.' : 'No vouchers here', style: th.textTheme.bodyMedium))
          else
            for (final v in shown) row(v),
        ]),
      ]),
    );
  }
}

typedef Rec0 = Map<String, Object?>;

class _Section extends StatelessWidget {
  const _Section({required this.icon, required this.title, required this.children});
  final IconData icon;
  final String title;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [Icon(icon, size: 20), const SizedBox(width: 8), Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium))]),
            const SizedBox(height: 12),
            ...children,
          ]),
        ),
      );
}

class _RulesCard extends ConsumerStatefulWidget {
  const _RulesCard({required this.rules, required this.settings});
  final LoyaltyRules rules;
  final PharmacySettings settings;
  @override
  ConsumerState<_RulesCard> createState() => _RulesCardState();
}

class _RulesCardState extends ConsumerState<_RulesCard> {
  late bool _on = widget.rules.on;
  static String _text(num v) => groupDigits(formatQty(v.toDouble()).replaceAll(',', ''));
  late final _spend = TextEditingController(text: _text(widget.rules.spend)), _worth = TextEditingController(text: _text(widget.rules.worth)), _min = TextEditingController(text: '${widget.rules.minRedeem}');

  @override
  void dispose() {
    for (final c in [_spend, _worth, _min]) {
      c.dispose();
    }
    super.dispose();
  }

  /// The rules as typed, with today's defaults for anything left out.
  LoyaltyRules get _typed => loyaltyOf({'loyalty': {'on': _on, 'spend': moneyValue(_spend.text), 'worth': moneyValue(_worth.text), 'minRedeem': (double.tryParse(_min.text.trim()) ?? 0) > 0 ? double.parse(_min.text.trim()) : 1}});

  Future<void> _save() async {
    final r = _typed, store = ref.read(recordStoreProvider);
    final me = (await ref.read(sessionControllerProvider.future))?.userName ?? '', branch = (await ref.read(pharmacyProvider.future)).branch;
    try {
      await store.update((d) async {
        d.saveSettings({...await store.settingsRecord(), 'loyalty': {'on': r.on, 'spend': numOut(r.spend), 'worth': numOut(r.worth), 'minRedeem': r.minRedeem}});
        d.audit(me, 'Settings changed', 'loyalty: ${r.on ? 'on, 1 point per ${numOut(r.spend)}, worth ${numOut(r.worth)}, from ${r.minRedeem} points' : 'off'}', branch);
      });
      if (mounted) say(context, 'Loyalty points saved for every device');
    } catch (e) {
      if (mounted) say(context, '$e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = _typed, st = widget.settings, earns = (100000 / r.spend).floor();
    Widget box(String label, TextEditingController c, {bool money = true}) => SizedBox(
          width: 260,
          child: TextField(
            controller: c,
            keyboardType: TextInputType.numberWithOptions(decimal: money),
            inputFormatters: [money ? MoneyFormatter() : FilteringTextInputFormatter.digitsOnly],
            decoration: InputDecoration(labelText: label, isDense: true),
            onChanged: (_) => setState(() {}),
          ),
        );
    return _Section(icon: Icons.card_giftcard, title: 'Loyalty points', children: [
      CheckboxListTile(
        key: const Key('loyalty-on'),
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        value: _on,
        onChanged: (v) => setState(() => _on = v == true),
        title: const Text('Registered clients earn points on what they pay and can spend them at the till'),
      ),
      const SizedBox(height: 8),
      Wrap(spacing: 12, runSpacing: 12, children: [
        box('Shillings spent for 1 point', _spend),
        box('What 1 point is worth off a sale', _worth),
        box('Fewest points a client can spend', _min, money: false),
      ]),
      const SizedBox(height: 12),
      Text('With these rates a client paying ${st.money(100000)} earns ${_text(earns)} points, worth ${st.money(earns * r.worth)} off a later sale. Walk-in sales earn nothing. '
          'A refund takes back the points the sale earned and gives back any it spent.', style: Theme.of(context).textTheme.bodySmall),
      Align(alignment: Alignment.centerRight, child: FilledButton(key: const Key('loyalty-save'), onPressed: _save, child: const Text('Save'))),
    ]);
  }
}

/// The clients with the most points now, ten at most.
class _TopClients extends ConsumerWidget {
  const _TopClients({required this.rules, required this.settings, required this.names});
  final LoyaltyRules rules;
  final PharmacySettings settings;
  final Map<String, String> names;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sales = ref.watch(tableProvider('sales')).value, win = ref.watch(balanceWindowProvider).value;
    if (sales == null) return const SizedBox.shrink();
    final points = <String, double>{};
    if (win == null) {
      for (final s in sales) {
        for (final e in pointsEntries(s)) {
          points.update('${e['key']}', (v) => v + num0(e['amount']), ifAbsent: () => num0(e['amount']));
        }
      }
    } else {
      for (final id in names.keys) {
        points[id] = win.one('points', id, {'sales': sales}, sources: [sales]);
      }
    }
    final top = [for (final e in points.entries) if (e.value > 0 && names[e.key] != null) e]..sort((a, b) => b.value.compareTo(a.value));
    if (top.isEmpty) return const SizedBox.shrink();
    return _Section(icon: Icons.card_giftcard, title: 'Clients with the most points', children: [
      for (final e in top.take(10))
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(children: [
            Expanded(child: Text(names[e.key]!)),
            Text('${_RulesCardState._text(e.value)} points', style: const TextStyle(fontWeight: FontWeight.w700)),
            SizedBox(width: 130, child: Text(settings.money(e.value * rules.worth), textAlign: TextAlign.right)),
          ]),
        ),
    ]);
  }
}
