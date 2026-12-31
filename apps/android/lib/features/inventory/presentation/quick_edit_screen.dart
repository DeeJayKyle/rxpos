// Edit prices (src/pages/Inventory.tsx QuickEdit): costs, prices, reorder levels, shelves and barcodes in a grid, saved
// together. Each column needs its own right.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/table_kit.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/theme/line_colors.dart';
import '../../auth/application/session_controller.dart';
import '../domain/medicines.dart';
import 'medicine_views.dart';
import 'stock_editors.dart' show whoIsHere;
import '../../../core/layout/layouts.dart';

class QuickEditScreen extends ConsumerStatefulWidget {
  const QuickEditScreen({super.key, this.q = ''});
  final String q;
  @override
  ConsumerState<QuickEditScreen> createState() => _QuickEditScreenState();
}

class _QuickEditScreenState extends ConsumerState<QuickEditScreen> {
  late String _q = widget.q;
  bool _all = false, _tools = false;
  final _edits = <String, Map<String, String>>{};
  int _round = 0;
  late final _more = LoadMore(() => setState(() {}));

  static const _cols = [('cost', 'Cost', true), ('wholesale', 'Wholesale', true), ('price', 'Retail', true), ('reorder', 'Reorder', true), ('shelf', 'Shelf', false), ('barcode', 'Barcode', false)];

  String _was(Product p, String k) => switch (k) {
        'cost' => jsText(p.cost), 'wholesale' => jsText(p.wholesale), 'price' => jsText(p.price), 'reorder' => jsText(p.reorder), 'barcode' => p.barcode, _ => '${p.raw[k] ?? ''}',
      };
  String _val(Product p, String k) => _edits[p.id]?[k] ?? _was(p, k);
  double _n(Product p, String k) => double.tryParse(_val(p, k).replaceAll(',', '')) ?? 0;

  void _set(Product p, String k, String v) => setState(() {
        final e = _edits[p.id] ??= {};
        v == _was(p, k) ? e.remove(k) : e[k] = v;
        if (e.isEmpty) _edits.remove(p.id);
      });

  void _clear() => setState(() {
        _edits.clear();
        _round++;
      });

  Future<void> _save(PharmacyData d) async {
    final n = _edits.length;
    // many changes at once are checked first: a slip in a long list must not change hundreds of prices
    if (n > 50 && !await confirmAction(context, 'Save $n changes?', 'Prices, costs and reorder levels of these medicines change on every device.', 'Save', effects: ['$n medicines changed'])) return;
    await quickEdit(ref.read(recordStoreProvider), d.byId, Map.of(_edits), settings: d.settings, user: await whoIsHere(ref), branchId: d.branch);
    if (!mounted) return;
    say(context, '$n medicine${n == 1 ? '' : 's'} updated');
    _clear();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null) return const PageSkeleton();
    final s = d.settings, costs = seesCosts(can);
    // each column needs its own right: cost prices, selling prices, or the medicine's details
    bool may(String k) => can.contains(switch (k) { 'cost' => 'costs.edit', 'price' || 'wholesale' => 'prices.edit', _ => 'medicines.manage' });
    final cols = [for (final c in _cols) if (c.$1 != 'cost' || costs) c];
    final stocked = d.products.where((p) => d.stockOf(p.id) > 0 || d.stock.index.everywhere(p.id) > 0).toList();
    final base = _all ? d.products : stocked, q = _q.trim().toLowerCase();
    double? margin(Product p) {
      final price = _n(p, 'price');
      return price == 0 ? null : (price - _n(p, 'cost')) / price;
    }

