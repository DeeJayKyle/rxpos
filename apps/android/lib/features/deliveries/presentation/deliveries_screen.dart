// Home Deliveries (src/pages/Deliveries.tsx): what is to go out, who is taking it, and what is still to be paid. The
// rules are in core/rules/home_delivery.dart; nothing here moves stock.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/data/json_fields.dart' show numOut;
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/home_delivery.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart' show num0, truthy;
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../extras/domain/extras.dart' show normalizePhone, whatsappLink;
import '../../people/domain/balances.dart';
import '../../shifts/presentation/shift_prompts.dart' show openShiftOf;

typedef _Rec = Map<String, Object?>;
const _views = [('open', 'Open'), ('owed', 'Not paid'), ('done', 'Delivered'), ('all', 'All')];
String _branchOf(_Rec r) => truthy(r['branchId']) ? '${r['branchId']}' : 'main';

class DeliveriesScreen extends ConsumerStatefulWidget {
  const DeliveriesScreen({super.key, this.saleId = ''});
  /// the receipt to deliver, from the till's "Deliver"
  final String saleId;
  @override
  ConsumerState<DeliveriesScreen> createState() => _DeliveriesScreenState();
}

class _DeliveriesScreenState extends ConsumerState<DeliveriesScreen> {
  String _show = 'open', _q = '';

  RecordStore get _store => ref.read(recordStoreProvider);

