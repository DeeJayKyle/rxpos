import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/branch_expiry.dart';
import '../../../core/rules/branch_requests.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../purchases/presentation/purchases_screens.dart' show StatusPill;
import '../../sales_pos/presentation/checkout_dialogs.dart' show askReason;
import '../domain/transfers.dart';

/// What sold at each branch in the last 60 days, read by date and again when a sale is saved
final _soldProvider = FutureProvider.autoDispose<Map<String, double>>((ref) async {
  final store = ref.watch(recordStoreProvider), now = DateTime.now();
  await ref.watch(_salesVersion.future);
  return soldByBranch(await store.salesFrom(now.toUtc().subtract(const Duration(days: 60)).toIso8601String()), now: now);
});
final _salesVersion = StreamProvider.autoDispose<int>((ref) => ref.watch(recordStoreProvider).version('sales'));

/// Stock Transfers (src/pages/Branches.tsx): send stock to another branch (it leaves now, "in transit"), receive what was
/// sent here, ask another branch for stock and answer what they ask.
class TransfersScreen extends ConsumerStatefulWidget {
  const TransfersScreen({super.key});
  @override
  ConsumerState<TransfersScreen> createState() => _TransfersScreenState();
}

class _TransfersScreenState extends ConsumerState<TransfersScreen> {
  static const _page = 50;
  String _tab = 'incoming';
  int _most = _page;
  bool _busy = false;

  Future<String> _by() async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

