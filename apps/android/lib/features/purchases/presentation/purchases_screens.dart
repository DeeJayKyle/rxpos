import 'package:material_ui/material_ui.dart';
import '../../../core/theme/line_colors.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/purchase.dart';
import '../../../core/entities/settings.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/presentation/sub_views.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/presentation/date_cell.dart';
import '../../inventory/domain/medicines.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/stock.dart';
import '../../auth/application/session_controller.dart';
import '../../returns/presentation/returns_screen.dart';
import '../../../core/entities/batch.dart';
import '../../../core/entities/draft.dart';
import '../../../core/rules/search.dart';
import '../../sales_history/presentation/held_sales.dart' show ageText, isOldDraft;
import '../../stock/domain/delivery.dart';
import '../../stock/domain/purchase_edit.dart';
import '../domain/reorder.dart';
import 'missing_stock.dart';
import '../../inventory/presentation/expiry_calendar.dart';

/// Purchase History (src/pages/Purchases.jsx): deliveries with dates / supplier filters, payment type and what is
/// unpaid, CSV and PDF, view, edit a delivery (purchases.edit); the Drafts tab (deliveries to finish, scanned invoices
/// to review); Supplier prices (each medicine bought from more than one supplier, cheapest first).
class PurchasesScreen extends ConsumerStatefulWidget {
  const PurchasesScreen({super.key, this.tab = 'history'});
  final String tab;
  @override
  ConsumerState<PurchasesScreen> createState() => _PurchasesScreenState();
}

class _PurchasesScreenState extends ConsumerState<PurchasesScreen> {
  String _q = '', _from = '', _to = '', _supplier = '';
  late String _tab = widget.tab;