  @override
  void initState() {
    super.initState();
    if (widget.saleId.isEmpty) return;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final s = await _store.get('sales', widget.saleId);
      if (s != null && mounted) await _form(s);
    });
  }

  Future<({String id, String name, String branch})> get _me async {
    final s = await ref.read(sessionControllerProvider.future), d = await ref.read(pharmacyProvider.future);
    return (id: s?.userId ?? '', name: s?.userName ?? '', branch: d.branch);
  }

  /// One saved, audited step on the delivery as it is now; [ok] says whether it may still happen.
  Future<bool> _step(_Rec r, _Rec Function(Edit d) patch, String what, bool Function(_Rec x) ok, [void Function(Edit d)? more]) async {
    final me = await _me;
    try {
      await _store.update((d) async {
        final x = await _store.get('homeDeliveries', '${r['id']}');
        if (x == null || !ok(x)) throw const FormatException('it was changed on another device');
        more?.call(d);
        d.put('homeDeliveries', {...x, ...patch(d)});
        d.audit(me.name, 'Home delivery', '${r['saleNumber']}, ${truthy(r['customerName']) ? r['customerName'] : r['phone']}: $what', me.branch);
      });
      return true;
    } catch (e) {
      if (mounted) say(context, 'Not saved: ${e is FormatException ? e.message : e}', error: true);
      return false;
    }
  }

  void _done(String msg) {
    if (mounted) say(context, msg);
  }

  Future<void> _new() async {
    final sale = await showAppDialog<_Rec>(context: context, builder: (_) => const _PickReceipt());
    if (sale != null && mounted) await _form(sale);
  }

  Future<void> _form(_Rec sale) async {
    final data = await ref.read(pharmacyProvider.future), st = data.settings, me = await _me;
    if (!mounted) return;
    final c = sale['customerId'] == 'walk-in' ? null : data.customers.where((x) => x.id == sale['customerId']).firstOrNull;
    final v = await editRecord(context,
        title: 'New delivery · ${sale['number']} · ${st.money(num0(sale['total']))}',
        save: 'Save delivery',
        note: "The fee is separate from the receipt. Don't also add it to the sale.",
        initial: {'name': c?.name ?? '', 'phone': c?.phone ?? '', 'address': '${c?.raw['address'] ?? ''}'},
        fields: [
          const FormFieldSpec('name', 'Client'),
          const FormFieldSpec('phone', 'Phone', kind: FieldKind.phone, required: true),
          const FormFieldSpec('address', 'Where to', kind: FieldKind.multiline, hint: 'Street, building, nearest landmark', required: true),
          const FormFieldSpec('fee', 'Delivery fee', kind: FieldKind.money),
          const FormFieldSpec('note', 'Note'),
        ]);
    if (v == null) return;
    final wrong = deliveryProblem(v);
    if (wrong.isNotEmpty) return mounted ? say(context, wrong, error: true) : null;
    try {
      await _store.update((d) async {
        if ((await _store.rows('homeDeliveries')).any((x) => x['saleId'] == sale['id'] && x['status'] != deliveryBack)) throw const FormatException('this receipt already has a delivery');
        final r = deliveryOf(sale, v, id: uid(), user: me.name, userId: me.id, branchId: me.branch, at: d.now), fee = num0(r['fee']);
        d.put('homeDeliveries', r);
        d.audit(me.name, 'Home delivery', '${r['saleNumber']} to ${r['address']}${fee > 0 ? ', fee ${st.money(fee)}' : ''}', me.branch);
      });
    } catch (e) {
      if (mounted) say(context, 'Not saved: ${e is FormatException ? e.message : e}', error: true);
      return;
    }
    if (mounted) setState(() => _show = 'open');
    _done('Delivery saved');
  }

  Future<void> _sendOut(_Rec r, Map<String, String> riders) async {
    final got = await showAppDialog<(String, String)>(context: context, builder: (_) => _Rider(r: r, riders: riders));
    if (got == null) return;
    final (rider, phone) = got;
    if (await _step(r, (d) => {'status': deliveryOut, 'rider': rider, 'riderPhone': phone, 'sentAt': d.now}, 'sent with $rider', (x) => x['status'] == deliveryToSend)) _done('On the way with $rider');
  }

  Future<void> _delivered(_Rec r, String Function(num) fmt) async {
    final owed = feeOwed(r) + saleOwed(r);
    if (!await confirmAction(context, 'Was it delivered?',
        '${r['saleNumber']} to ${truthy(r['customerName']) ? r['customerName'] : r['phone']}, ${r['address']}${owed > 0 ? '\n\nStill to be paid: ${fmt(owed)}. Record that money when the rider brings it.' : ''}', 'Delivered')) {
      return;
    }
    final me = await _me;
    if (await _step(r, (d) => {'status': deliveryDone, 'doneAt': d.now, 'doneBy': me.name}, 'delivered', (x) => x['status'] == deliveryOut)) _done('Delivered');
  }

  Future<void> _cameBack(_Rec r) async {
    final v = await editRecord(context,
        title: 'It came back?',
        save: 'It came back',
        note: 'The sale stays as it is: refund it in Sales History if the client no longer wants it, or make a new delivery.',
        fields: [FormFieldSpec('why', 'Say why', hint: 'e.g. nobody home', required: true, validate: (t, _) => t.trim().length < 3 ? 'Say why' : null)]);
    if (v == null) return;
    final why = '${v['why']}'.trim(), me = await _me;
    if (await _step(r, (d) => {'status': deliveryBack, 'doneAt': d.now, 'doneBy': me.name, 'why': why}, 'came back: $why', isOpenDelivery)) _done('Marked as came back');
  }

  Future<void> _fee(_Rec r, String Function(num) fmt) async {
    final to = await showAppDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Fee ${fmt(num0(r['fee']))}: who has it?'),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (final (k, label) in const [('drawer', 'Cash, into my drawer'), ('momo', 'Mobile Money'), ('rider', 'The rider keeps it')])
              Padding(padding: const EdgeInsets.only(bottom: 8), child: OutlinedButton(key: Key('fee-$k'), onPressed: () => Navigator.pop(c, k), child: Text(label))),
            Text('Cash is added to your shift as a pay-in. Mobile Money is only noted here, so add it to the account yourself if you keep one.', style: Theme.of(c).textTheme.bodySmall),
          ]),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel'))],
      ),
    );
    if (to == null) return;
    final me = await _me, shift = to == 'drawer' ? openShiftOf(await _store.rows('shifts'), me.id, me.branch) : null;
    if (to == 'drawer' && shift == null) return mounted ? say(context, 'Start your shift first, so the cash counts in your drawer', error: true) : null;
    final words = switch (to) { 'drawer' => 'paid in cash into the drawer', 'momo' => 'paid by Mobile Money', _ => 'kept by the rider' };
    if (await _step(r, (d) => {'feeTo': to, 'feeBy': me.name, 'feeAt': d.now}, 'fee ${fmt(num0(r['fee']))} $words', (x) => !truthy(x['feeTo']), (d) {
      if (to == 'drawer') {
        d.put('cashMoves', {'id': feeId(r), 'date': d.now, 'branchId': me.branch, 'shiftId': shift!.id, 'user': me.name, 'kind': 'in', 'amount': numOut(feeOwed(r)), 'reason': 'Delivery fee', 'note': '${r['saleNumber'] ?? ''}'});
      }
    })) {
      _done('Fee $words');
    }
  }

  Future<void> _medicinePaid(_Rec r, String Function(num) fmt) async {
    final id = '${r['customerId']}', me = await _me;
    final owes = customerBalance(id, (await _store.watchWhere('sales', 'customerId', id).first).map(Sale.fromRecord), await _store.keptRows('payments'), win: await _store.balanceWindow());
    final still = saleOwed(r), amount = owes < still ? owes : still; // they may have paid at the counter since
    bool notYet(_Rec x) => !truthy(x['collectedAt']);
    if (!(amount > 0.5)) {
      if (await _step(r, (d) => {'collectedAt': d.now, 'collectedBy': me.name}, 'already paid at the pharmacy', notYet)) _done('${r['customerName']} has already paid: nothing was added');
      return;
    }
    if (!mounted || !await confirmAction(context, 'Did you receive ${fmt(amount)}?', 'Cash for ${r['saleNumber']} from ${r['customerName']}. It is recorded as their payment and added to Cash at hand.', 'Yes, record ${fmt(amount)}')) return;
    if (await _step(r, (d) => {'collectedAt': d.now, 'collectedBy': me.name}, '${fmt(amount)} received for the medicine', notYet,
        (d) => d.put('payments', {'id': payId(r), 'date': today(), 'amount': numOut(amount), 'method': 'Cash', 'bankId': 'cash-drawer', 'kind': 'customer', 'partyId': id, 'by': me.name, 'branchId': me.branch, 'note': 'Home delivery ${r['saleNumber']}'}))) {
      _done('${fmt(amount)} recorded');
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(pharmacyProvider).value, list = ref.watch(tableProvider('homeDeliveries')).value;
    if (data == null || list == null) return const PageSkeleton();
    if (!deliveriesOn(data.settings.raw)) {
      return const PageFrame(title: 'Home Deliveries', child: EmptyState('Home deliveries are off. An administrator switches them on in Settings.', icon: Icons.delivery_dining_outlined));
    }
    final st = data.settings, can = ref.watch(permissionsProvider).value ?? const <String>{}, tones = context.tones;
    String fmt(num v) => st.money(v);
    final all = [for (final r in list) if (_branchOf(r) == data.branch) r]..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    final q = _q.trim().toLowerCase();
    final rows = [
      for (final r in all)
        if ((switch (_show) { 'all' => true, 'open' => isOpenDelivery(r), 'owed' => feeOwed(r) + saleOwed(r) > 0, _ => r['status'] == deliveryDone }) &&
            (q.isEmpty || '${r['customerName']} ${r['phone']} ${r['address']} ${r['rider']} ${r['saleNumber']}'.toLowerCase().contains(q)))
          r,
    ];
    final riders = <String, String>{};
    for (final r in list) {
      if (truthy(r['rider'])) riders.putIfAbsent('${r['rider']}', () => '${r['riderPhone'] ?? ''}');
    }
    final owed = all.fold(0.0, (a, r) => a + saleOwed(r) + feeOwed(r));

    Widget card(_Rec r) {
      final mf = feeOwed(r), ms = saleOwed(r), wa = normalizePhone('${r['riderPhone'] ?? ''}'), status = '${r['status']}', back = status == deliveryBack;
      final warn = TextStyle(color: tones.warn, fontWeight: FontWeight.w700);
      return Card(
        key: ValueKey('delivery-${r['saleNumber']}'),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(child: Text('${truthy(r['customerName']) ? r['customerName'] : 'Customer'} · ${r['saleNumber']}', style: Theme.of(context).textTheme.titleMedium)),
              Text(status, style: TextStyle(fontWeight: FontWeight.w700, color: status == deliveryDone ? tones.ok : back ? Theme.of(context).colorScheme.error : tones.warn)),
            ]),
            Text('${r['address']}'),
            Text([showDateTime(r['date']), '${r['phone']}', for (final k in ['rider', 'note', 'why']) if (truthy(r[k])) '${r[k]}'].join(' · '), style: Theme.of(context).textTheme.bodySmall),
            if (ms > 0) Text('Medicine ${fmt(ms)} not paid.', style: warn),
            if (mf > 0) Text('Fee ${fmt(mf)} not paid.', style: warn),
            if (ms == 0 && mf == 0 && !back) Text('Paid${r['feeTo'] == 'rider' ? ' (the rider kept the fee)' : ''}', style: TextStyle(color: tones.ok, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 4, children: [
              OutlinedButton.icon(onPressed: () => launchUrl(Uri.parse('tel:${'${r['phone']}'.replaceAll(RegExp(r'[^\d+]'), '')}')), icon: const Icon(Icons.call_outlined, size: 18), label: const Text('Call')),
              if (status == deliveryToSend) FilledButton.icon(onPressed: () => _sendOut(r, riders), icon: const Icon(Icons.send, size: 18), label: const Text('Send out')),
              if (status == deliveryOut && wa.length >= 12)
                OutlinedButton.icon(onPressed: () => launchUrl(Uri.parse(whatsappLink(wa, riderText(r, st.name, fmt))), mode: LaunchMode.externalApplication), icon: const Icon(Icons.chat_outlined, size: 18), label: const Text('Text the rider')),
              if (status == deliveryOut) FilledButton.icon(onPressed: () => _delivered(r, fmt), icon: const Icon(Icons.check, size: 18), label: const Text('Delivered')),
              if (ms > 0 && (can.contains('customers') || can.contains('finance'))) OutlinedButton.icon(onPressed: () => _medicinePaid(r, fmt), icon: const Icon(Icons.payments_outlined, size: 18), label: const Text('Medicine paid')),
              if (mf > 0) OutlinedButton.icon(onPressed: () => _fee(r, fmt), icon: const Icon(Icons.payments_outlined, size: 18), label: const Text('Fee paid')),
              if (isOpenDelivery(r)) TextButton.icon(onPressed: () => _cameBack(r), icon: const Icon(Icons.undo, size: 18), label: const Text('Came back')),
            ]),
          ]),
        ),
      );
    }

    final shown = rows.take(200).toList();
    return PageFrame(
      title: 'Home Deliveries',
      subtitle: 'Medicine taken to the customer',
      actions: [FilledButton.icon(key: const Key('new-delivery'), onPressed: _new, icon: const Icon(Icons.add), label: const Text('New delivery'))],
      child: ListView.builder(
        itemCount: 1 + (shown.isEmpty ? 1 : shown.length),
        itemBuilder: (_, i) => i > 0
            ? shown.isEmpty
                ? Padding(padding: const EdgeInsets.all(24), child: Text(_show == 'open' ? 'Nothing to deliver. After a sale press Deliver, or New delivery here.' : 'Nothing here.'))
                : card(shown[i - 1])
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Wrap(spacing: 24, runSpacing: 4, children: [
                  Text('To send: ${all.where((r) => r['status'] == deliveryToSend).length}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  Text('On the way: ${all.where((r) => r['status'] == deliveryOut).length}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  Text('Still to be paid: ${fmt(owed)}', style: const TextStyle(fontWeight: FontWeight.w700)),
                ]),
                const SizedBox(height: 12),
                TextField(decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Name, phone, place or rider', isDense: true), onChanged: (v) => setState(() => _q = v)),
                const SizedBox(height: 8),
                Wrap(spacing: 8, runSpacing: 4, children: [
                  for (final (k, label) in _views) ChoiceChip(label: Text(label), selected: _show == k, onSelected: (_) => setState(() => _show = k)),
                ]),
                const SizedBox(height: 8),
              ]),
      ),
    );
  }
}

