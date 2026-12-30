// The refund sheet (src/components/RefundSheet.tsx): before a refund, one sheet shows each line, how much of it comes
// back (whole packs and kits; all of it at first) and the batch its stock goes back to, the money going back and how,
// whether the sale is in a closed day, and asks why. Null when the sale is kept.
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/returns.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/manager_approval.dart';
import '../domain/refund.dart';

typedef Picks = List<({int line, num qty})>;

/// The reason, the manager who approved it (empty when none was needed) and what comes back ([picks] null: the whole sale).
typedef RefundChoice = ({String why, String approvedBy, Picks? picks});

Future<RefundChoice?> showRefundSheet(BuildContext context, Sale sale, PharmacySettings st,
        {List<Rec> returns = const [], List<Rec> batches = const [], bool closedDay = false, ManagerApproval? approval}) =>
    showAppDialog<RefundChoice>(context: context, builder: (_) => RefundSheet(sale: sale, settings: st, returns: returns, batches: batches, closedDay: closedDay, approval: approval));

class RefundSheet extends StatefulWidget {
  const RefundSheet({super.key, required this.sale, required this.settings, this.returns = const [], this.batches = const [], this.closedDay = false, this.approval});
  final Sale sale;
  final PharmacySettings settings;
  /// what was returned of the sale before
  final List<Rec> returns;
  final List<Rec> batches;
  final bool closedDay;
  /// who can approve a refund over the limit, when the person refunding can't (asked only when this one is over it)
  final ManagerApproval? approval;
  @override
  State<RefundSheet> createState() => _RefundSheetState();
}

class _RefundSheetState extends State<RefundSheet> {
  String? _reason, _approver, _approveErr;
  bool _busy = false;
  final _note = TextEditingController(), _secret = TextEditingController();
  late final _open = returnable(widget.sale.raw, widget.returns);
  /// how many of each line come back, in the line's own step (packs, kits or units)
  late final _take = {for (final x in _open) x.line: TextEditingController(text: jsText(x.left / x.step))};

  @override
  void dispose() {
    for (final c in [_note, _secret, ..._take.values]) {
      c.dispose();
    }
    super.dispose();
  }

  double _max(OpenLine x) => x.left / x.step;
  double _of(OpenLine x) => (double.tryParse(_take[x.line]!.text) ?? 0).floorToDouble().clamp(0, _max(x)).toDouble();
  void _set(OpenLine x, double n) => setState(() => _take[x.line]!.text = jsText(n.clamp(0, _max(x))));

  String _batch(Object? id) => id == null ? 'no batch' : '${widget.batches.where((b) => b['id'] == id).firstOrNull?['batch'] ?? 'batch'}';
  String _unit(Rec i) => i['kit'] is Map ? 'kit' : i['pack'] is Map ? '${rec(i['pack'])['name']}'.toLowerCase() : '';

  String get _why => _reason == 'Other' ? _note.text.trim() : [?_reason, if (_note.text.trim().isNotEmpty) _note.text.trim()].join(': ');
  bool get _reasoned => _reason != null && (_reason != 'Other' || _note.text.trim().isNotEmpty);