  @override
  Widget build(BuildContext context) {
    final rows = ref.watch(tableProvider('purchases')).value;
    final banks = ref.watch(tableProvider('banks')).value ?? const [];
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final d = ref.watch(pharmacyProvider).value;
    final session = ref.watch(sessionControllerProvider).value;
    if (rows == null || d == null) return const PageSkeleton();
    final short = ref.watch(deliveriesMissingProvider).value ?? const {};
    String day(String v) => friendlyWord(v).isEmpty ? showDate(v) : friendlyWord(v);
    String payType(Purchase p) {
      if (p.paid <= 0) return 'Credit';
      return '${banks.where((b) => b['id'] == p.bankId).firstOrNull?['name'] ?? 'Cash'}${p.paid < p.total ? ' + credit' : ''}';
    }

    final q = _q.trim().toLowerCase();
    final all = rows.map(Purchase.fromRecord).toList();
    final suppliers = ({for (final p in all) p.supplierName}..remove('')).toList()..sort();
    final list = all.where((p) => (q.isEmpty || [p.supplierName, p.invoice, p.number, p.notes, p.receivedBy, ...p.items.map((i) => i.name)].join(' ').toLowerCase().contains(q)) &&
        (_from.isEmpty || p.date.compareTo(_from) >= 0) && (_to.isEmpty || p.date.compareTo(_to) <= 0) && (_supplier.isEmpty || p.supplierName == _supplier)).toList()
      ..sort((a, b) => '${b.date}${b.number}'.compareTo('${a.date}${a.number}'));
    final total = list.fold(0.0, (a, p) => a + p.total), owed = list.fold(0.0, (a, p) => a + (p.total - p.paid > 0 ? p.total - p.paid : 0));
    final drafts = d.drafts.where((x) => x.kind == 'delivery' && (session?.role != 'cashier' || x.userId == session?.userId)).toList();
    return PageFrame(
      title: 'Purchase History',
      subtitle: '${list.length} deliveries · ${st.money(total)}${owed > 0 ? ' · ${st.money(owed)} unpaid' : ''}',
      actions: [
        SearchField(onChanged: (v) => setState(() => _q = v), hint: 'Supplier, invoice, medicine…'),
        ExportButtons(
          name: 'purchases',
          settings: st,
          title: 'Purchase history',
          subtitle: '${list.length} deliveries · ${st.money(total)}',
          csv: () => [
            for (final p in list)
              {'date': p.date, 'number': p.number, 'supplier': p.supplierName, 'invoice': p.invoice, 'paymentType': payType(p), 'items': p.items.length, 'total': p.total, 'paid': p.paid,
                'receivedBy': p.receivedBy, 'notes': p.notes},
          ],
          pdf: () => [
            PdfTable(head: const ['Date', 'GRN', 'Supplier', 'Payment', 'Invoice', 'Items', 'Received by', 'Total', 'Unpaid'], numeric: const [5, 7, 8], body: [
              for (final p in list) [showDate(p.date), p.number, p.supplierName, payType(p), p.invoice, '${p.items.length}', p.receivedBy, st.money(p.total), p.total > p.paid ? st.money(p.total - p.paid) : '—'],
            ], foot: ['Total', '', '', '', '', '', '', st.money(total), st.money(owed)]),
          ],
        ),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SubViews(value: _tab, main: 'history', mainLabel: 'All deliveries', onChange: (v) => setState(() => _tab = v), views: [
          ('drafts', 'Drafts${drafts.isEmpty ? '' : ' (${drafts.length})'}', Icons.pause_circle_outline),
          ('prices', 'Supplier prices', Icons.sell_outlined),
        ]),
        const SizedBox(height: 8),
        if (_tab == 'drafts') Expanded(child: _DeliveryDrafts(drafts: drafts, settings: st)),
        if (_tab == 'prices') Expanded(child: _SupplierPrices(rows: rows, q: _q, names: {for (final p in d.products) p.id: p.name}, settings: st)),
        if (_tab == 'history') ...[
          Wrap(spacing: 8, runSpacing: 8, children: [
            DateRangeBox(from: _from, to: _to, onChanged: (f, t) => setState(() {
          _from = f;
          _to = t;
        })),
            SizedBox(width: 220, child: DropdownButtonFormField<String>(
              initialValue: _supplier,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Supplier', isDense: true),
              items: [const DropdownMenuItem(value: '', child: Text('All')), for (final x in suppliers) DropdownMenuItem(value: x, child: Text(x))],
              onChanged: (v) => setState(() => _supplier = v ?? ''),
            )),
          ]),
          const SizedBox(height: 8),
          // a computer: the React app's table, each column heading its own colour (src/pages/PurchaseHistory.jsx)
          if (MediaQuery.sizeOf(context).width >= 1100 && list.isNotEmpty) ColourTableHead(columns: _buyCols, trailing: can.contains('purchases.edit') ? 160 : 90),
          Expanded(
            child: list.isEmpty
                ? EmptyState(all.isEmpty ? 'No deliveries yet. Each delivery you receive in Add Stock is kept here with its invoice, to view or correct.' : 'No deliveries match',
                    icon: Icons.local_shipping_outlined, actionLabel: all.isEmpty ? 'Receive stock' : null, onAction: () => context.go('/add-stock'))
                : ListView.separated(
                    itemCount: list.length + 1,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: hued((_, i) {
                      if (i == list.length) {
                        return ListTile(title: Text('Total · ${list.length} deliveries', style: const TextStyle(fontWeight: FontWeight.w700)),
                            trailing: Text('${st.money(total)}${owed > 0 ? ' · unpaid ${st.money(owed)}' : ''}', style: const TextStyle(fontWeight: FontWeight.w800)));
                      }
                      final p = list[i];
                      final editable = can.contains('purchases.edit') && p.raw['imported'] == null;
                      if (MediaQuery.sizeOf(context).width >= 1100) {
                        final unpaid = p.total > p.paid;
                        return ColourTableRow(
                          columns: _buyCols,
                          onTap: () => _view(p, st, payType(p)),
                          trailingWidth: can.contains('purchases.edit') ? 160 : 90,
                          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                            TextButton(onPressed: () => _view(p, st, payType(p)), child: const Text('View')),
                            if (editable)
                              TextButton(key: Key('edit-${p.number}'), onPressed: () => showAppDialog<void>(context: context, builder: (_) => PurchaseEditor(purchase: p.toRecord())), child: const Text('Edit')),
                          ]),
                          cells: [
                            Wrap(spacing: 6, children: [
                              Text(p.number, style: const TextStyle(fontWeight: FontWeight.w700)),
                              if (p.raw['editedAt'] != null) Text('edited', style: Theme.of(context).textTheme.bodySmall),
                              if (short.containsKey(p.id)) const NoStockMark(),
                            ]),
                            Text(day(p.date)),
                            Text(p.supplierName.isEmpty ? '—' : p.supplierName, maxLines: 2, overflow: TextOverflow.ellipsis),
                            Text(p.invoice.isEmpty ? '—' : p.invoice),
                            TonePill(payType(p), color: unpaid ? context.tones.warn : context.tones.ok, dot: false),
                            Text('${p.items.length}'),
                            Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
                              Text(st.money(p.total), style: const TextStyle(fontWeight: FontWeight.w800)),
                              if (unpaid) Text('${st.money(p.total - p.paid)} unpaid', style: TextStyle(color: context.tones.warn, fontSize: 12)),
                            ]),
                            Text(p.receivedBy.isEmpty ? '—' : p.receivedBy, maxLines: 2, overflow: TextOverflow.ellipsis),
                          ],
                        );
                      }
                      if (MediaQuery.sizeOf(context).width < 600) {
                        return InkWell(
                          onTap: () => _view(p, st, payType(p)),
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(16, 10, 8, 4),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Row(children: [
                                Expanded(child: Text(p.supplierName.isEmpty ? '—' : p.supplierName, style: const TextStyle(fontWeight: FontWeight.w700))),
                                Text(st.money(p.total), style: const TextStyle(fontWeight: FontWeight.w800)),
                                const SizedBox(width: 8),
                              ]),
                              Wrap(spacing: 6, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                                Text('${p.number}${p.raw['editedAt'] != null ? ' · edited' : ''} · ${day(p.date)}'),
                                if (short.containsKey(p.id)) const NoStockMark(),
                              ]),
                              Row(children: [
                                Expanded(child: Text('${payType(p)}${p.total > p.paid ? ', ${st.money(p.total - p.paid)} unpaid' : ''} · ${p.items.length} line${p.items.length == 1 ? '' : 's'}',
                                    style: Theme.of(context).textTheme.bodySmall?.copyWith(color: p.total > p.paid ? context.tones.warn : null))),
                                if (editable)
                                  TextButton(key: Key('edit-${p.number}'), onPressed: () => showAppDialog<void>(context: context, builder: (_) => PurchaseEditor(purchase: p.toRecord())), child: const Text('Edit')),
                              ]),
                            ]),
                          ),
                        );
                      }
                      return ListTile(
                        title: Wrap(spacing: 6, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                          Text('${p.number} · ${p.supplierName}${p.raw['editedAt'] != null ? ' · edited' : ''}'),
                          if (short.containsKey(p.id)) const NoStockMark(),
                        ]),
                        subtitle: Text('${day(p.date)} · ${payType(p)} · invoice ${p.invoice.isEmpty ? '—' : p.invoice} · ${p.items.length} lines · by ${p.receivedBy}${p.notes.isEmpty ? '' : ' · ${p.notes}'}'),
                        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                          Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                            Text(st.money(p.total), style: const TextStyle(fontWeight: FontWeight.w700)),
                            if (p.total > p.paid) Text('${st.money(p.total - p.paid)} unpaid', style: TextStyle(color: context.tones.warn, fontSize: 12)),
                          ]),
                          TextButton(onPressed: () => _view(p, st, payType(p)), child: const Text('View')),
                          if (editable)
                            TextButton(key: Key('edit-${p.number}'), onPressed: () => showAppDialog<void>(context: context, builder: (_) => PurchaseEditor(purchase: p.toRecord())), child: const Text('Edit')),
                        ]),
                        onTap: () => _view(p, st, payType(p)),
                      );
                    }),
                  ),
          ),
        ],
      ]),
    );
  }

  Future<void> _view(Purchase p, PharmacySettings st, String pay) => showAppDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text('Purchase ${p.number}'),
          content: SizedBox(
            width: 600,
            child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${p.supplierName} · invoice ${p.invoice.isEmpty ? '—' : p.invoice} · ${showDate(p.date)} · $pay'),
              if (p.notes.isNotEmpty) Text('Notes: ${p.notes}'),
              const SizedBox(height: 8),
              MissingStockCard(purchaseId: p.id),
              const Divider(),
              for (final it in p.items)
                ListTile(dense: true, title: Text(it.name), subtitle: Text('batch ${it.batch.isEmpty ? '—' : it.batch} · expires ${it.expiry.isEmpty ? '—' : showDate(it.expiry)}\n'
                    '${it.pack != null ? '${formatQty(it.pack!.count)} ${it.pack!.name} = ' : ''}${formatQty(it.qty)} × ${st.money(it.cost)}'),
                    trailing: Text(st.money(it.qty * it.cost), style: const TextStyle(fontWeight: FontWeight.w700))),
              Text('Total ${st.money(p.total)} · paid ${st.money(p.paid)}', style: const TextStyle(fontWeight: FontWeight.w800)),
            ])),
          ),
          actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Close'))],
        ),
      );
}

