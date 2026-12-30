// Correcting a past sale, and who changed it before (src/pages/Sales.tsx SaleEditor and EditHistory).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/kits.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../sales_pos/domain/cart.dart' show walkIn;
import '../domain/sale_edit.dart';

/// Who changed a sale, when, why, and what it was before and after.
class EditHistoryView extends StatelessWidget {
  const EditHistoryView({super.key, required this.changes, required this.settings});
  final List<SaleChange> changes;
  final PharmacySettings settings;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    String money(Object? v) => v == null ? '—' : settings.money(v is num ? v : num.tryParse('$v') ?? 0);
    TableRow row(String k, String a, String b, bool changed) => TableRow(children: [
          Text(k, style: t.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700)),
          Text(a, style: t.textTheme.bodySmall),
          Text(b, style: t.textTheme.bodySmall?.copyWith(fontWeight: changed ? FontWeight.w800 : null, color: changed ? context.tones.warn : null)),
        ]);
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Edit history (${changes.length})', style: t.textTheme.titleSmall),
          for (final x in changes) ...[
            const Divider(),
            Text('${x.by}${x.role.isEmpty ? '' : ' · ${x.role}'} · ${showDateTime(x.at)}', style: const TextStyle(fontWeight: FontWeight.w700)),
            if (x.reason.isNotEmpty) Text('Reason: ${x.reason}'),
            if (x.recordOnly) Text('Record only (stock not moved)', style: t.textTheme.bodySmall),
            Table(columnWidths: const {0: FixedColumnWidth(80)}, children: [
              row('Total', money(x.before?['total']), money(x.after?['total']), x.changed('total')),
              if (x.before?['items'] != null || x.after?['items'] != null) row('Items', '${x.before?['items'] ?? '—'}', '${x.after?['items'] ?? '—'}', x.changed('items')),
              if (x.changed('payment')) row('Payment', '${x.before!['payment']}', '${x.after!['payment']}', true),
              if (x.changed('customer')) row('Customer', '${x.before!['customer']}', '${x.after!['customer']}', true),
              if (x.changed('discount')) row('Discount', money(x.before!['discount']), money(x.after!['discount']), true),
            ]),
          ],
        ]),
      ),
    );
  }
}

/// Correct a past sale: lines, quantities, prices, client, payment, discount, with a reason (sales.edit).
class SaleEditor extends ConsumerStatefulWidget {
  const SaleEditor({super.key, required this.sale});
  final Sale sale;
  @override
  ConsumerState<SaleEditor> createState() => _SaleEditorState();
}

