import 'package:material_ui/material_ui.dart';
import '../../branches/presentation/working_branch.dart';
import '../../../core/theme/line_colors.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:printing/printing.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/presentation/date_cell.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';
import '../../auth/application/session_controller.dart';
import '../domain/supplier_return.dart';
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

const returnReasons = ['Expired', 'Short expiry', 'Damaged', 'Wrong item delivered', 'Recall', 'Other'];

/// Returns to Supplier (src/pages/Returns.jsx): expired, damaged or wrong stock goes back; the supplier gives a credit
/// note (we owe them less) or refunds the money. New return with several lines from any medicine; view a return and
/// its return note (PDF); CSV.
class ReturnsScreen extends ConsumerStatefulWidget {
  const ReturnsScreen({super.key});
  @override
  ConsumerState<ReturnsScreen> createState() => _ReturnsScreenState();
}

class _ReturnsScreenState extends ConsumerState<ReturnsScreen> {
  String _q = '';
  String? _branch;

  @override
  Widget build(BuildContext context) {
    final branch = listBranch(ref, _branch), rows = ref.watch(tableProvider('supplierReturns')).value?.where((r) => inList(r, branch)).toList();
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    if (rows == null) return const PageSkeleton();
    final q = _q.trim().toLowerCase();
    List<Map> items(Map r) => ((r['items'] as List?) ?? const []).cast<Map>();
    final list = rows.where((r) => q.isEmpty || [r['number'], r['supplierName'], r['creditNote'], ...items(r).map((i) => i['name'])].join(' ').toLowerCase().contains(q)).toList()
      ..sort((a, b) => '${b['date']}${b['at']}'.compareTo('${a['date']}${a['at']}'));
    return PageFrame(
      title: 'Returns to Supplier',
      subtitle: '${rows.length} return${rows.length == 1 ? '' : 's'} · ${st.money(rows.fold<double>(0, (a, r) => a + ((r['total'] as num?) ?? 0)))} credited or refunded',
      actions: [
        BranchFilter(value: branch, onChanged: (v) => setState(() => _branch = v)),
        SearchField(onChanged: (v) => setState(() => _q = v)),
        ExportButtons(name: 'supplier-returns', settings: st, csv: () => [
          for (final r in list)
            for (final i in items(r))
              {'date': r['date'], 'number': r['number'], 'supplier': r['supplierName'], 'creditNote': r['creditNote'], 'settled': r['settle'] == 'cash' ? 'Refund' : 'Credit note',
                'medicine': i['name'], 'batch': i['batch'], 'expiry': i['expiry'], 'qty': i['qty'], 'credit': i['credit'], 'total': ((i['qty'] as num?) ?? 0) * ((i['credit'] as num?) ?? 0), 'reason': i['reason'], 'by': r['by']},
        ]),
        FilledButton.icon(onPressed: () => showReturnForm(context, ref), icon: const Icon(Icons.add), label: const Text('New return')),
      ],
      child: list.isEmpty
          ? const EmptyState('No returns yet. Expired or damaged stock can go back to the supplier for a credit note or refund.')
          : ListView.separated(
              itemCount: list.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: hued((_, i) {
                final r = list[i];
                final names = items(r).map((x) => '${x['name']}').toList();
                return SwipeOpen(left: ('View', () => _view(r, st)), child: ListTile(
                  title: Text('${r['number']} · ${r['supplierName']}'),
                  subtitle: Text('${showDate('${r['date']}')} · ${names.take(2).join(', ')}${names.length > 2 ? ' +${names.length - 2}' : ''} · '
                      '${r['settle'] == 'cash' ? 'Refund' : 'Credit note${'${r['creditNote'] ?? ''}'.isEmpty ? '' : ' ${r['creditNote']}'}'}'),
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                    Text(st.money((r['total'] as num?) ?? 0), style: const TextStyle(fontWeight: FontWeight.w700)),
                    TextButton(onPressed: () => _view(r, st), child: const Text('View')),
                  ]),
                  onTap: () => _view(r, st),
                ));
              }),
            ),
    );
  }

  Future<void> _view(Map<String, Object?> r, PharmacySettings st) async {
    final banks = await ref.read(recordStoreProvider).rows('banks');
    if (!mounted) return;
    final items = ((r['items'] as List?) ?? const []).cast<Map>();
    final bank = banks.where((b) => b['id'] == r['bankId']).firstOrNull?['name'] ?? 'Cash at hand';
    List<String> row(Map i) => ['${i['name']}', '${i['batch'] ?? ''}', showDate('${i['expiry'] ?? ''}'), '${i['reason'] ?? ''}', formatQty(i['qty'] as num? ?? 0), st.money(i['credit'] as num? ?? 0),
      st.money(((i['qty'] as num?) ?? 0) * ((i['credit'] as num?) ?? 0))];
    await showAppDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Return ${r['number']}'),
        content: SizedBox(
          width: 600,
          child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${showDate('${r['date']}')} · ${r['supplierName']} · ${r['settle'] == 'cash' ? 'refund to $bank' : 'credit note ${'${r['creditNote'] ?? ''}'.isEmpty ? '(number to follow)' : r['creditNote']}'} · by ${r['by']}'),
            const Divider(),
            for (final i in items)
              ListTile(dense: true, title: Text('${i['name']} · batch ${i['batch'] ?? '—'}${'${i['expiry'] ?? ''}'.isEmpty ? '' : ' · exp ${showDate('${i['expiry']}')}'}'),
                  subtitle: Text('${i['reason'] ?? ''} · ${formatQty(i['qty'] as num? ?? 0)} × ${st.money(i['credit'] as num? ?? 0)}'),
                  trailing: Text(st.money(((i['qty'] as num?) ?? 0) * ((i['credit'] as num?) ?? 0)))),
            if ('${r['note'] ?? ''}'.isNotEmpty) Text('${r['note']}'),
            Text('Total ${st.money((r['total'] as num?) ?? 0)}', style: const TextStyle(fontWeight: FontWeight.w800)),
          ])),
        ),
        actions: [
          TextButton.icon(
            onPressed: () => Printing.layoutPdf(name: 'Return note ${r['number']}', onLayout: (_) => tablesPdf(st, title: 'Return note ${r['number']}', subtitle: '${st.name} to ${r['supplierName']} · ${showDate('${r['date']}')}', tables: [
              PdfTable(heading: 'Return ${r['number']} to ${r['supplierName']}', head: const ['Medicine', 'Batch', 'Expiry', 'Reason', 'Qty', 'Credit / unit', 'Total'], numeric: const [4, 5, 6],
                  body: [for (final i in items) row(i)], foot: ['', '', '', '', '', 'Total', st.money((r['total'] as num?) ?? 0)]),
            ])),
            icon: const Icon(Icons.picture_as_pdf_outlined),
            label: const Text('Return note (PDF)'),
          ),
          FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Close')),
        ],
      ),
    );
  }
}