class _DeliveryDrafts extends ConsumerWidget {
  const _DeliveryDrafts({required this.drafts, required this.settings});
  final List<Draft> drafts;
  final PharmacySettings settings;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionControllerProvider).value;
    if (drafts.isEmpty) return const EmptyState('No delivery drafts. In Add Stock, "Save as draft" keeps a delivery to finish later or on another device.');
    final list = [...drafts]..sort((a, b) => a.order.compareTo(b.order));
    return ListView(children: [
      for (final x in list)
        Card(
          child: ListTile(
            leading: Icon(x.raw['scan'] != null ? Icons.document_scanner_outlined : Icons.inventory_2_outlined),
            title: Text(x.title),
            subtitle: Text([
              '${x.count.round()} item${x.count.round() == 1 ? '' : 's'}',
              if ('${x.raw['invoice'] ?? ''}'.isNotEmpty) 'invoice ${x.raw['invoice']}',
              x.userId == session?.userId ? 'started by you' : 'started by ${x.userName}',
              ageText(x.startedAt),
              if (x.raw['scan'] case final Map scan) 'scanned · ${(scan['unclear'] as num? ?? 0) > 0 ? '${scan['unclear']} line(s) to check' : 'every line read clearly'}${scan['totalMatches'] == false ? ' · lines don\'t add up to the invoice total' : ''}',
            ].join(' · '), style: TextStyle(color: isOldDraft(x) ? Theme.of(context).colorScheme.error : null)),
            trailing: Wrap(spacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text(settings.money(x.total)),
              FilledButton.tonal(onPressed: () => context.go('/add-stock?draft=${x.id}'), child: Text(x.userId == session?.userId ? 'Continue' : 'Take over')),
              IconButton(tooltip: 'Discard', icon: const Icon(Icons.delete_outline), onPressed: () async {
                if (!await confirmAction(context, 'Discard this delivery draft?', '${x.title} · ${x.count.round()} item(s) · ${settings.money(x.total)}. Nothing in stock changes.', 'Discard')) return;
                final branch = (await ref.read(pharmacyProvider.future)).branch;
                await ref.read(recordStoreProvider).update((dd) {
                  dd.del('drafts', x.id);
                  dd.audit(session?.userName ?? '', 'Draft discarded', 'Delivery "${x.title}" (${x.count.round()} items, ${settings.money(x.total)}) started by ${x.userName} ${ageText(x.startedAt)}', branch);
                });
              }),
            ]),
          ),
        ),
    ]);
  }
}

