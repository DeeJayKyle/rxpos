// The Stock view of Medicines (src/pages/Inventory.tsx StockLevels): what is in stock here, low or out, with its batches.
import 'dart:convert' show utf8;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/list_controls.dart';
import '../../../core/presentation/medicine_groups.dart';
import '../../../core/presentation/medicine_look.dart';
import '../../../core/presentation/table_kit.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/drug_class.dart';
import '../../../core/rules/fefo.dart' show BatchStock;
import '../../../core/rules/money.dart';
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/rules/search.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart';
import '../../../core/theme/line_colors.dart';
import '../../auth/application/session_controller.dart';
import '../domain/medicines.dart' show MedicineProblem, changePrices, saveCell, sellsNext;
import 'medicine_screens.dart' show editMedicine;
import 'medicine_insight.dart';
import 'medicine_views.dart';
import 'stock_editors.dart';

class InventoryScreen extends ConsumerStatefulWidget {
  const InventoryScreen({super.key, this.filter = 'instock', this.q = ''});
  final String filter, q;
  @override
  ConsumerState<InventoryScreen> createState() => _InventoryScreenState();
}

class _InventoryScreenState extends ConsumerState<InventoryScreen> {
  late String _filter = const {'instock', 'low', 'out'}.contains(widget.filter) ? widget.filter : 'all', _q = widget.q;
  late final _search = TextEditingController(text: widget.q);
  final _searchFocus = FocusNode();
  bool _tools = false;
  final _folded = <String>{};
  // UI batch 3: 100 rows, then more as the list scrolls (C7); counts, totals and exports always cover every match
  late final _more = LoadMore(() => setState(() {}));

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(pharmacyProvider);
    final d = data.value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null && data.hasError) {
      // a failed load is said, with a way to try again, never left as an endless spinner
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text('Could not load the medicines: ${data.error}', textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton.icon(
              key: const Key('inventory-retry'),
              onPressed: data.isLoading ? null : () => ref.invalidate(pharmacyProvider),
              icon: const Icon(Icons.refresh),
              label: const Text('Retry'),
            ),
          ]),
        ),
      );
    }
    if (d == null) return const PageSkeleton();
    final s = d.settings, warn = s.expiryWarnDays.round(), costs = seesCosts(can), quiet = Theme.of(context).textTheme.bodySmall, err = Theme.of(context).colorScheme.error;
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final branch = '${branches.where((b) => b['id'] == d.branch).firstOrNull?['name'] ?? ''}';
    var inStock = 0, low = 0, out = 0;
    for (final p in d.products) {
      final st = d.stockOf(p.id);
      st > 0 ? inStock++ : out++;
      if (isLowStock(p, st)) low++;
    }
    // the batch the till sells next, or the expired one that is left
    BatchStock? next(Product p) {
      final bs = d.stock.batchesOf(p.id).where((b) => b.qty > 0).toList();
      return sellsNext(bs) ?? bs.firstOrNull;
    }

    final found = _q.trim().isEmpty ? d.products : searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id));
    // every match: the counts, totals and exports cover all of them; only the drawing of rows is paged
    var list = [
      for (final p in found)
        if (switch (_filter) { 'instock' => d.stockOf(p.id) > 0, 'low' => isLowStock(p, d.stockOf(p.id)), 'out' => d.stockOf(p.id) <= 0, _ => true }) p,
    ];
    final sort = sortOf(ref, 'inventory'), order = medicineOrderOf(ref);
    double worth(Product p) => batchValue(p, d.stock.batchesOf(p.id)).value;
    if (sort.by.isNotEmpty) {
      list = sortedBy(list, down: sort.down, switch (sort.by) {
        'batch' => (p) => next(p)?.batch ?? '', 'expiry' => (p) => next(p)?.expiry ?? '', 'shelf' => (p) => shelfLabel(p), 'reorder' => (p) => p.reorder,
        'stock' => (p) => d.stockOf(p.id), 'all' => (p) => d.stock.index.everywhere(p.id), 'price' => (p) => p.price, 'value' when costs => worth,
        _ => (p) => p.name.toLowerCase(),
      });
    }
    final value = stockValue(list, d.stock.batchesOf);
    final retail = list.fold<double>(0, (a, p) => a + (d.stockOf(p.id) > 0 ? d.stockOf(p.id) : 0.0) * p.price);
    final page = list.take(_more.shown(list.length, '$_q|$_filter|${order.name}|${sort.by}|${sort.down}'));
    final rows = groupedRows(page, order, _folded, keep: sort.by.isNotEmpty);
    // the medicines on screen in the order drawn: ticks and the arrow keys follow it
    final drawn = [for (final r in rows) if (r is GroupedMedicine) r.p], at = {for (final (i, p) in drawn.indexed) p.id: i};
    // phones: the heading, search and filters scroll away with the list, so the medicines always get the screen
    final width = MediaQuery.sizeOf(context).width, phone = width < 600, table = width >= 1100;
    final edits = can.contains('inventory.edit'), manage = can.contains('medicines.manage'), prices = can.contains('prices.edit');
    final allCols = [
      const ColourCol('Medicine', key: 'name', flex: 6), const ColourCol('Next batch', key: 'batch', flex: 3), const ColourCol('Expiry', key: 'expiry', flex: 3), const ColourCol('Shelf', key: 'shelf', flex: 2), const ColourCol('Reorder at', key: 'reorder', flex: 3, numeric: true),
      const ColourCol('In stock', key: 'stock', flex: 3, numeric: true), if (branches.length > 1) const ColourCol('All branches', key: 'all', flex: 3, numeric: true), ColourCol('Retail price (${s.currency})', key: 'price', flex: 3, numeric: true),
      if (costs) ColourCol('Value at cost (${s.currency})', key: 'value', flex: 4, numeric: true),
    ];
    // C2: the columns chosen and ordered on this device
    final colsC = ColumnsChoice.of(ref, 'inventory', allCols), cols = colsC.shown;
    final buttons = ((edits ? 60.0 : 0.0) + (manage ? 70.0 : 0.0)) * MediaQuery.textScalerOf(context).scale(1).clamp(1, 1.6);
    final expired = costs && value.expired > 0 ? ' · ${s.money(value.expired)} expired (not included)' : '';
    final sums = '${costs ? ' · ${s.money(value.value)} at cost' : ''} · ${s.money(retail)} at retail$expired', items = '${countText(list.length)} item${list.length == 1 ? '' : 's'}';
    final what = const {'instock': 'Stock in hand', 'low': 'Low stock', 'out': 'Out of stock'}[_filter] ?? 'All medicines';
    final tools = [
      const MedicineOrderMenu(),
      if (table) colsC.button(context),
      ExportButtons(
        name: 'inventory', settings: s, title: what, subtitle: '${branch.isEmpty ? '' : '$branch · '}$items$sums',
        csv: () => inventoryCsv(list, d, costs: costs), pdf: () => [inventoryTable(list, d, s, costs: costs)],
      ),
    ];
    // only what needs a look gets a tag; a medicine in stock and in date has none
    List<Widget> tags(Product p) {
      final st = d.stockOf(p.id), n = next(p), days = n == null || n.expiry.isEmpty ? null : daysUntil(n.expiry), old = d.stock.batchesOf(p.id).any((b) => b.qty > 0 && b.expiry.isNotEmpty && daysUntil(b.expiry) < 0);
      return [
        if (st <= 0) TonePill('Out of stock', color: err) else if (isLowStock(p, st)) TonePill('Low stock', color: context.tones.warn),
        if (st > 0 && days != null && days < 0) TonePill('Expired', color: err)
        else ...[if (old) TonePill('Has an expired batch', color: err), if (st > 0 && days != null && days <= warn) TonePill('Expiring soon', color: context.tones.warn)],
      ];
    }

    Color? expiryColour(String e) => e.isEmpty ? null : daysUntil(e) < 0 ? err : daysUntil(e) <= warn ? context.tones.warn : null;
    Widget tableRow(Product p) {
      final st = d.stockOf(p.id), n = next(p), v = batchValue(p, d.stock.batchesOf(p.id));
      final style = TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 8), minimumSize: const Size(0, 40));
      return ColourTableRow(
        columns: cols,
        onTap: () => _open(p),
        trailingWidth: buttons,
        trailing: buttons == 0 ? null : FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (edits) TextButton(key: Key('edit-${p.id}'), style: style, onPressed: () => inventoryEditor(context, ref, p), child: const Text('Edit')),
          if (manage) Tooltip(message: 'Sell by tablet, pair, half strip, strip, box…', child: TextButton(key: Key('units-${p.id}'), style: style, onPressed: () => editPacks(context, ref, p), child: const Text('Units'))),
        ])),
        cells: [
          for (final c in cols)
            switch (c.title) {
              'Medicine' => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                  if (p.form.isNotEmpty) Text(p.form, style: quiet),
                  if (tags(p) case final t when t.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Wrap(spacing: 6, runSpacing: 4, children: t)),
                ]),
              'Next batch' => Text(n == null || n.batch.isEmpty ? '—' : n.batch),
              'Expiry' => FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(n == null || n.expiry.isEmpty ? '—' : showDate(n.expiry), maxLines: 1, style: TextStyle(color: expiryColour(n?.expiry ?? '')))),
              'Shelf' => Text(shelfLabel(p)),
              // C5: the reorder level and the price edited in the table; audited like the form
              'Reorder at' => CellEdit(key: ValueKey('reorder-${p.id}'), label: 'Reorder level of ${p.name}', text: formatQty(p.reorder), value: p.reorder, enabled: edits, onSave: (v) => _saveCell(p, 'reorder', v, d)),
              'In stock' => Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
                  StockPill(formatQty(st), stock: st, reorder: p.reorder), const SizedBox(height: 4), HealthBar(stock: st, reorder: p.reorder, width: 64), // C9
                ]),
              'All branches' => Text(formatQty(d.stock.index.everywhere(p.id)), style: quiet),
              final t when t.startsWith('Retail price') => CellEdit(key: ValueKey('price-${p.id}'), label: 'Retail price of ${p.name}', text: bareMoney(s.money(p.price), s.currency) ?? s.money(p.price), value: p.price, enabled: prices, onSave: (v) => _saveCell(p, 'price', v, d)),
              _ => Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
                  MoneyCell(bareMoney(s.money(v.value), s.currency) ?? s.money(v.value)), if (v.expired > 0) Text('+ ${s.money(v.expired)} expired', style: TextStyle(fontSize: 12, color: err)),
                ]),
            },
        ],
      );
    }

    Widget cardRow(Product p, Widget? tick) {
      final st = d.stockOf(p.id), n = next(p), unit = p.unit.isEmpty ? 'unit' : p.unit.toLowerCase(), t = tags(p);
      return InkWell(
        key: ValueKey('stock-${p.id}'),
        onTap: () => _open(p),
        child: Padding(
          padding: EdgeInsets.fromLTRB(tick == null ? 14 : 4, 10, 12, 10),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            ?tick,
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p.name, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, height: 1.2)),
              Text([p.generic, p.form, if (shelfLabel(p).isNotEmpty) 'shelf ${shelfLabel(p)}'].where((x) => x.isNotEmpty).join(' · '), style: quiet),
              if (n != null)
                Text.rich(TextSpan(text: 'Batch ${n.batch.isEmpty ? '—' : n.batch}', children: [if (n.expiry.isNotEmpty) TextSpan(text: ' · expires ${showDate(n.expiry)}', style: TextStyle(color: expiryColour(n.expiry)))]), style: quiet),
              if (t.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Wrap(spacing: 6, runSpacing: 4, children: t)),
            ])),
            const SizedBox(width: 10),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              PriceLabel(s.money(p.price)),
              const SizedBox(height: 4),
              StockPill(formatQty(st, '${unit}s'), stock: st, reorder: p.reorder),
              if (branches.length > 1) Text('${formatQty(d.stock.index.everywhere(p.id))} in all branches', style: quiet),
            ]),
          ]),
        ),
      );
    }

    Widget listView(RowState Function(int i)? row) => ListView.separated(
          shrinkWrap: phone,
          physics: phone ? const NeverScrollableScrollPhysics() : null,
          itemCount: rows.length + 1,
          separatorBuilder: (_, _) => const Divider(height: 1),
          itemBuilder: hued((_, i) {
            if (i == rows.length) return _more.footer(context, list.length);
            final r = rows[i];
            if (r is GroupHeading) return GroupHeadingTile(heading: r, onToggle: () => setState(() => _folded.contains(r.name) ? _folded.remove(r.name) : _folded.add(r.name)));
            final p = (r as GroupedMedicine).p, rs = row?.call(at[p.id]!);
            if (table) return rs == null ? tableRow(p) : rs.wrap(Row(children: [rs.tickBox, Expanded(child: tableRow(p))]));
            return SwipeOpen(
              left: ('View', () => _open(p)), right: edits ? ('Edit', () => inventoryEditor(context, ref, p)) : null,
              child: rs == null ? cardRow(p, null) : rs.wrap(cardRow(p, rs.tickBox)),
            );
          }),
        );
    final Widget body;
    if (list.isEmpty) {
      final add = d.products.isEmpty && manage, stock = !add && can.contains('stock.receive') && _filter != 'low' && _q.trim().isEmpty;
      body = EmptyState(
        switch (_filter) {
          _ when _q.trim().isNotEmpty => 'Nothing matches “${_q.trim()}”. Try the generic name or the barcode.',
          'instock' => 'No medicines in stock yet. Stock you receive with Add Stock shows here with its batches and value.',
          'low' => 'Nothing is low on stock: every medicine is above its reorder level.',
          'out' => 'Nothing is out of stock.',
          _ => 'No medicines yet. Add your medicines, then receive stock.',
        },
        actionLabel: add ? 'Add a medicine' : stock ? 'Add stock' : null,
        actionIcon: Icons.add,
        onAction: add ? () => editMedicine(context, ref, null) : stock ? () => context.go('/add-stock') : null,
      );
    } else if (phone) {
      body = listView(null);
    } else {
      // a tablet or computer: ticks, the keys and a bar for the ticked medicines (C4, C6)
      body = ListControls(
        ids: [for (final p in drawn) p.id],
        search: _searchFocus,
        onClearSearch: () => setState(() {
          _search.clear();
          _q = '';
        }),
        onOpen: (i) => _open(drawn[i]),
        onEdit: edits ? (i) => inventoryEditor(context, ref, drawn[i]) : null,
        bulk: (rs) => [
          if (manage) ('Print labels', Icons.qr_code_2, (rs, done) => context.go('/labels?ids=${[for (final i in rs) drawn[i].id].join(',')}')),
          ('Export', Icons.download_outlined, (rs, done) async {
            final f = await saveDownload('inventory.csv', utf8.encode(toCsv(inventoryCsv([for (final i in rs) drawn[i]], d, costs: costs))));
            if (context.mounted) say(context, 'Saved ${f.path}');
          }),
          if (prices) ('Change price', Icons.sell_outlined, (rs, done) => _bulkPrice([for (final i in rs) drawn[i]], d, done)),
        ],
        builder: (context, row) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (table)
            Padding(
              padding: const EdgeInsets.only(left: 40),
              child: TableHead(colsC, trailing: buttons, sort: sort, onSort: (c) => sortBy(ref, 'inventory', c)),
            ),
          Expanded(child: _more.listen(total: list.length, child: listView(row))),
          // C1: the value of what is listed stays pinned under it
          if (table && costs)
            Material(
              key: const Key('inventory-total'),
              color: Theme.of(context).colorScheme.surfaceContainerHighest,
              child: ListTile(dense: true, title: Text('Inventory value · $items', style: const TextStyle(fontWeight: FontWeight.w700)), trailing: Text(s.money(value.value), style: const TextStyle(fontWeight: FontWeight.w800))),
            ),
        ]),
      );
    }
    final frame = PageFrame(
      scroll: phone,
      keepHead: true,
      title: 'Medicines',
      subtitle: '${branch.isEmpty ? '' : '$branch · '}$items$sums',
      actions: [
        SearchField(controller: _search, focusNode: _searchFocus, onChanged: (v) => setState(() => _q = v), hint: 'Medicine, generic, barcode…', width: phone ? 230 : 280),
        if (phone) PhoneTools(open: _tools, onToggle: () => setState(() => _tools = !_tools)) else ...tools,
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        MedicineViews(here: '/inventory', q: _q),
        const SizedBox(height: 8),
        if (phone && _tools) Padding(padding: const EdgeInsets.only(bottom: 8), child: Wrap(spacing: 8, runSpacing: 8, children: tools)),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final (k, l, n) in [('instock', 'In stock', inStock), ('low', 'Low stock', low), ('out', 'Out of stock', out), ('all', 'All', d.products.length)])
            ChoiceChip(key: Key('show-$k'), label: Text('$l · ${countText(n)}'), selected: _filter == k, onSelected: (_) => setState(() => _filter = k)),
        ]),
        const SizedBox(height: 8),
        phone ? body : Expanded(child: body),
      ]),
    );
    // on a phone the whole page scrolls, so it is the page that asks for more rows
    return phone ? _more.listen(total: list.length, child: frame) : frame;
  }

  /// C5: a figure changed in the table, audited like the form
  Future<void> _saveCell(Product p, String k, double v, PharmacyData d) async =>
      saveCell(ref.read(recordStoreProvider), p, k, v, settings: d.settings, user: await whoIsHere(ref), branchId: d.branch);

  /// C4: the ticked medicines' retail price: +10% / -5% or an amount; every change audited
  Future<void> _bulkPrice(List<Product> ps, PharmacyData d, VoidCallback done) async {
    final n = '${ps.length} medicine${ps.length == 1 ? '' : 's'}';
    final v = await editRecord(context, title: 'New retail price for $n', save: 'Change prices',
        fields: const [FormFieldSpec('how', 'An amount (1500), or a change in percent (+10% or -5%)', required: true, hint: '+10%')]);
    if (v == null || !mounted) return;
    try {
      await changePrices(ref.read(recordStoreProvider), ps, '${v['how']}', table: true, settings: d.settings, user: await whoIsHere(ref), branchId: d.branch);
    } on MedicineProblem catch (e) {
      if (mounted) say(context, e.message, error: true);
      return;
    }
    if (mounted) say(context, 'Prices changed for $n');
    done();
  }

  Future<void> _open(Product p) async {
    final d = await ref.read(pharmacyProvider.future), got = await ref.read(recordStoreProvider).where('batches', 'productId', p.id);
    final can = ref.read(permissionsProvider).value ?? const <String>{}, costs = seesCosts(can);
    if (!mounted) return;
    final received = {for (final b in got) b['id']: '${b['received'] ?? ''}'}, batches = d.stock.batchesOf(p.id).where((b) => b.qty != 0).toList();
    final next = sellsNext(batches), warn = d.settings.expiryWarnDays.round(), money = d.settings.money; // first expiry first out, never an expired batch
    final branch = (ref.read(tableProvider('branches')).value ?? const []).where((b) => b['id'] == d.branch).firstOrNull?['name'];
    await showAppDialog<void>(
      context: context,
      side: true, // C8: beside the list on a wide screen
      builder: (c) {
        final quiet = Theme.of(c).textTheme.bodySmall;
        void then(void Function() go) {
          Navigator.pop(c);
          go();
        }

        return AlertDialog(
          title: Text('${p.name} – batches at ${branch ?? 'this branch'}'),
          content: SizedBox(
            width: 500,
            child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('${[p.generic, p.form, p.unit].where((x) => x.isNotEmpty).join(' · ')}\nBarcode ${p.barcode.isEmpty ? '—' : p.barcode}'),
              Text('Price ${money(p.price)} · wholesale ${money(p.wholesale)}${costs ? ' · cost ${money(p.cost)}' : ''}'),
              const Divider(),
              Text('Stock here: ${formatQty(d.stockOf(p.id))}', style: const TextStyle(fontWeight: FontWeight.w700)),
              for (final b in batches)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Row(children: [
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                        Text('Batch ${b.batch.isEmpty ? '—' : b.batch}', style: const TextStyle(fontWeight: FontWeight.w600)),
                        if (identical(b, next)) TonePill('Sells next', key: const Key('sells-next'), color: c.tones.ok),
                      ]),
                      if (b.expiry.isNotEmpty)
                        Text(daysUntil(b.expiry) < 0 ? 'Expired ${showDate(b.expiry)}, not sold' : 'Expires ${showDate(b.expiry)}${daysUntil(b.expiry) <= warn ? ', in ${daysUntil(b.expiry)} days' : ''}',
                            style: quiet?.copyWith(color: daysUntil(b.expiry) < 0 ? Theme.of(c).colorScheme.error : daysUntil(b.expiry) <= warn ? c.tones.warn : null)),
                      Text(['Received ${(received[b.id] ?? '').isEmpty ? '—' : showDate(received[b.id])}', if (costs) 'cost ${money(b.cost != 0 ? b.cost : p.cost)}'].join(' · '), style: quiet),
                    ])),
                    Text(formatQty(b.qty), style: const TextStyle(fontWeight: FontWeight.w800)),
                  ]),
                ),
              if (batches.isEmpty) const Text('No stock of this medicine at this branch. Receive it with Add Stock.'),
              if (costs) MedicineInsight(p.id),
              const SizedBox(height: 8),
              Wrap(spacing: 4, children: [
                TextButton(onPressed: () => then(() => context.go('/stock-card?id=${Uri.encodeComponent(p.id)}')), child: const Text('Stock card')),
                if (can.contains('stock.receive')) TextButton(onPressed: () => then(() => context.go('/add-stock')), child: const Text('Add stock')),
                if (can.contains('stock.adjust')) TextButton(onPressed: () => then(() => adjustDialog(context, ref, p)), child: const Text('Count / adjust')),
                if (can.contains('inventory.edit')) TextButton(onPressed: () => then(() => inventoryEditor(context, ref, p)), child: const Text('Edit stock')),
                if (can.contains('medicines.manage')) TextButton(onPressed: () => then(() => editPacks(context, ref, p)), child: const Text('Selling units')),
                if (can.contains('medicines.manage')) TextButton(onPressed: () => then(() => editMedicine(context, ref, p)), child: const Text('Details')),
              ]),
            ])),
          ),
          actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Close'))],
        );
      },
    );
  }
}