/// Return one batch to a supplier (from Expiring / Expired or Inventory): the return form with that line.
Future<void> returnDialog(BuildContext context, WidgetRef ref, Product p, BatchStock b, String reason) => showReturnForm(context, ref, pre: (p: p, b: b, reason: reason));

/// The supplier that delivered a batch (from the purchase that received it).
String supplierOfBatch(List<Map<String, Object?>> purchases, String? batchId) => batchId == null
    ? ''
    : '${purchases.where((p) => ((p['items'] as List?) ?? const []).cast<Map>().any((i) => i['batchId'] == batchId)).firstOrNull?['supplierId'] ?? ''}';

class _Line {
  _Line(this.p, this.b, {required this.reason}) : qty = TextEditingController(text: formatQty(b == null ? 1 : (b.qty < 1 ? 1 : b.qty))),
      credit = TextEditingController(text: formatQty(b != null && b.cost != 0 ? b.cost : p.cost));
  final Product p;
  BatchStock? b;
  String reason;
  final TextEditingController qty, credit;
  double get value => (double.tryParse(qty.text) ?? 0) * (double.tryParse(credit.text) ?? 0);
}

Future<void> showReturnForm(BuildContext context, WidgetRef ref, {({Product p, BatchStock b, String reason})? pre}) async {
  final store = ref.read(recordStoreProvider);
  final d = await ref.read(pharmacyProvider.future), purchases = await store.rows('purchases'), banks = await store.rows('banks');
  if (!context.mounted) return;
  if (d.suppliers.isEmpty) return say(context, 'Add the supplier first (Suppliers page)', error: true);
  final said = await showAppDialog<String>(context: context, builder: (_) => ReturnForm(purchases: purchases, banks: banks, pre: pre));
  if (said != null && context.mounted) say(context, said);
}

/// The return form. It stays open, with what was typed, until the return is saved or cancelled.
class ReturnForm extends ConsumerStatefulWidget {
  const ReturnForm({super.key, required this.purchases, required this.banks, this.pre});
  final List<Map<String, Object?>> purchases, banks;
  final ({Product p, BatchStock b, String reason})? pre;
  @override
  ConsumerState<ReturnForm> createState() => _ReturnFormState();
}