  Future<void> _go(Picks? picks, bool ask) async {
    var by = '';
    if (ask) {
      final a = widget.approval!, who = a.approvers.where((x) => x.$1 == _approver).firstOrNull;
      if (who == null || _secret.text.isEmpty) return setState(() => _approveErr = 'Choose the manager and enter their PIN or password.');
      setState(() => _busy = true);
      final ok = await a.verify(who.$1, _secret.text).catchError((_) => false);
      if (!mounted) return;
      if (!ok) {
        _secret.clear();
        return setState(() {
          _busy = false;
          _approveErr = 'That PIN or password is not right for ${who.$2}.';
        });
      }
      by = who.$2;
    }
    Navigator.pop(context, (why: _why, approvedBy: by, picks: picks));
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.sale, st = widget.settings, t = Theme.of(context), quiet = t.textTheme.bodySmall;
    String money(num n) => st.money(n);
    final picks = [for (final x in _open) if (_of(x) > 0) (line: x.line, qty: _of(x) * x.step)];
    // an old sale without lines to pick is refunded whole
    final old = widget.returns.isEmpty && _open.isEmpty;
    final got = old ? (plan: null, error: null) : planReturn(s.raw, widget.returns, picks, st.decimalPlaces), plan = got.plan;
    final fine = old || plan != null, whole = widget.returns.isEmpty && (old || plan?.full == true), all = refundMoney(s);
    final back = old ? all.back : plan?.back ?? 0.0, unpaid = old ? all.unpaid : plan?.unpaid ?? 0.0, insurer = old ? all.insurer : plan?.insurer ?? 0.0;
    final ask = widget.approval != null && back > widget.approval!.limit;
    final planned = {for (final i in plan?.items ?? const <Rec>[]) i['line']: i};
    Widget line(String a, String b) => Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Row(children: [Expanded(child: Text(a)), Text(b)]));
    return AlertDialog(
      title: Text('Refund ${s.number}'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Text('${showDateTime(s.date)} · ${s.customerName.isEmpty ? 'Walk-in' : s.customerName} · sold by ${s.cashier.isEmpty ? '—' : s.cashier}', style: quiet),
          if (widget.closedDay)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Row(children: [
                Icon(Icons.warning_amber_rounded, color: t.colorScheme.error, size: 18),
                const SizedBox(width: 6),
                Expanded(child: Text('This sale is in a closed day. The refund counts today, and the owner sees it among the sales to check.', style: TextStyle(color: t.colorScheme.error))),
              ]),
            ),
          if (widget.returns.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text('Returned before: ${[for (final r in widget.returns) '${r['number']} (${money(-num0(r['total']))})'].join(', ')}. What is left can be returned now.', key: const Key('returned-before')),
            ),
          const Divider(),
          for (final x in _open)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(child: Text('${x.item['name']}', style: const TextStyle(fontWeight: FontWeight.w600))),
                  const SizedBox(width: 8),
                  Text(money(x.sold == 0 ? 0 : (x.sold * num0(x.item['price']) - num0(x.item['discount'])) * _of(x) * x.step / x.sold)),
                ]),
                Wrap(spacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  IconButton(tooltip: 'Return fewer of ${x.item['name']}', onPressed: _of(x) > 0 ? () => _set(x, _of(x) - 1) : null, icon: const Icon(Icons.remove)),
                  SizedBox(
                    width: 64,
                    child: TextField(
                      key: Key('return-${x.line}'),
                      controller: _take[x.line],
                      textAlign: TextAlign.center,
                      keyboardType: TextInputType.number,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      decoration: const InputDecoration(isDense: true),
                      onChanged: (v) => (double.tryParse(v) ?? 0) > _max(x) ? _set(x, _max(x)) : setState(() {}),
                    ),
                  ),
                  IconButton(tooltip: 'Return more of ${x.item['name']}', onPressed: _of(x) < _max(x) ? () => _set(x, _of(x) + 1) : null, icon: const Icon(Icons.add)),
                  Text([
                    'of ${jsText(_max(x))}${_unit(x.item).isEmpty ? '' : ' ${_unit(x.item)}${_max(x) == 1 ? '' : 's'}'}',
                    if (x.returned > 0) '${jsText(x.returned / x.step)} back already',
                  ].join(' · '), style: quiet),
                ]),
                if (planned[x.line] case final p?)
                  Text(
                    'Back to stock: ${[
                      for (final (id, batchId, qty) in stockParts(p))
                        '${formatQty(-qty)}${p['kit'] is Map ? ' × ${recs(rec(p['kit'])['components']).where((c) => '${c['id']}' == id).firstOrNull?['name'] ?? 'item'}' : ''} · ${_batch(batchId)}',
                    ].join(', ')}',
                    style: quiet,
                  ),
              ]),
            ),
          if (!fine && got.error != null) Text(got.error!, style: TextStyle(color: context.tones.warn)),
          const Divider(),
          line('Sale total', money(s.total)),
          if (!whole && plan != null) line('${plan.full ? 'The rest of the sale' : 'Part of the sale'} returned', money(plan.total)),
          Row(children: [
            const Expanded(child: Text('Money back to the customer', style: TextStyle(fontWeight: FontWeight.w800))),
            Text(money(back), key: const Key('money-back'), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 22)),
          ]),
          if (unpaid > 0.005) line('Unpaid balance cancelled', money(unpaid)),
          if (insurer > 0.005) line('No longer billed to ${firstOf(rec(s.raw['insurance'])['insurer'] ?? 'the insurer', 80)}', money(insurer)),
          const SizedBox(height: 6),
          Text((plan?.tenders.length ?? 0) > 1 ? howBack(plan!.tenders, money) : refundHow(s, back, money), style: quiet),
          Text(whole ? 'Every item goes back into stock, in the batch it came from.' : 'What is returned goes back into stock, in the batch it came from. A credit note is made for it; the sale stays as it was.', style: quiet),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            key: const Key('refund-reason'),
            initialValue: _reason,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Why is it refunded?'),
            items: [for (final r in refundReasons) DropdownMenuItem(value: r, child: Text(r))],
            onChanged: (v) => setState(() => _reason = v),
          ),
          const SizedBox(height: 8),
          TextField(
            key: const Key('refund-note'),
            controller: _note,
            maxLength: 200,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              labelText: _reason == 'Other' ? 'Say why' : 'Note (optional)',
              hintText: _reason == 'Side effect or reaction' ? 'What happened (also record it on the customer)' : null,
            ),
          ),
          if (ask) ...[
            const SizedBox(height: 8),
            Text('A manager must approve a refund over ${money(widget.approval!.limit)}', key: const Key('refund-approve'), style: const TextStyle(fontWeight: FontWeight.w700)),
            if (widget.approval!.approvers.isEmpty)
              Text('This pharmacy has no other manager to approve it. Ask a manager to do the refund.', style: quiet)
            else ...[
              DropdownButtonFormField<String>(
                key: const Key('refund-approver'),
                initialValue: _approver,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Manager'),
                items: [for (final (id, name) in widget.approval!.approvers) DropdownMenuItem(value: id, child: Text(name))],
                onChanged: (v) => setState(() {
                  _approver = v;
                  _approveErr = null;
                }),
              ),
              TextField(
                key: const Key('refund-secret'),
                controller: _secret,
                obscureText: true,
                autocorrect: false,
                enableSuggestions: false,
                onChanged: (_) => setState(() => _approveErr = null),
                decoration: const InputDecoration(labelText: 'Their PIN or password'),
              ),
            ],
            if (_approveErr != null) Text(_approveErr!, style: TextStyle(color: t.colorScheme.error)),
          ],
        ])),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Keep the sale')),
        FilledButton.icon(
          key: const Key('refund-go'),
          style: FilledButton.styleFrom(backgroundColor: t.colorScheme.error, foregroundColor: t.colorScheme.onError),
          onPressed: fine && _reasoned && !_busy && !(ask && widget.approval!.approvers.isEmpty) ? () => _go(whole ? null : picks, ask) : null,
          icon: const Icon(Icons.undo),
          label: Text(whole ? 'Refund ${money(back)}' : 'Return and give back ${money(back)}'),
        ),
      ],
    );
  }
}