class _SupplierPrices extends StatelessWidget {
  const _SupplierPrices({required this.rows, required this.q, required this.names, required this.settings});
  final List<Map<String, Object?>> rows;
  final String q;
  final Map<String, String> names;
  final PharmacySettings settings;
  @override
  Widget build(BuildContext context) {
    final list = [
      for (final e in supplierPrices(rows).entries)
        if (e.value.length > 1)
          (pid: e.key, name: names[e.key] ?? '—', list: e.value, gap: e.value.last.cost - e.value.first.cost, pct: ((e.value.last.cost - e.value.first.cost) / e.value.first.cost * 100).round()),
    ].where((r) => q.trim().isEmpty || r.name.toLowerCase().contains(q.trim().toLowerCase())).toList()
      ..sort((a, b) => b.pct.compareTo(a.pct));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        const Expanded(child: Text('Medicines you have bought from more than one supplier, with the price each charged last time. Reorder buys from the cheapest by default.')),
        ExportButtons(name: 'supplier-prices', settings: settings, title: 'Supplier prices', subtitle: '${list.length} medicines with more than one supplier', pdf: () => [
          PdfTable(head: const ['Medicine', 'Cheapest', 'Others (last price)', 'Price gap'], body: [
            for (final r in list)
              [r.name, '${r.list.first.supplierName} ${settings.money(r.list.first.cost)}', r.list.skip(1).map((o) => '${o.supplierName}: ${settings.money(o.cost)}').join('; '), '${r.pct}%'],
          ]),
        ]),
      ]),
      Expanded(
        child: list.isEmpty
            ? const EmptyState('Buy the same medicine from two suppliers and their prices are compared here.')
            : ListView(children: [
                for (final r in list)
                  ListTile(
                    title: Text(r.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('Cheapest: ${r.list.first.supplierName} ${settings.money(r.list.first.cost)} (${showDate(r.list.first.date)})\n'
                        '${r.list.skip(1).map((o) => '${o.supplierName}: ${settings.money(o.cost)} (${showDate(o.date)})').join('\n')}'),
                    isThreeLine: true,
                    trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Text('${r.pct}%', style: TextStyle(fontWeight: FontWeight.w800, color: r.pct >= 10 ? context.tones.warn : null)),
                      Text('${settings.money(r.gap)} per unit', style: const TextStyle(fontSize: 12)),
                    ]),
                  ),
              ]),
      ),
    ]);
  }
}