  Future<void> _do(Future<String?> Function() work) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final done = await work();
      if (mounted && done != null) say(context, done);
    } on TransferProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
    } catch (e) {
      if (mounted) say(context, 'Nothing was changed: $e', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _send(List<Rec> others, String Function(Object?) name, {String? to, String note = '', List<Rec> lines = const [], Rec? request}) async {
    final v = await showAppDialog<_Lines>(context: context, builder: (_) => _LinesDialog(others: others, other: to ?? '${others.first['id']}', name: name, note: note, lines: lines, request: request));
    if (v == null) return;
    await _do(() async {
      final d = (await ref.read(pharmacyProvider.future));
      final t = await sendTransfer(ref.read(recordStoreProvider), fromId: d.branch, toId: v.other, toName: name(v.other), by: await _by(), note: v.note, request: request, lines: [
        for (final l in v.lines) (productId: l.productId, name: l.name, qty: l.qty, stock: d.stockOf(l.productId), batches: d.stock.batchesOf(l.productId)),
      ]);
      if (mounted) setState(() => _tab = 'outgoing');
      return '${t['number']} sent to ${name(v.other)}';
    });
  }

  Future<void> _ask(List<Rec> others, String Function(Object?) name) async {
    final v = await showAppDialog<_Lines>(context: context, builder: (_) => _LinesDialog(others: others, other: '${others.first['id']}', name: name, asking: true));
    if (v == null) return;
    await _do(() async {
      final d = await ref.read(pharmacyProvider.future);
      final t = await requestStock(ref.read(recordStoreProvider), fromId: v.other, fromName: name(v.other), toId: d.branch, by: await _by(), note: v.note, lines: v.lines);
      if (mounted) setState(() => _tab = 'requests');
      return '${t['number']} sent to ${name(v.other)}';
    });
  }

  Future<void> _answer(Rec t, String status, String Function(Object?) name, String branch) async {
    final decline = status == 'Declined';
    final why = await askReason(context, title: '${decline ? 'Decline' : 'Cancel'} ${t['number']}?', min: decline ? 3 : 0, yes: decline ? 'Decline' : 'Cancel request', no: 'Back',
        message: decline ? '${name(t['toId'])} will see your reason.' : '${name(t['fromId'])} will no longer see it as waiting.');
    if (why == null) return;
    await _do(() async {
      if (!await answerRequest(ref.read(recordStoreProvider), t, status: status, why: why, by: await _by(), branch: branch)) throw TransferProblem('Nothing was changed: it was already answered');
      return '${t['number']} ${status.toLowerCase()}';
    });
  }

  Future<void> _receive(Rec t, String Function(Object?) name) async {
    final v = await showAppDialog<Map<int, double>>(context: context, builder: (_) => _ReceiveDialog(t));
    if (v == null) return;
    await _do(() async {
      if (!await receiveTransfer(ref.read(recordStoreProvider), t, received: v, fromName: name(t['fromId']), by: await _by())) throw TransferProblem('${t['number']} was already received; nothing was added');
      return '${t['number']} received into stock';
    });
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, branches = ref.watch(tableProvider('branches')).value, all = ref.watch(tableProvider('transfers')).value;
    if (d == null || branches == null || all == null) return const PageSkeleton();
    String name(Object? id) => '${branches.where((b) => b['id'] == id).firstOrNull?['name'] ?? '—'}';
    final here = d.branch, others = branches.where((b) => b['id'] != here).toList(), quiet = Theme.of(context).textTheme.bodySmall;
    final incoming = all.where((t) => t['toId'] == here && !isRequest(t)).toList(), outgoing = all.where((t) => t['fromId'] == here && !isRequest(t)).toList();
    final asked = all.where((t) => isRequest(t) && (t['fromId'] == here || t['toId'] == here)).toList();
    final waiting = incoming.where((t) => t['status'] == 'In transit').length, toAnswer = requestsFor(all, here).length;
    final list = [...switch (_tab) { 'incoming' => incoming, 'requests' => asked, _ => outgoing }]..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    final sold = others.isEmpty ? null : ref.watch(_soldProvider).value;
    final ideas = sold == null
        ? const <MoveIdea>[]
        : moveBeforeExpiry(products: [for (final p in d.products) if (d.stockOf(p.id) > 0) {'id': p.id, 'name': p.name, 'cost': p.cost, 'price': p.price}], stockOf: d.stockOf,
            batchesOf: (id) => [for (final b in d.stock.batchesOf(id)) (qty: b.qty, expiry: b.expiry)], branch: here, others: [for (final b in others) '${b['id']}'],
            stockAt: d.stock.index.ofProduct, sold: sold, now: DateTime.now());
    String with_(Rec t) => switch (_tab) {
          'incoming' => 'From ${name(t['fromId'])}',
          'outgoing' => 'To ${name(t['toId'])}',
          _ => t['toId'] == here ? 'You asked ${name(t['fromId'])}' : '${name(t['toId'])} asks you',
        };
    String items(Rec t) => recs(t['items']).map((i) => '${i['name']} ×${formatQty(num0(i['qty']))}').join(', ');
    List<Widget> acts(Map<String, Object?> t) => [
          if (_tab == 'incoming' && t['status'] == 'In transit') FilledButton.icon(key: Key('receive-${t['number']}'), onPressed: _busy ? null : () => _receive(t, name), icon: const Icon(Icons.inventory_outlined), label: const Text('Receive')),
          if (_tab == 'requests' && t['status'] == requested)
            if (t['fromId'] == here) ...[
              FilledButton.icon(key: Key('send-${t['number']}'), onPressed: _busy ? null : () => _send(others, name, to: '${t['toId']}', note: '${t['note'] ?? ''}', request: t, lines: linesToSend(t, d.stockOf)), icon: const Icon(Icons.send_outlined), label: const Text('Send it…')),
              OutlinedButton(key: Key('decline-${t['number']}'), onPressed: _busy ? null : () => _answer(t, 'Declined', name, here), child: const Text('Decline')),
            ] else
              OutlinedButton(key: Key('cancel-${t['number']}'), onPressed: _busy ? null : () => _answer(t, 'Cancelled', name, here), child: const Text('Cancel request')),
        ];
    return PageFrame(
      title: 'Stock Transfers',
      subtitle: '$waiting incoming waiting to be received${toAnswer > 0 ? ' · $toAnswer request${toAnswer == 1 ? '' : 's'} to answer' : ''}',
      actions: [
        OutlinedButton.icon(key: const Key('ask-stock'), onPressed: others.isEmpty || _busy ? null : () => _ask(others, name), icon: const Icon(Icons.pan_tool_outlined), label: const Text('Ask for stock')),
        FilledButton.icon(key: const Key('new-transfer'), onPressed: others.isEmpty || _busy ? null : () => _send(others, name), icon: const Icon(Icons.send_outlined), label: const Text('New transfer')),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (others.isEmpty) const Card(child: Padding(padding: EdgeInsets.all(12), child: Text('Transfers need a second branch. Ask your RxPOS provider to add one.'))),
        if (ideas.isNotEmpty) _Ideas(ideas, name: name, onSend: (to) => _send(others, name, to: to, note: 'Moved before it expires', lines: [
              for (final x in ideas) if (x.toId == to) {'productId': x.p['id'], 'name': x.p['name'], 'qty': tidy(x.qty)},
            ])),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [const ButtonSegment(value: 'incoming', label: Text('Incoming')), const ButtonSegment(value: 'outgoing', label: Text('Sent')), ButtonSegment(value: 'requests', label: Text(toAnswer > 0 ? 'Requests ($toAnswer)' : 'Requests'))],
            selected: {_tab},
            onSelectionChanged: (v) => setState(() {
              _tab = v.first;
              _most = _page;
            }),
          ),
        ),
        const SizedBox(height: 8),
        if (list.isEmpty)
          EmptyState(switch (_tab) {
            'requests' => 'No branch has asked for stock. Press Ask for stock to request some from another branch.',
            'incoming' => 'Nothing on its way to this branch. Stock another branch sends here shows up to receive.',
            _ => 'Nothing sent yet. Press New transfer to send stock to another branch.',
          })
        else
          Align(
            alignment: Alignment.centerRight,
            child: ExportButtons(name: 'transfers-$_tab', settings: d.settings, title: 'Stock transfers', csv: () => [
              for (final t in list) {'transfer': t['number'], 'date': t['date'], 'by': t['sentBy'] ?? t['requestedBy'], 'branch': with_(t), 'items': items(t), 'status': t['status'], if (_tab == 'requests') 'reason': t['answer'] ?? t['note'] ?? ''},
            ]),
          ),
        if (list.isNotEmpty)
          TableOrList(
            table: (_) => RecordTable<Map<String, Object?>>(
              id: 'transfers-$_tab', rows: list, currency: d.settings.currency, sortBy: 'date', sortDown: true, rowKey: (t) => Key('transfer-${t['number']}'), actions: acts, actionsWidth: _tab == 'outgoing' ? 0 : 230,
              cols: [
                RecordCol('number', 'Transfer', (t) => '${t['number']}\nby ${truthy(t['sentBy']) ? t['sentBy'] : t['requestedBy'] ?? ''}', sort: (t) => '${t['number']}', flex: 2),
                RecordCol('date', 'Date', (t) => showDateTime(t['date']), sort: (t) => '${t['date']}'),
                RecordCol('branch', _tab == 'requests' ? 'Request' : _tab == 'incoming' ? 'From' : 'To', with_, flex: 2),
                RecordCol('items', 'Items', items, sort: (t) => recs(t['items']).length, flex: 3),
                RecordCol('status', 'Status', (t) => '${t['status']}', cell: (t) => StatusPill('${t['status']}')),
                if (_tab == 'requests') RecordCol('answer', 'Reason', (t) => truthy(t['answer']) ? '${t['answer']}' : truthy(t['note']) ? '${t['note']}' : '—'),
              ],
            ),
            list: (context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (final t in list.take(_most))
          Card(
            key: Key('transfer-${t['number']}'),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text('${t['number']}', style: const TextStyle(fontWeight: FontWeight.w700))),
                  StatusPill('${t['status']}'),
                ]),
                Text(with_(t)),
                Text('${showDateTime(t['date'])} · by ${truthy(t['sentBy']) ? t['sentBy'] : t['requestedBy'] ?? ''}${truthy(t['receivedBy']) ? ' · received by ${t['receivedBy']}' : ''}', style: quiet),
                const SizedBox(height: 4),
                Text(items(t), maxLines: 4, overflow: TextOverflow.ellipsis),
                if (_tab == 'requests' && (truthy(t['answer']) || truthy(t['note']))) Text('${truthy(t['answer']) ? 'Reason: ${t['answer']}' : t['note']}', style: quiet),
                if (acts(t) case final a when a.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Wrap(spacing: 8, runSpacing: 8, children: a)),
              ]),
            ),
          ),
        if (list.length > _most) Padding(padding: const EdgeInsets.all(8), child: OutlinedButton(onPressed: () => setState(() => _most += _page), child: Text('Show more (${list.length - _most} left)'))),
            ]),
          ),
      ]),
    );
  }
}