/// The receipt to deliver: today's, or found by its number or client. Refunded ones and those already out are left out.
class _PickReceipt extends ConsumerStatefulWidget {
  const _PickReceipt();
  @override
  ConsumerState<_PickReceipt> createState() => _PickReceiptState();
}

class _PickReceiptState extends ConsumerState<_PickReceipt> {
  String _q = '';
  @override
  Widget build(BuildContext context) {
    final sales = ref.watch(tableProvider('sales')).value ?? const [], out = ref.watch(tableProvider('homeDeliveries')).value ?? const [], data = ref.watch(pharmacyProvider).value;
    final taken = {for (final r in out) if (r['status'] != deliveryBack) r['saleId']}, q = _q.trim().toLowerCase(), day = today();
    final found = [
      for (final s in sales)
        if (_branchOf(s) == data?.branch && !truthy(s['returnOf']) && s['status'] != 'refunded' && !taken.contains(s['id']) &&
            (q.isEmpty ? dayOf('${s['date']}') == day : '${s['number']} ${s['customerName'] ?? ''}'.toLowerCase().contains(q)))
          s,
    ]..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    return AlertDialog(
      title: const Text('New delivery'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(autofocus: true, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Receipt number or client', isDense: true), onChanged: (v) => setState(() => _q = v)),
            for (final s in found.take(8))
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('${s['number']} · ${data!.settings.money(num0(s['total']))}'),
                subtitle: Text('${truthy(s['customerName']) ? s['customerName'] : 'Walk-in'} · ${showDateTime(s['date'])}'),
                onTap: () => Navigator.pop(context, s),
              ),
            if (found.isEmpty) const Padding(padding: EdgeInsets.all(16), child: Text('No receipt found. Sell it at the till first.')),
          ]),
        ),
      ),
      actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel'))],
    );
  }
}