/// Correct a past delivery (purchases.edit): change any line, remove lines, add lines that were missed; a reason.
/// A delivery is never deleted: its stock is returned to the supplier instead.
class PurchaseEditor extends ConsumerStatefulWidget {
  const PurchaseEditor({super.key, required this.purchase});
  final Map<String, Object?> purchase;
  @override
  ConsumerState<PurchaseEditor> createState() => _PurchaseEditorState();
}

class _PurchaseEditorState extends ConsumerState<PurchaseEditor> {
  late var _lines = editLinesOf(widget.purchase);
  late String _supplierId = '${widget.purchase['supplierId'] ?? ''}';
  late final _invoice = TextEditingController(text: '${widget.purchase['invoice'] ?? ''}'), _notes = TextEditingController(text: '${widget.purchase['notes'] ?? ''}');
  late final _paid = TextEditingController(text: formatQty((widget.purchase['paid'] ?? widget.purchase['total']) as num? ?? 0));
  late String _date = '${widget.purchase['date'] ?? today()}';
  final _reason = TextEditingController();
  int _round = 0;
  final _totalRev = <int, int>{};

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const SizedBox();
    final st = d.settings;
    final pu = widget.purchase;
    final orig = ((pu['items'] as List?) ?? const []).cast<Map>();
    final total = _lines.where((l) => !l.removed).fold<double>(0, (a, l) => a + l.total);
    Widget numBox(String key, double v, ValueChanged<double> on, {double w = 80, String label = ''}) => SizedBox(
        width: w,
        child: TextFormField(key: Key('$key-$_round'), initialValue: formatQty(v), keyboardType: TextInputType.number, decoration: InputDecoration(labelText: label, isDense: true),
            onChanged: (x) => setState(() => on(double.tryParse(x) ?? 0))));
    return AlertDialog(
      title: Text('Edit purchase ${pu['number']}'),
      content: SizedBox(
        width: 820,
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          MissingStockCard(purchaseId: '${pu['id']}', onDone: () => Navigator.pop(context)),
          Wrap(spacing: 12, runSpacing: 8, children: [
            SizedBox(width: 220, child: DropdownButtonFormField<String>(
              initialValue: d.suppliers.any((x) => x.id == _supplierId) ? _supplierId : null,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Supplier'),
              items: [for (final x in [...d.suppliers]..sort((a, b) => a.name.compareTo(b.name))) DropdownMenuItem(value: x.id, child: Text(x.name))],
              onChanged: (v) => setState(() => _supplierId = v ?? ''),
            )),
            SizedBox(width: 140, child: TextField(controller: _invoice, decoration: const InputDecoration(labelText: 'Invoice no.'))),
            SizedBox(width: 200, child: TextField(controller: _notes, decoration: const InputDecoration(labelText: 'Notes'))),
            DateCell(label: 'Date', value: _date, format: dateOrder, onChanged: (v) => setState(() => _date = v.isEmpty ? _date : v)),
            SizedBox(width: 120, child: TextField(controller: _paid, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Amount paid'))),
          ]),
          const SizedBox(height: 8),
          for (final (k, l) in _lines.indexed) _line(d, orig, k, l, numBox),
          Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
            TextButton.icon(onPressed: () => setState(() => _lines = [..._lines, const PurchaseEditLine(productId: '', name: '', qty: 1, cost: 0)]), icon: const Icon(Icons.add), label: const Text('Add an item')),
            const Text("A removed line takes its stock back out; an added line puts stock in. Stock already sold can't be taken back.", style: TextStyle(fontSize: 12)),
          ]),
          TextField(key: const Key('purchase-reason'), controller: _reason, decoration: const InputDecoration(labelText: 'Reason for the change (kept in the audit log)', hintText: 'e.g. invoice quantity was 50 not 60; 2 items were missed')),
          const SizedBox(height: 8),
          Row(children: [const Expanded(child: Text('Was')), Text(st.money((pu['total'] as num?) ?? 0))]),
          Row(children: [const Expanded(child: Text('New total', style: TextStyle(fontWeight: FontWeight.w800))), Text(st.money(total), style: const TextStyle(fontWeight: FontWeight.w800))]),
        ])),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          onPressed: () async {
            if (DateCell.refuses(context)) return;
            final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
            final sup = d.suppliers.where((x) => x.id == _supplierId).firstOrNull;
            final batches = (await ref.read(recordStoreProvider).rows('batches')).map(Batch.fromRecord).toList();
            try {
              await editPurchase(ref.read(recordStoreProvider), pu, _lines, supplierId: _supplierId, supplierName: sup?.name ?? '', invoice: _invoice.text.trim(), notes: _notes.text,
                  date: _date, paid: double.tryParse(_paid.text) ?? 0, reason: _reason.text, user: user, settings: st,
                  batchesOf: (id, br) => StockView(products: d.products, batches: batches, index: d.stock.index, branch: br).batchesOf(id));
              if (!context.mounted) return;
              Navigator.pop(context);
              say(context, '${pu['number']} updated; stock adjusted');
            } on DeliveryProblem catch (e) {
              if (context.mounted) say(context, e.message, error: true);
            }
          },
          child: const Text('Save changes'),
        ),
      ],
    );
  }

  /// One line: side by side on a wide screen, wrapped under its medicine on a phone
  Widget _line(PharmacyData d, List<Map> orig, int k, PurchaseEditLine l, Widget Function(String, double, ValueChanged<double>, {double w, String label}) numBox) {
    final p = d.byId[l.productId], unit = ((p?.unit ?? '').isEmpty ? 'unit' : p!.unit).toLowerCase(), packs = p == null ? '' : packText(p, l.qty);
    return Opacity(
      opacity: l.removed ? .5 : 1,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Wrap(spacing: 6, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          SizedBox(
            width: 220,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              OutlinedButton(
                onPressed: l.removed ? null : () async {
                  final p = await showAppDialog<Product>(context: context, builder: (_) => _PickMedicine(data: d));
                  if (p != null) {
                    setState(() {
                      _lines[k] = _lines[k].copyWith(productId: p.id, name: p.name, cost: l.orig == null && l.typed == null ? p.cost : null);
                      _totalRev[k] = (_totalRev[k] ?? 0) + 1;
                    });
                  }
                },
                child: Text(l.name.isEmpty ? 'Choose medicine…' : l.name, overflow: TextOverflow.ellipsis),
              ),
              if (!l.removed && l.orig != null && l.productId != '${orig[l.orig!]['productId']}')
                Text('was ${orig[l.orig!]['name']}: its stock is taken back, this one is added', style: TextStyle(fontSize: 11, color: context.tones.warn)),
              if (!l.removed && l.orig == null) const Text('added on this edit', style: TextStyle(fontSize: 11)),
              // the quantity is in single units (tablets), not the boxes on the invoice
              if (!l.removed && p != null) Text('${formatQty(l.qty)} ${unit}s${packs.isEmpty ? '' : ' = $packs'}', style: const TextStyle(fontSize: 11)),
            ]),
          ),
          SizedBox(width: 100, child: TextFormField(key: Key('b-$k-$_round'), initialValue: l.batch, enabled: !l.removed, decoration: const InputDecoration(labelText: 'Batch', isDense: true),
              onChanged: (v) => _lines[k] = _lines[k].copyWith(batch: v))),
          DateCell(key: Key('e-$k-$_round'), label: 'Expiry', value: l.expiry, format: dateOrder, monthYear: true, enabled: !l.removed, width: 150,
              onChanged: (v) => _lines[k] = _lines[k].copyWith(expiry: v)),
          numBox('q-$k', l.qty, (v) {
            if (_lines[k].typed == null) _totalRev[k] = (_totalRev[k] ?? 0) + 1;
            _lines[k] = _lines[k].withQty(v);
          }, label: 'Qty'),
          // not typed: line total ÷ quantity, as on Add stock (the owner's choice, 2026-11-14)
          SizedBox(width: 110, child: InputDecorator(key: Key('c-$k-$_round'), decoration: const InputDecoration(labelText: 'Unit cost', isDense: true),
              child: Text(l.removed ? 'removed' : d.settings.money(l.cost)))),
          if (!l.removed) numBox('t-$k-${_totalRev[k] ?? 0}', l.total, (v) => _lines[k] = _lines[k].withTotal(v), label: 'Line total', w: 110),
          l.removed
              ? TextButton(onPressed: () => setState(() => _lines[k] = l.copyWith(removed: false)), child: const Text('Undo'))
              : IconButton(tooltip: 'Remove this line', icon: const Icon(Icons.delete_outline), onPressed: () => setState(() {
                  if (l.orig == null) {
                    _lines = [..._lines]..removeAt(k);
                    _round++;
                  } else {
                    _lines[k] = l.copyWith(removed: true);
                  }
                })),
        ]),
      ),
    );
  }
}