/// Stock that will expire here but would sell at another branch: only a suggestion, a person sends it
class _Ideas extends StatelessWidget {
  const _Ideas(this.ideas, {required this.name, required this.onSend});
  final List<MoveIdea> ideas;
  final String Function(Object?) name;
  final ValueChanged<String> onSend;

  @override
  Widget build(BuildContext context) {
    final quiet = Theme.of(context).textTheme.bodySmall;
    return Card(
      key: const Key('move-before-expiry'),
      clipBehavior: Clip.antiAlias,
      child: ExpansionTile(
        initiallyExpanded: ideas.length <= 5,
        shape: const Border(),
        leading: Icon(Icons.event_busy_outlined, color: context.tones.warn),
        title: Text('${ideas.length == 1 ? '1 medicine will expire here but sells' : '${ideas.length} medicines will expire here but sell'} at another branch', style: const TextStyle(fontWeight: FontWeight.w700)),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final x in ideas.take(30))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${x.p['name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text('Expires ${showDate(x.expiry)} · ${formatQty(x.spare)} likely left over here', style: quiet),
                    Text('Better at ${name(x.toId)}: sells about ${jsText(jsRound(x.there * 30))} a month there, ${jsText(jsRound(x.here * 30))} here', style: quiet),
                  ]),
                ),
                const SizedBox(width: 8),
                Text('Send ${formatQty(x.qty)}', style: const TextStyle(fontWeight: FontWeight.w700)),
              ]),
            ),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final to in {for (final x in ideas) x.toId}) OutlinedButton.icon(onPressed: () => onSend(to), icon: const Icon(Icons.send_outlined), label: Text('Send to ${name(to)}…')),
          ]),
          const SizedBox(height: 4),
          Text('Worked out from the last 60 days of sales. You can change the quantities before sending.', style: quiet),
        ],
      ),
    );
  }
}