class _SaleEditorState extends ConsumerState<SaleEditor> {
  bool _isKit(String id) => rawSaleItems(widget.sale.raw).any((r) => '${r['id']}' == id && r['kit'] is Map);
  late List<EditLine> _lines = [for (final i in widget.sale.items) EditLine(id: i.id, name: i.name, price: i.price, qty: i.qty, cost: i.cost, original: i)];
  late String _customerId = widget.sale.customerId, _payment = widget.sale.payment;
  late double _discount = widget.sale.discount, _paid = widget.sale.paid;
  final _reason = TextEditingController();
  String _q = '';
  bool _saving = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const PageSkeleton();
    final s = widget.sale, st = d.settings;
    final methods = d.settings.methods;
    final type = methods.where((m) => m.name == _payment).firstOrNull?.type ?? (_payment == 'Credit' ? 'credit' : 'cash');
    final total = editTotals(s, _lines, _discount, settings: st, product: d.stock.productOf).total;
    final matches = _q.trim().isEmpty
        ? d.products.take(0).toList()
        : searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id)).where((p) => d.stockOf(p.id) > 0 && !_lines.any((l) => l.id == p.id)).take(8).toList();
    final phone = MediaQuery.sizeOf(context).width < 600;
    final recordOnly = '${s.raw['imported'] ?? ''}'.isNotEmpty;
    Widget num(String key, double v, ValueChanged<double> set, {double width = 90}) => SizedBox(
          width: width,
          child: TextFormField(
            key: Key(key),
            initialValue: v == v.roundToDouble() ? '${v.toInt()}' : '$v',
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: const InputDecoration(isDense: true),
            onChanged: (x) => setState(() => set(double.tryParse(x.replaceAll(',', '')) ?? 0)),
          ),
        );
    return AlertDialog(
      title: Text('Edit sale ${s.number}'),
      content: SizedBox(
        width: 640,
        child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Wrap(spacing: 12, runSpacing: 8, children: [
            SizedBox(width: 260, child: DropdownButtonFormField<String>(
              initialValue: d.customers.any((c) => c.id == _customerId) ? _customerId : null,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Customer'),
              items: [for (final c in d.customers) DropdownMenuItem(value: c.id, child: Text(c.name))],
              onChanged: (v) => setState(() => _customerId = v ?? walkIn),
            )),
            SizedBox(width: 200, child: DropdownButtonFormField<String>(
              initialValue: _payment,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Payment'),
              items: [for (final m in {...methods.map((m) => m.name), s.payment}) DropdownMenuItem(value: m, child: Text(m))],
              onChanged: (v) => setState(() => _payment = v ?? _payment),
            )),
          ]),
          const SizedBox(height: 10),
          for (var k = 0; k < _lines.length; k++)
            Wrap(spacing: 4, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, alignment: WrapAlignment.end, children: [
              SizedBox(width: phone ? 1000 : 230, child: Text(_isKit(_lines[k].id) ? '${_lines[k].name} (KIT)' : _lines[k].name)),
              const Text('Qty '),
              // a kit's count can't be changed here: remove the line (its medicines go back to stock) or refund the sale
              if (_isKit(_lines[k].id))
                Tooltip(message: "A kit's count can't be changed here: remove the line or refund the sale", child: SizedBox(width: 70, child: Text(formatQty(_lines[k].qty), textAlign: TextAlign.center)))
              else
                num('edit-qty-${_lines[k].id}', _lines[k].qty, (v) => _lines[k] = _lines[k].copyWith(qty: v), width: 70),
              const Text('  Price '),
              num('edit-price-${_lines[k].id}', _lines[k].price, (v) => _lines[k] = _lines[k].copyWith(price: v)),
              SizedBox(width: 110, child: Text(st.money(_lines[k].qty.roundToDouble() * _lines[k].price), textAlign: TextAlign.right)),
              IconButton(tooltip: 'Remove', icon: const Icon(Icons.delete_outline, size: 18), onPressed: () => setState(() => _lines = [..._lines]..removeAt(k))),
            ]),
          const SizedBox(height: 6),
          TextField(decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Add a medicine to this sale…', isDense: true), onChanged: (v) => setState(() => _q = v)),
          for (final p in matches)
            ListTile(
              dense: true,
              leading: const Icon(Icons.add, size: 18),
              title: Text(p.name),
              subtitle: Text('${formatQty(d.stockOf(p.id))} in stock · ${st.money(p.price)}'),
              onTap: () => setState(() {
                _lines = [..._lines, EditLine(id: p.id, name: p.name, price: p.price, qty: 1, cost: p.cost)];
                _q = '';
              }),
            ),
          const SizedBox(height: 8),
          Wrap(spacing: 16, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.end, children: [
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('Discount'), num('edit-discount', _discount, (v) => _discount = v, width: 120)]),
            if (type == 'credit') Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('Amount paid (rest on credit)'), num('edit-paid', _paid, (v) => _paid = v, width: 140)]),
          ]),
          TextField(
            key: const Key('edit-reason'),
            controller: _reason,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(labelText: 'Reason for the change (kept in the audit log)', hintText: 'e.g. wrong quantity entered, price correction'),
          ),
          const SizedBox(height: 10),
          Row(children: [const Expanded(child: Text('Was')), Text(st.money(s.total))]),
          Row(children: [const Expanded(child: Text('New total', style: TextStyle(fontWeight: FontWeight.w800))), Text(st.money(total), style: const TextStyle(fontWeight: FontWeight.w800))]),
          if (recordOnly) Text('This sale was copied from ${s.raw['imported']}. Changes correct the record only; stock is not moved.', style: Theme.of(context).textTheme.bodySmall),
          if (editHistory(s).isNotEmpty) ExpansionTile(title: Text('Earlier changes (${editHistory(s).length})'), children: [EditHistoryView(changes: editHistory(s), settings: st)]),
        ])),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(
          onPressed: _saving ? null : () async {
            setState(() => _saving = true);
            final session = await ref.read(sessionControllerProvider.future);
            try {
              await editSale(ref.read(recordStoreProvider), s, lines: _lines, customerId: _customerId,
                  customerName: d.customers.where((c) => c.id == _customerId).firstOrNull?.name ?? 'Walk-in Customer', payment: _payment, methodType: type,
                  discount: _discount, paid: _paid, reason: _reason.text, user: session?.userName ?? '', role: session?.role ?? '', stock: d.stock, settings: st);
              if (context.mounted) Navigator.pop(context, true);
            } on SaleEditProblem catch (e) {
              if (context.mounted) say(context, e.message, error: true);
              // refunded, returned or changed since: this form is out of date
              if (e is SaleEditStale && context.mounted) Navigator.pop(context, false);
            } finally {
              if (mounted) setState(() => _saving = false);
            }
          },
          child: const Text('Save changes'),
        ),
      ],
    );
  }
}