class _PickMedicine extends StatefulWidget {
  const _PickMedicine({required this.data});
  final PharmacyData data;
  @override
  State<_PickMedicine> createState() => _PickMedicineState();
}

class _PickMedicineState extends State<_PickMedicine> {
  String _q = '';
  @override
  Widget build(BuildContext context) {
    final d = widget.data;
    final found = searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id)).take(40).toList();
    return AlertDialog(
      title: TextField(autofocus: true, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search medicine…'), onChanged: (v) => setState(() => _q = v)),
      content: SizedBox(width: 440, height: 380, child: ListView(children: [
        for (final p in found) ListTile(title: Text(p.name), trailing: Text('${formatQty(d.stockOf(p.id))} in stock'), onTap: () => Navigator.pop(context, p)),
      ])),
    );
  }
}

/// Expiring / Expired (src/pages/Inventory.jsx Expiry): batches in stock expiring within the warning days, or expired,
/// earliest first; return one to the supplier, or write off an expired one; PDF.
class ExpiryScreen extends ConsumerStatefulWidget {
  const ExpiryScreen({super.key, this.tab = 'soon'});
  /// 'soon' or 'expired'
  final String tab;
  @override
  ConsumerState<ExpiryScreen> createState() => _ExpiryScreenState();
}

class _ExpiryScreenState extends ConsumerState<ExpiryScreen> {
  late String _tab = widget.tab;
  bool _calendar = false; // F1: List | Calendar

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final session = ref.watch(sessionControllerProvider).value;
    if (d == null) return const PageSkeleton();
    final st = d.settings;
    final warn = st.expiryWarnDays.round();
    final e = expiryBatches(d.products.where((p) => d.stockOf(p.id) > 0), d.stock.batchesOf, d.stockOf, warn);
    final rows = _tab == 'expired' ? e.expired : e.soon;
    double worth((Product, BatchStock, int) x) => x.$2.qty * (x.$2.cost != 0 ? x.$2.cost : x.$1.cost);
    final value = rows.fold(0.0, (a, x) => a + worth(x));
    final title = _tab == 'expired' ? 'Expired stock' : 'Expiring within $warn days';
    return PageFrame(
      title: 'Expiring / Expired',
      subtitle: '${rows.length} batches · ${st.money(value)} at cost',
      actions: [
        ExportButtons(
          name: _tab == 'expired' ? 'expired-stock' : 'expiring-stock',
          settings: st,
          title: title,
          subtitle: '${rows.length} batches in stock · ${st.money(value)} at cost',
          pdf: () => [
            PdfTable(head: const ['Medicine', 'Batch', 'Expiry', 'When', 'Qty', 'Value'], numeric: const [4, 5], body: [
              for (final (p, b, days) in rows) [p.name, b.batch, b.expiry, days < 0 ? '${-days} days ago' : days == 0 ? 'today' : 'in $days days', formatQty(b.qty), st.money(b.qty * (b.cost != 0 ? b.cost : p.cost))],
            ]),
          ],
        ),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Wrap(spacing: 8, runSpacing: 8, children: [
          if (!_calendar)
            SegmentedButton<String>(
              segments: [ButtonSegment(value: 'soon', tooltip: 'Expiring within $warn days', label: Text('Expiring (${e.soon.length})')), ButtonSegment(value: 'expired', label: Text('Expired (${e.expired.length})'))],
              selected: {_tab},
              onSelectionChanged: (v) => setState(() => _tab = v.first),
            ),
          SegmentedButton<bool>(
            key: const Key('expiry-view'),
            segments: const [ButtonSegment(value: false, label: Text('List')), ButtonSegment(value: true, label: Text('Calendar'))],
            selected: {_calendar},
            onSelectionChanged: (v) => setState(() => _calendar = v.first),
          ),
        ]),
        const SizedBox(height: 8),
        Expanded(
          child: _calendar
              ? SingleChildScrollView(child: ExpiryCalendar(warn: warn, batches: [
                  for (final p in d.products.where((p) => d.stockOf(p.id) > 0))
                    for (final b in d.stock.batchesOf(p.id))
                      if (b.qty > 0 && b.expiry.isNotEmpty) (p, b, daysUntil(b.expiry)),
                ]))
              : rows.isEmpty
              ? EmptyState(_tab == 'expired' ? 'No expired stock 🎉' : 'Nothing expiring soon 🎉')
              : ListView.separated(
                  itemCount: rows.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: hued((_, i) {
                    final (p, b, days) = rows[i];
                    return ListTile(
                      title: Text(p.name),
                      subtitle: Text('batch ${b.batch} · ${formatQty(b.qty)} in stock · ${st.money(b.qty * (b.cost != 0 ? b.cost : p.cost))} · expires ${b.expiry} (${days < 0 ? '${-days} days ago' : days == 0 ? 'today' : 'in $days days'})'),
                      leading: Icon(days < 0 ? Icons.error_outline : Icons.schedule, color: days < 0 ? Theme.of(context).colorScheme.error : context.tones.warn),
                      trailing: Wrap(spacing: 4, children: [
                        if (can.contains('stock.receive') || can.contains('stock.adjust'))
                          TextButton(onPressed: () => returnDialog(context, ref, p, b, days < 0 ? 'Expired' : 'Short expiry'), child: const Text('Return')),
                        if (_tab == 'expired' && can.contains('stock.adjust'))
                          TextButton(
                            style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
                            onPressed: () async {
                              if (!await confirmAction(context, 'Write off expired stock?', '${formatQty(b.qty)} × ${p.name} (batch ${b.batch}) will be removed from stock.', 'Write off')) return;
                              await writeOffBatch(ref.read(recordStoreProvider), p, b, settings: st, user: session?.userName ?? '', branchId: d.branch);
                              if (context.mounted) say(context, '${p.name} batch ${b.batch} written off');
                            },
                            child: const Text('Write off'),
                          ),
                      ]),
                    );
                  }),
                ),
        ),
      ]),
    );
  }
}