typedef _Lines = ({String other, String note, List<({String productId, String name, double qty})> lines});

/// The medicines to send, or to ask another branch for
class _LinesDialog extends ConsumerStatefulWidget {
  const _LinesDialog({required this.others, required this.other, required this.name, this.note = '', this.lines = const [], this.request, this.asking = false});
  final List<Rec> others, lines;
  final String other, note;
  final String Function(Object?) name;
  final Rec? request;
  final bool asking;
  @override
  ConsumerState<_LinesDialog> createState() => _LinesDialogState();
}

class _LinesDialogState extends ConsumerState<_LinesDialog> {
  late String _other = widget.other;
  late final _note = TextEditingController(text: widget.note);
  final _find = TextEditingController();
  late final _lines = [for (final l in widget.lines) (rec: l, qty: TextEditingController(text: '${l['qty']}'))];

  @override
  void dispose() {
    _note.dispose();
    _find.dispose();
    for (final l in _lines) {
      l.qty.dispose();
    }
    super.dispose();
  }

  void _add(Rec l) {
    if (!_lines.any((x) => x.rec['productId'] == l['productId'])) _lines.add((rec: l, qty: TextEditingController(text: '${l['qty']}')));
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const SizedBox();
    final asking = widget.asking, there = widget.name(_other), quiet = Theme.of(context).textTheme.bodySmall;
    double at(String branch, String id) => d.stock.index.ofProduct(branch, id);
    final found = _find.text.trim().isEmpty
        ? const <Product>[]
        : searchProducts(asking ? d.products : d.products.where((p) => d.stockOf(p.id) > 0).toList(), _find.text, stockOf: (p) => d.stockOf(p.id)).take(8);
    void low() {
      final list = lowHere([for (final p in d.products) if (!p.isCatalog) p.raw], at, d.branch, _other).where((l) => !_lines.any((x) => x.rec['productId'] == l['productId'])).toList();
      if (list.isEmpty) return say(context, 'Nothing low here that $there can spare');
      setState(() => list.forEach(_add));
    }

    return AlertDialog(
      title: Text(asking ? 'Ask another branch for stock' : widget.request == null ? 'New stock transfer' : 'Send ${widget.request!['number']} to $there'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (!asking) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('From ${widget.name(d.branch)}', style: quiet)),
            DropdownButtonFormField<String>(
              key: const Key('transfer-branch'),
              initialValue: _other,
              isExpanded: true,
              decoration: InputDecoration(labelText: asking ? 'Ask' : 'To branch'),
              items: [for (final b in widget.others) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}'))],
              onChanged: widget.request != null ? null : (v) => setState(() => _other = v!),
            ),
            const SizedBox(height: 8),
            TextField(controller: _note, decoration: const InputDecoration(labelText: 'Note')),
            const SizedBox(height: 8),
            TextField(key: const Key('transfer-search'), controller: _find, onChanged: (_) => setState(() {}), decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: asking ? 'Search a medicine to ask for…' : 'Search medicine to send…')),
            for (final p in found)
              ListTile(
                key: Key('pick-${p.id}'),
                dense: true,
                title: Text(p.name),
                subtitle: Text('${formatQty(d.stockOf(p.id))} here · ${formatQty(at(_other, p.id))} at $there'),
                trailing: const Icon(Icons.add),
                onTap: () => setState(() {
                  _add({'productId': p.id, 'name': p.name, 'qty': 1});
                  _find.clear();
                }),
              ),
            if (asking) Align(alignment: Alignment.centerLeft, child: TextButton.icon(key: const Key('add-low'), onPressed: low, icon: const Icon(Icons.trending_down), label: const Text('Add what is low here'))),
            if (_lines.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 16), child: Text(asking ? 'Search above, or add what is low here' : 'Search above to add the medicines to send', style: quiet)),
            for (final (i, l) in _lines.indexed)
              Padding(
                key: ObjectKey(l.qty),
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${l.rec['name']}'),
                      Text('${formatQty(at(d.branch, '${l.rec['productId']}'))} here${asking ? ' · ${formatQty(at(_other, '${l.rec['productId']}'))} at $there' : ''}${l.rec['asked'] == null ? '' : ' · asked for ${formatQty(num0(l.rec['asked']))}'}',
                          style: quiet?.copyWith(color: jsNumber(l.qty.text) > at(asking ? _other : d.branch, '${l.rec['productId']}') ? context.tones.warn : null)),
                    ]),
                  ),
                  SizedBox(width: 84, child: TextField(key: Key('transfer-qty-$i'), controller: l.qty, onChanged: (_) => setState(() {}), keyboardType: const TextInputType.numberWithOptions(decimal: true), textAlign: TextAlign.right,
                      decoration: InputDecoration(isDense: true, labelText: asking ? 'Ask for' : 'Send'))),
                  IconButton(tooltip: 'Remove ${l.rec['name']}', onPressed: () => setState(() => _lines.removeAt(i)), icon: const Icon(Icons.close)),
                ]),
              ),
            if (asking) Text('No stock moves until $there sends it.', style: quiet),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          key: const Key('transfer-save'),
          onPressed: () {
            final lines = [
              for (final l in _lines) if (jsNumber(l.qty.text) > 0) (productId: '${l.rec['productId']}', name: '${l.rec['name']}', qty: jsNumber(l.qty.text).toDouble()),
            ];
            // said here, so what was typed is not lost
            if (lines.isEmpty) return say(context, 'Add at least one medicine', error: true);
            final short = asking ? null : lines.where((l) => l.qty > d.stockOf(l.productId)).firstOrNull;
            if (short != null) return say(context, 'Only ${formatQty(d.stockOf(short.productId))} ${short.name} in stock', error: true);
            Navigator.pop<_Lines>(context, (other: _other, note: _note.text.trim(), lines: lines));
          },
          child: Text(asking ? 'Send request' : 'Send stock'),
        ),
      ],
    );
  }
}