    final sort = tableSort(ref, 't:quick-edit', by: 'name');
    Comparable<Object?> by(Product p) => switch (sort.by) {
          'stock' => d.stockOf(p.id), 'cost' => p.cost, 'wholesale' => p.wholesale, 'price' => p.price, 'reorder' => p.reorder, 'shelf' => '${p.raw['shelf'] ?? ''}', 'barcode' => p.barcode,
          'margin' => p.price == 0 ? double.negativeInfinity : (p.price - p.cost) / p.price, _ => p.name.toLowerCase(),
        };
    final rows = [for (final p in base) if (q.isEmpty || '${p.name} ${p.generic} ${p.barcode}'.toLowerCase().contains(q)) p];
    // the list comes sorted by name; only another order costs a sort
    if (sort.by != 'name') {
      final keyed = [for (final p in rows) (by(p), p)]..sort((a, b) => Comparable.compare(a.$1, b.$1));
      rows.setAll(0, [for (final k in keyed) k.$2]);
    }
    if (sort.down) rows.setAll(0, rows.reversed.toList());
    final shown = _more.shown(rows.length, '$_q|$_all|$sort'), n = _edits.length;
    final width = MediaQuery.sizeOf(context).width, table = width >= 1100, phone = width < 600;
    final tools = [
      if (can.contains('medicines.manage'))
        OutlinedButton.icon(
          onPressed: () async {
            final made = await fillBarcodes(ref.read(recordStoreProvider), d.products.where((p) => !p.isCatalog).toList());
            if (context.mounted) say(context, made == 0 ? 'Every medicine already has a barcode' : 'Generated $made barcodes');
          },
          icon: const Icon(Icons.qr_code),
          label: const Text('Generate missing barcodes'),
        ),
    ];
    final heads = [
      const ColourCol('Medicine', key: 'name', flex: 5), const ColourCol('In stock', key: 'stock', flex: 2, numeric: true),
      for (final c in cols) ColourCol(c.$2, key: c.$1, flex: c.$1 == 'barcode' ? 4 : 3, numeric: c.$3),
      if (costs) const ColourCol('Margin', key: 'margin', flex: 2, numeric: true),
    ];
    Widget field(Product p, (String, String, bool) c) => may(c.$1)
        ? TextFormField(
            key: Key('qe-${c.$1}-${p.id}-$_round'),
            initialValue: _val(p, c.$1),
            keyboardType: c.$3 ? const TextInputType.numberWithOptions(decimal: true) : null,
            textAlign: table && c.$3 ? TextAlign.right : TextAlign.start,
            decoration: InputDecoration(labelText: table ? null : c.$2, isDense: true),
            onChanged: (v) => _set(p, c.$1, v),
          )
        : table
            ? Text(c.$3 ? c.$1 == 'reorder' ? _was(p, c.$1) : s.money(_n(p, c.$1)) : _was(p, c.$1))
            : InputDecorator(decoration: InputDecoration(labelText: c.$2, isDense: true, enabled: false), child: Text(_was(p, c.$1)));
    Widget marginOf(Product p) {
      final m = margin(p);
      return Text('${m == null ? '—' : '${(m * 100).round()}%'}\n${s.money(_n(p, 'price') - _n(p, 'cost'))}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, color: m != null && m < 0 ? Theme.of(context).colorScheme.error : null));
    }

    return PageFrame(
      title: 'Medicines',
      subtitle: phone ? null : '${countText(stocked.length)} in stock · ${countText(d.products.length)} medicines · edit many prices at once, then save',
      actions: [
        SearchField(onChanged: (v) => setState(() => _q = v), hint: 'Medicine, generic, barcode…', initial: widget.q, width: phone ? 230 : 280),
        if (phone && tools.isNotEmpty) PhoneTools(open: _tools, onToggle: () => setState(() => _tools = !_tools)) else ...tools,
        if (!phone || n > 0) OutlinedButton.icon(onPressed: n == 0 ? null : _clear, icon: const Icon(Icons.undo), label: const Text('Discard')),
        if (!phone || n > 0) FilledButton.icon(key: const Key('qe-save'), onPressed: n == 0 ? null : () => _save(d), icon: const Icon(Icons.save), label: Text('Save ${n == 0 ? '' : '$n '}change${n == 1 ? '' : 's'}')),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        MedicineViews(here: '/quick-edit', q: _q, unsaved: n),
        const SizedBox(height: 8),
        if (phone && _tools) Padding(padding: const EdgeInsets.only(bottom: 8), child: Wrap(spacing: 8, runSpacing: 8, children: tools)),
        Wrap(spacing: 6, children: [
          ChoiceChip(label: Text('In stock · ${countText(stocked.length)}'), selected: !_all, onSelected: (_) => setState(() => _all = false)),
          ChoiceChip(label: Text('All medicines · ${countText(d.products.length)}'), selected: _all, onSelected: (_) => setState(() => _all = true)),
        ]),
        const SizedBox(height: 6),
        if (table && rows.isNotEmpty)
          ColourTableHead(columns: heads, sortBy: heads.where((c) => c.id == sort.by).firstOrNull?.title ?? '', descending: sort.down, onSort: (t) {
                final c = heads.firstWhere((c) => c.title == t).id;
                setTableSort(ref, 't:quick-edit', c, down: c == sort.by && !sort.down);
              }),
        Expanded(
          child: rows.isEmpty
              ? EmptyState(q.isNotEmpty ? 'Nothing matches “${_q.trim()}”.' : _all ? 'No medicines yet.' : 'No medicines in stock yet. Receive stock with Add Stock, or show all medicines.')
              : _more.listen(
                  total: rows.length,
                  child: ListView.separated(
                    itemCount: shown + 1,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: hued((_, i) {
                      if (i == shown) return _more.footer(context, rows.length);
                      final p = rows[i], changed = _edits.containsKey(p.id), stock = '${formatQty(d.stockOf(p.id))} in stock';
                      return Container(
                        key: ValueKey('qe-${p.id}'),
                        color: changed ? Theme.of(context).colorScheme.secondaryContainer.withValues(alpha: .45) : null,
                        child: table
                            ? ColourTableRow(columns: heads, cells: [
                                Text(p.name, style: const TextStyle(fontWeight: FontWeight.w600)), Text(formatQty(d.stockOf(p.id))),
                                for (final c in cols) field(p, c),
                                if (costs) marginOf(p),
                              ])
                            : Padding(
                                padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
                                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Expanded(child: Text.rich(TextSpan(children: [
                                      TextSpan(text: p.name, style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: '\n$stock', style: Theme.of(context).textTheme.bodySmall),
                                    ]))),
                                    if (costs) marginOf(p),
                                  ]),
                                  const SizedBox(height: 8),
                                  for (var k = 0; k < cols.length; k += phone ? 2 : 3)
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 8),
                                      child: Row(children: [
                                        for (var j = k; j < k + (phone ? 2 : 3); j++) ...[if (j > k) const SizedBox(width: 8), Expanded(child: j < cols.length ? field(p, cols[j]) : const SizedBox())],
                                      ]),
                                    ),
                                ]),
                              ),
                      );
                    }),
                  ),
                ),
        ),
      ]),
    );
  }
}