/// The CSV of the inventory: one row per batch in stock (as the React app's); costs only for people who may see them.
List<Map<String, Object?>> inventoryCsv(Iterable<Product> rows, PharmacyData d, {required bool costs}) => [
      for (final p in rows)
        for (final b in d.stock.batchesOf(p.id).where((b) => b.qty != 0))
          {
            'name': p.name, 'generic': p.generic, 'form': p.form, 'batch': b.batch, 'expiry': b.expiry, 'qty': b.qty, if (costs) 'cost': b.cost != 0 ? b.cost : p.cost, 'price': p.price,
            if (costs) 'value': b.qty * (b.cost != 0 ? b.cost : p.cost),
          },
    ];

/// For the PDF of the inventory list.
PdfTable inventoryTable(Iterable<Product> rows, PharmacyData d, PharmacySettings s, {required bool costs}) => PdfTable(
      head: ['Medicine', 'Form', 'Shelf', 'Reorder at', 'In stock', 'Retail price', if (costs) 'Value (cost)'],
      numeric: [3, 4, 5, if (costs) 6],
      body: [
        for (final p in rows)
          [p.name, p.form, '${p.raw['shelf'] ?? ''}', formatQty(p.reorder), formatQty(d.stockOf(p.id)), s.money(p.price), if (costs) s.money(batchValue(p, d.stock.batchesOf(p.id)).value)],
      ],
    );