class _ReturnFormState extends ConsumerState<ReturnForm> {
  late final lines = <_Line>[if (widget.pre case final x?) _Line(x.p, x.b, reason: x.reason)];
  late String _supplier = supplierOfBatch(widget.purchases, widget.pre?.b.id);
  late String _bank = widget.banks.any((b) => b['id'] == 'cash-drawer') || widget.banks.isEmpty ? 'cash-drawer' : '${widget.banks.first['id']}';
  String _settle = 'credit', _date = today(), _q = '', _wrong = '';
  final _creditNote = TextEditingController(), _note = TextEditingController(), _search = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_creditNote, _note, _search, for (final l in lines) ...[l.qty, l.credit]]) {
      c.dispose();
    }
    super.dispose();
  }

  void _add(Product p, PharmacyData d) {
    final b = d.stock.batchesOf(p.id).where((x) => x.qty > 0).firstOrNull;
    setState(() {
      if (_supplier.isEmpty) _supplier = supplierOfBatch(widget.purchases, b?.id);
      lines.add(_Line(p, b, reason: b != null && b.expiry.isNotEmpty && daysUntil(b.expiry) < 0 ? 'Expired' : 'Damaged'));
      _q = '';
      _search.clear();
    });
  }

  /// What stops the return, or null. Stock is read again: a sale may have come in since the form opened.
  String? _check(PharmacyData d) {
    if (!d.suppliers.any((s) => s.id == _supplier)) return 'Choose the supplier the stock goes back to';
    if (lines.isEmpty) return 'Add the medicines being returned';
    final asked = <String, double>{};
    for (final l in lines) {
      final b = d.stock.batchesOf(l.p.id).where((x) => x.id == l.b?.id).firstOrNull;
      if (b == null) return '${l.p.name}: choose the batch';
      final q = double.tryParse(l.qty.text.trim()) ?? 0;
      if (!(q > 0) || q != q.roundToDouble()) return '${l.p.name}: type a whole quantity';
      if ((asked[b.id] = (asked[b.id] ?? 0) + q) > b.qty) return '${l.p.name}: return between 1 and ${formatQty(b.qty)} (in stock in batch ${b.batch})';
      if ((double.tryParse(l.credit.text.trim()) ?? -1) < 0) return '${l.p.name}: type the credit for one unit';
    }
    return null;
  }

  Future<void> _save() async {
    if (_busy) return;
    if (DateCell.refuses(context)) return;
    final d = await ref.read(pharmacyProvider.future);
    final wrong = _check(d);
    if (wrong != null) return setState(() => _wrong = wrong);
    setState(() {
      _busy = true;
      _wrong = '';
    });
    final sup = d.suppliers.firstWhere((s) => s.id == _supplier);
    final by = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
    try {
      final rec = await returnToSupplier(ref.read(recordStoreProvider), supplierId: sup.id, supplierName: sup.name, settle: _settle, bankId: _bank, by: by, date: _date.isEmpty ? today() : _date,
          creditNote: _settle == 'credit' ? _creditNote.text : '', note: _note.text, settings: d.settings, branchId: d.branch, lines: [
            for (final l in lines)
              ReturnLine(productId: l.p.id, name: l.p.name, batch: d.stock.batchesOf(l.p.id).firstWhere((b) => b.id == l.b!.id), qty: double.parse(l.qty.text.trim()), credit: double.parse(l.credit.text.trim()), reason: l.reason),
          ]);
      if (mounted) Navigator.pop(context, 'Return ${rec['number']} saved: stock taken out, ${d.settings.money(rec['total'] as num)} ${_settle == 'cash' ? 'refunded' : 'off what you owe ${sup.name}'}');
    } on ReturnProblem catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _wrong = e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const PageSkeleton();
    final st = d.settings, matches = _q.trim().isEmpty ? <Product>[] : searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id)).where((p) => d.stockOf(p.id) > 0).take(8).toList();
    final total = lines.fold<double>(0, (a, l) => a + l.value);
    Widget number(TextEditingController c, String label, double width, Key key) => SizedBox(width: width,
        child: TextField(key: key, controller: c, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: label, isDense: true), onChanged: (_) => setState(() {})));
    return AlertDialog(
      title: const Text('Return stock to a supplier'),
      content: SizedBox(
        width: 760,
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const SizedBox(height: 6),
          Wrap(spacing: 12, runSpacing: 12, children: [
            SizedBox(key: const Key('return-supplier'), width: 260, child: DropdownButtonFormField<String>(
              key: ValueKey('supplier-$_supplier'),
              initialValue: d.suppliers.any((s) => s.id == _supplier) ? _supplier : null,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Supplier'),
              items: [for (final s in d.suppliers) DropdownMenuItem(value: s.id, child: Text(s.name, overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _supplier = v ?? ''),
            )),
            DateBox(label: 'Date', value: _date, onChanged: (v) => setState(() => _date = v)),
            SizedBox(width: 260, child: DropdownButtonFormField<String>(
              key: const Key('return-settle'),
              initialValue: _settle,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Settled by'),
              items: const [DropdownMenuItem(value: 'credit', child: Text('Credit note (we owe them less)')), DropdownMenuItem(value: 'cash', child: Text('Refund (money back)'))],
              onChanged: (v) => setState(() => _settle = v ?? 'credit'),
            )),
            if (_settle == 'credit')
              SizedBox(width: 260, child: TextField(controller: _creditNote, decoration: const InputDecoration(labelText: 'Credit note no. (if you have it)')))
            else
              SizedBox(width: 260, child: DropdownButtonFormField<String>(
                initialValue: widget.banks.any((b) => b['id'] == _bank) ? _bank : null,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Refund received into'),
                items: [for (final b in widget.banks) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}'))],
                onChanged: (v) => setState(() => _bank = v ?? _bank),
              )),
          ]),
          const SizedBox(height: 12),
          TextField(
            key: const Key('return-search'),
            controller: _search,
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search a medicine in stock to return…'),
            onChanged: (v) => setState(() => _q = v),
            onSubmitted: (_) {
              if (matches.isNotEmpty) _add(matches.first, d);
            },
          ),
          for (final p in matches) ListTile(dense: true, title: Text(p.name), subtitle: Text('${formatQty(d.stockOf(p.id))} in stock'), onTap: () => _add(p, d)),
          if (lines.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Search above to add the medicines going back')),
          for (final (i, l) in lines.indexed) ...[
            const Divider(),
            Row(children: [
              Expanded(child: Text(l.p.name, style: const TextStyle(fontWeight: FontWeight.w700))),
              Text(st.money(l.value)),
              IconButton(tooltip: 'Remove line', icon: const Icon(Icons.close), onPressed: () => setState(() => lines.remove(l))),
            ]),
            Wrap(spacing: 12, runSpacing: 8, children: [
              SizedBox(width: 260, child: DropdownButtonFormField<String>(
                key: ObjectKey(l),
                isExpanded: true,
                initialValue: d.stock.batchesOf(l.p.id).any((b) => b.qty > 0 && b.id == l.b?.id) ? l.b?.id : null,
                decoration: const InputDecoration(labelText: 'Batch', isDense: true),
                items: [for (final b in d.stock.batchesOf(l.p.id).where((b) => b.qty > 0))
                  DropdownMenuItem(value: b.id, child: Text('${b.batch} · ${b.expiry.isEmpty ? 'no expiry' : 'exp ${showDate(b.expiry)}'} · ${formatQty(b.qty)} in stock', overflow: TextOverflow.ellipsis))],
                onChanged: (v) => setState(() {
                  final b = l.b = d.stock.batchesOf(l.p.id).firstWhere((b) => b.id == v), q = double.tryParse(l.qty.text) ?? 1;
                  if (b.cost != 0) l.credit.text = formatQty(b.cost);
                  if (q > b.qty) l.qty.text = formatQty(b.qty);
                }),
              )),
              number(l.qty, 'Qty', 90, Key('return-qty-$i')),
              number(l.credit, 'Credit / unit', 130, Key('return-credit-$i')),
              SizedBox(width: 190, child: DropdownButtonFormField<String>(
                isExpanded: true,
                initialValue: l.reason,
                decoration: const InputDecoration(labelText: 'Reason', isDense: true),
                items: [for (final r in {...returnReasons, l.reason}) DropdownMenuItem(value: r, child: Text(r))],
                onChanged: (v) => setState(() => l.reason = v ?? l.reason),
              )),
            ]),
          ],
          const SizedBox(height: 12),
          TextField(controller: _note, decoration: const InputDecoration(labelText: 'Note (optional)', hintText: "e.g. collected by the supplier's rep")),
        ])),
      ),
      actions: [
        SizedBox(width: double.infinity, child: Text('Total ${st.money(total)}', style: const TextStyle(fontWeight: FontWeight.w800))),
        if (_wrong.isNotEmpty) SizedBox(width: double.infinity, child: Text(_wrong, key: const Key('return-wrong'), style: TextStyle(color: Theme.of(context).colorScheme.error))),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton.icon(onPressed: _busy ? null : _save, icon: const Icon(Icons.undo), label: const Text('Save return')),
      ],
    );
  }
}