/// A status in words, a mark and a colour (never colour alone): Draft, Sent, Received …
class StatusPill extends StatelessWidget {
  const StatusPill(this.status, {super.key});
  final String status;
  static const _look = <String, (String, IconData)>{
    'Requested': ('warn', Icons.pan_tool_outlined), 'Draft': ('warn', Icons.edit_outlined), 'Sent': ('info', Icons.send_outlined), 'Received': ('ok', Icons.check), 'Pending': ('warn', Icons.schedule),
    'Paid': ('ok', Icons.check), 'Owing': ('warn', Icons.priority_high), 'Refunded': ('muted', Icons.undo), 'Cancelled': ('muted', Icons.close), 'Declined': ('block', Icons.close),
    'In transit': ('warn', Icons.local_shipping_outlined), 'Received (short)': ('block', Icons.priority_high),
  };
  @override
  Widget build(BuildContext context) {
    final (tone, mark) = _look[status] ?? ('muted', Icons.circle_outlined);
    final cs = Theme.of(context).colorScheme;
    final fg = switch (tone) { 'ok' => context.tones.ok, 'warn' => context.tones.warn, 'info' => context.tones.info, 'block' => context.tones.block, _ => cs.onSurfaceVariant };
    return Semantics(
      label: 'Status $status',
      excludeSemantics: true,
      child: Container(
        key: Key('status-$status'),
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
        decoration: BoxDecoration(color: fg.withValues(alpha: .13), borderRadius: BorderRadius.circular(999)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(mark, size: 13, color: fg),
          const SizedBox(width: 4),
          Flexible(child: Text(status, style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w700))),
        ]),
      ),
    );
  }
}

const _buyCols = [ColourCol('Delivery', flex: 2), ColourCol('Date', flex: 2), ColourCol('Supplier', flex: 3), ColourCol('Invoice', flex: 2), ColourCol('Payment', flex: 2),
  ColourCol('Lines', numeric: true), ColourCol('Total', flex: 2, numeric: true), ColourCol('Received by', flex: 2)];