class _ReceiveDialog extends StatefulWidget {
  const _ReceiveDialog(this.t);
  final Rec t;
  @override
  State<_ReceiveDialog> createState() => _ReceiveDialogState();
}

class _ReceiveDialogState extends State<_ReceiveDialog> {
  late final _items = recs(widget.t['items']), _qty = [for (final i in _items) TextEditingController(text: formatQty(num0(i['qty'])))];

  @override
  void dispose() {
    for (final c in _qty) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text('Receive ${widget.t['number']}'),
        content: SizedBox(
          width: 460,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('Enter what actually arrived. Any shortage is recorded.'),
              for (final (n, i) in _items.indexed)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Row(children: [
                    Expanded(child: Text('${i['name']}\nSent ${formatQty(num0(i['qty']))}')),
                    SizedBox(width: 96, child: TextField(key: Key('receive-qty-$n'), controller: _qty[n], textAlign: TextAlign.right, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(isDense: true, labelText: 'Received'))),
                  ]),
                ),
            ]),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(
            key: const Key('receive-save'),
            onPressed: () {
              final got = <int, double>{};
              for (final (n, i) in _items.indexed) {
                final text = _qty[n].text.replaceAll(',', '').trim(), v = text.isEmpty ? 0.0 : double.tryParse(text), sent = num0(i['qty']);
                if (v == null || v < 0 || v > sent) return say(context, '${i['name']}: enter 0 to ${formatQty(sent)}', error: true);
                got[n] = v;
              }
              Navigator.pop(context, got);
            },
            child: const Text('Receive into stock'),
          ),
        ],
      );
}