/// Who takes it: a new name, or a rider who went before (their phone fills itself in).
class _Rider extends StatefulWidget {
  const _Rider({required this.r, required this.riders});
  final _Rec r;
  final Map<String, String> riders;
  @override
  State<_Rider> createState() => _RiderState();
}

class _RiderState extends State<_Rider> {
  late final _name = TextEditingController(text: '${widget.r['rider'] ?? ''}'), _phone = TextEditingController(text: '${widget.r['riderPhone'] ?? ''}');
  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text('Send out ${widget.r['saleNumber']}'),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (widget.riders.isNotEmpty)
              Wrap(spacing: 8, runSpacing: 4, children: [
                for (final e in widget.riders.entries.take(6))
                  ActionChip(label: Text(e.key), onPressed: () => setState(() {
                        _name.text = e.key;
                        if (e.value.isNotEmpty) _phone.text = e.value;
                      })),
              ]),
            const SizedBox(height: 8),
            TextField(key: const Key('rider'), controller: _name, autofocus: true, decoration: const InputDecoration(labelText: 'Rider'), onChanged: (_) => setState(() {})),
            const SizedBox(height: 12),
            TextField(key: const Key('rider-phone'), controller: _phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: "Rider's phone")),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: _name.text.trim().isEmpty ? null : () => Navigator.pop(context, (_name.text.trim(), _phone.text.trim())), child: const Text('On the way')),
        ],
      );
}
