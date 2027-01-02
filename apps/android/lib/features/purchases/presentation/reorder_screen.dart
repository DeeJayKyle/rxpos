import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/export.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/missed.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/themes.dart';
import '../../auth/application/session_controller.dart';
import '../../extras/domain/extras.dart' show normalizePhone, whatsappLink;
import '../application/levels_due.dart';
import '../domain/reorder.dart';
import 'purchases_screens.dart' show StatusPill;
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

/// When each medicine last came in at this branch, from its stock lines; again when stock moves
final _arrivalsProvider = FutureProvider.autoDispose.family<List<Rec>, String>((ref, branch) async {
  final store = ref.watch(recordStoreProvider);
  await ref.watch(stockIndexProvider.future);
  return store.lastIns(branch);
});

/// Reorder & dead stock (src/pages/Reorder.tsx): suggestions from how fast each item really sells and from what customers
/// asked for while it was out (buy from the cheapest or the last supplier, or pick one), reorder levels from sales, dead
/// stock, and purchase orders. Someone who can't approve sends the orders as requests; a manager approves each one.
class ReorderScreen extends ConsumerStatefulWidget {
  const ReorderScreen({super.key, this.tab = 'reorder'});
  final String tab;
  @override
  ConsumerState<ReorderScreen> createState() => _ReorderScreenState();
}

class _ReorderScreenState extends ConsumerState<ReorderScreen> {
  static const _page = 100;
  late String _tab = widget.tab;
  int _window = 30, _most = _page;
  int? _lead, _cover, _dead;
  bool _cheapest = true, _setup = false;
  final _picked = <String, bool>{};
  final _chosen = <String, String>{};
  final _qty = <String, String>{}; // productId → quantity typed by hand (checked before use)
  bool _roundPacks = false; // round order quantities up to whole packs

  /// The quantity to order: the suggestion, or what was typed (null when that is not a whole number ≥ 1)
  double? _qtyOf(Suggestion r) {
    final typed = _qty[r.p.id];
    final q = typed == null ? r.qty : validOrderQty(typed)?.toDouble();
    if (q == null) return null;
    return _roundPacks ? roundToPack(q, mainPack(r.p)?.size) : q;
  }

  Future<Rec?> _approve(Rec po, PharmacyData d) async {
    final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
    final saved = await approvePo(ref.read(recordStoreProvider), po, user: user, branchId: d.branch);
    if (!mounted) return saved;
    say(context, saved == null ? '${po['number']} is no longer waiting: someone else has dealt with it' : '${po['number']} approved: it is now a draft order', error: saved == null);
    return saved;
  }

  Widget _more(int all) => all <= _most
      ? const SizedBox()
      : Padding(padding: const EdgeInsets.all(8), child: OutlinedButton(onPressed: () => setState(() => _most += _page), child: Text('Show more (${all - _most} left)')));

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    final sales = ref.watch(tableProvider('sales')).value;
    final purchases = ref.watch(tableProvider('purchases')).value;
    final pos = ref.watch(tableProvider('purchaseOrders')).value ?? const [];
    final asks = ref.watch(tableProvider('missedSales')).value ?? const [];
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null || sales == null || purchases == null) return const PageSkeleton();
    final st = d.settings, now = DateTime.now(), quiet = Theme.of(context).textTheme.bodySmall;
    int setting(String k, int def) => num0(st.raw[k]) == 0 ? def : num0(st.raw[k]).round();
    final lead = _lead ?? setting('leadDays', 7), cover = _cover ?? setting('coverDays', 30), deadDays = _dead ?? setting('deadDays', 90);
    final approver = can.contains('approve'); // an administrator has every right
    final branchName = '${branches.where((b) => b['id'] == d.branch).firstOrNull?['name'] ?? ''}';
    // 60 and 90 days, and dead stock, go back further than some phones keep
    final back = _tab == 'dead' && deadDays > _window ? deadDays : _window;
    final older = ref.watch(olderHistoryProvider((from: localDate(now.subtract(Duration(days: back))), tables: 'sales', has: '')));
    final saleList = [...sales, ...?older.records['sales']].map(Sale.fromRecord).toList();
    final v = salesVelocity(saleList, days: _window, branch: d.branch);
    final since = now.subtract(Duration(days: _window)).toUtc().toIso8601String();
    final asked = lostDemand(asks, since: since, branchId: d.branch), unstocked = unstockedAsks(asks, since: since, branchId: d.branch);
    final suggestions = reorderSuggestions(d.products, d.stockOf, v.sold, window: _window, lead: lead, cover: cover, prices: supplierPrices(purchases), last: lastBuys(purchases),
        fromCheapest: _cheapest, chosen: _chosen, asked: asked);
    final dead = deadStock(d.products, d.stockOf, v.lastSale, deadDays: deadDays,
        arrived: lastArrivals([for (final p in d.products) for (final b in d.stock.batchRecords(p.id)) {'productId': b.productId, 'received': b.received}],
            ref.watch(_arrivalsProvider(d.branch)).value ?? const [], d.branch));
    final chosen = [for (final r in suggestions.where((r) => _picked[r.p.id] ?? true)) if (_qtyOf(r) case final q?) r.withQty(q) else r];
    final badQty = suggestions.where((r) => (_picked[r.p.id] ?? true) && _qtyOf(r) == null).toList();
    final orders = pos.where((o) => (truthy(o['branchId']) ? o['branchId'] : 'main') == d.branch).toList()..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    final deadValue = dead.fold<double>(0, (a, r) => a + r.value);
    final noSale = older.window.isEmpty ? 'Never' : 'No recent sale';
    Widget numBox(String label, int value, ValueChanged<int> set) => SizedBox(width: 190,
        child: TextFormField(initialValue: '$value', keyboardType: TextInputType.number, decoration: InputDecoration(labelText: label, isDense: true), onChanged: (x) => setState(() => set(int.tryParse(x) ?? value))));
    List<Widget> acts(Map<String, Object?> po) => [
                      if (po['status'] == 'Requested' && approver) FilledButton.tonal(key: Key('approve-${po['number']}'), onPressed: () => _approve(po, d), child: const Text('Approve')),
                      if (po['status'] != 'Received' && po['status'] != 'Requested')
                        FilledButton.tonal(onPressed: () => context.go('/add-stock?po=${po['id']}'), child: const Text('Receive')),
    ];
    return PageFrame(
      title: 'Reorder & dead stock',
      subtitle: '${branchName.isEmpty ? '' : '$branchName · '}worked out from your sales',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        StatGrid(children: [
          StatCard(label: 'Need reordering', value: '${suggestions.length}', sub: 'cover ${lead + cover} days', color: context.tones.warn),
          StatCard(label: 'Est. order value', value: st.money(chosen.fold<double>(0, (a, r) => a + r.cost)), sub: '${chosen.length} picked · estimate'),
          StatCard(label: 'Dead stock', value: '${dead.length}', sub: '${st.money(deadValue)} tied up', color: Theme.of(context).colorScheme.error),
          StatCard(label: 'Open purchase orders', value: '${orders.where((o) => o['status'] != 'Received').length}', color: context.tones.violet),
        ]),
        const SizedBox(height: 12),
        Align(
          alignment: Alignment.centerLeft,
          child: SegmentedButton<String>(
            showSelectedIcon: false,
            segments: const [ButtonSegment(value: 'reorder', label: Text('To order')), ButtonSegment(value: 'dead', label: Text('Dead stock')), ButtonSegment(value: 'orders', tooltip: 'Purchase orders', label: Text('Orders'))],
            selected: {_tab},
            onSelectionChanged: (x) => setState(() {
              _tab = x.first;
              _most = _page;
            }),
          ),
        ),
        const SizedBox(height: 8),
        if (_tab != 'orders' && older.state != OlderState.local)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text('${olderNote(older.state, showDate(older.window))}${older.state == OlderState.offline ? '. Until then these figures are too low' : ''}',
                style: quiet?.copyWith(color: older.state == OlderState.offline ? context.tones.warn : null)),
          ),
        if (_tab == 'reorder') ...[
          if (ref.watch(levelsDueProvider) case final due when due.isNotEmpty)
            Card(
              key: const Key('levels-due'),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${due.length == 1 ? '1 reorder level no longer fits' : '${due.length} reorder levels no longer fit'} how fast the medicine sells. Nothing changes until you approve it.'),
                  Wrap(spacing: 8, children: [
                    FilledButton(onPressed: () => _levels(due, d), child: const Text('Review')),
                    TextButton(onPressed: () => levelsSeen(ref.read(recordStoreProvider)), child: const Text('Not this week')),
                  ]),
                ]),
              ),
            ),
          Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            FilledButton.icon(
              onPressed: chosen.isEmpty ? null : () async {
                if (badQty.isNotEmpty) {
                  say(context, 'Fix the order quantity for ${badQty.first.p.name}${badQty.length > 1 ? ' and ${badQty.length - 1} more' : ''}', error: true);
                  return;
                }
                final names = {for (final x in d.suppliers) x.id: x.name};
                final plan = planOrders(chosen, names);
                // the orders are shown first, grouped by the supplier actually chosen for each medicine; nothing is saved until Create
                if (!await _review(plan, st, supplierRule(cheapest: _cheapest, handPicked: chosen.where((r) => _chosen.containsKey(r.p.id)).length), approver)) return;
                final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
                final n = await createPurchaseOrders(ref.read(recordStoreProvider), chosen, supplierNames: names, user: user, branchId: d.branch, request: !approver);
                if (!context.mounted) return;
                say(context, approver ? '$n draft purchase order${n == 1 ? '' : 's'} created. Nothing was sent to suppliers.'
                    : '$n request${n == 1 ? '' : 's'} sent to the manager to approve. Nothing was sent to suppliers.');
                setState(() => _tab = 'orders');
              },
              icon: const Icon(Icons.assignment_outlined),
              label: Text('${approver ? 'Review orders' : 'Review the request'} (${chosen.length})'),
            ),
            OutlinedButton.icon(key: const Key('order-settings'), onPressed: () => setState(() => _setup = !_setup), icon: const Icon(Icons.tune), label: const Text('Order settings')),
            if (can.contains('medicines.manage'))
              OutlinedButton.icon(
                onPressed: () {
                  final c = reorderSettings(st.raw);
                  _levels(computeReorderLevels(saleList, d.products, days: c.days, lead: c.lead, safety: c.safety, branch: d.branch), d);
                },
                icon: const Icon(Icons.auto_fix_high),
                label: const Text('Set reorder levels from sales'),
              ),
            ExportButtons(name: 'reorder', settings: st, csv: () => [
              for (final r in chosen)
                {'medicine': r.p.name, 'inStock': r.stock, 'soldPerDay': r.perDay.toStringAsFixed(2), 'daysLeft': r.daysLeft.isFinite ? r.daysLeft.floor() : '', 'orderQty': _qtyOf(r) ?? '',
                  'supplier': r.buy?.supplierName ?? '', 'lastCost': (r.buy?.cost ?? 0) > 0 ? r.buy!.cost : r.p.cost},
            ]),
          ]),
          Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text('$_window days of sales · arrives in $lead days · enough for $cover days', style: quiet)),
          if (_setup)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Wrap(spacing: 12, runSpacing: 10, children: [
                    SizedBox(width: 190, child: DropdownButtonFormField<int>(
                      initialValue: _window,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Sales history', isDense: true),
                      items: [for (final n in [30, 60, 90]) DropdownMenuItem(value: n, child: Text('Last $n days'))],
                      onChanged: (x) => setState(() => _window = x ?? 30),
                    )),
                    numBox('Supplier lead time (days)', lead, (x) => _lead = x < 0 ? 0 : x),
                    numBox('Order enough for (days)', cover, (x) => _cover = x < 1 ? 1 : x),
                  ]),
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    const Text('Order each medicine from'),
                    SegmentedButton<bool>(showSelectedIcon: false, segments: const [ButtonSegment(value: true, label: Text('Cheapest supplier')), ButtonSegment(value: false, label: Text('Last supplier'))],
                        selected: {_cheapest}, onSelectionChanged: (x) => setState(() {
                          _cheapest = x.first;
                          _chosen.clear();
                        })),
                    FilterChip(key: const Key('round-packs'), label: const Text('Round up to whole packs'), selected: _roundPacks, onSelected: (x) => setState(() => _roundPacks = x)),
                  ]),
                  ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    childrenPadding: const EdgeInsets.only(bottom: 8),
                    title: const Text('How the order quantity is worked out'),
                    children: [
                      Text('Two different signals: the reorder level is a fixed number set on each medicine; it drives the "Low stock" alerts. The suggestion here is a forecast from real sales at this branch:\n\n'
                          'Order qty = sells per day (last $_window days) × (lead time $lead + cover $cover days) − in stock, rounded up. Sells per day includes customers turned away while it was out of stock '
                          '("Customer asked: note it" at the till). A medicine with no sales in that window but at or below its reorder level is suggested at 2 × reorder level − in stock. '
                          'Listed when the stock lasts ${lead + cover} days or less, or is at or below the reorder level.', style: quiet),
                    ],
                  ),
                ]),
              ),
            ),
          if (suggestions.isEmpty) const Padding(padding: EdgeInsets.all(16), child: Text('Stock levels look healthy. Nothing needs ordering.')),
          for (final r in suggestions.take(_most)) _suggestion(r, st, lead),
          _more(suggestions.length),
          if (unstocked.isNotEmpty)
            Card(
              key: const Key('missed-asks'),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text("Customers asked for these, which you don't stock", style: TextStyle(fontWeight: FontWeight.w700)),
                  Text('Noted at the till in the last $_window days. Add the ones worth stocking to the medicine list.', style: quiet),
                  const SizedBox(height: 8),
                  Wrap(spacing: 6, runSpacing: 6, children: [for (final x in unstocked.take(20)) Chip(label: Text('${x.name} × ${x.times}'))]),
                ]),
              ),
            ),
        ],
        if (_tab == 'dead') ...[
          Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            numBox('Not sold for at least (days)', deadDays, (x) => _dead = x < 7 ? 90 : x),
            const Text('Consider returning these to the supplier, discounting them, or moving them to a branch where they sell.'),
            ExportButtons(name: 'dead-stock', settings: st, title: 'Dead stock', subtitle: '${dead.length} medicines · ${st.money(deadValue)} at cost', csv: () => [
              for (final r in dead)
                {'medicine': r.p.name, 'lastSold': r.last.isEmpty ? noSale : dayOf(r.last), 'lastDelivery': r.arrived.isEmpty ? '' : dayOf(r.arrived), 'daysIdle': r.idle ?? '', 'inStock': r.stock,
                  'nextExpiry': _nextExpiry(d, r.p.id), 'value': r.value},
            ]),
          ]),
          if (dead.isEmpty) const Padding(padding: EdgeInsets.all(16), child: Text('No dead stock. Everything is moving.')),
          if (dead.isNotEmpty)
            TableOrList(
              table: (_) => RecordTable<({Product p, double stock, String last, String arrived, int? idle, double value})>(
                id: 'dead-stock', rows: dead, currency: st.currency,
                cols: [
                  RecordCol('name', 'Medicine', (r) => r.p.name, flex: 3),
                  RecordCol('last', 'Last sold', (r) => r.last.isEmpty ? noSale : showDate(r.last), sort: (r) => r.last),
                  RecordCol('arrived', 'Last delivery', (r) => r.arrived.isEmpty ? '' : showDate(r.arrived), sort: (r) => r.arrived, dropEmpty: true),
                  RecordCol('idle', 'Days idle', (r) => r.idle == null ? '—' : '${r.idle}', sort: (r) => r.idle ?? 0, numeric: true),
                  RecordCol('stock', 'In stock', (r) => formatQty(r.stock), sort: (r) => r.stock, numeric: true),
                  RecordCol('expiry', 'Next expiry', (r) => switch (_nextExpiry(d, r.p.id)) { '' => '', final x => showDate(x) }, sort: (r) => _nextExpiry(d, r.p.id), dropEmpty: true),
                  RecordCol('value', 'Value', (r) => st.money(r.value), sort: (r) => r.value, numeric: true),
                ],
              ),
              list: (_) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (final r in dead.take(_most))
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(r.p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text([
                'last sold ${r.last.isEmpty ? noSale.toLowerCase() : showDate(r.last)}',
                if (r.arrived.isNotEmpty) 'last delivery ${showDate(r.arrived)}',
                if (r.idle != null) '${r.idle} days idle',
                'in stock ${formatQty(r.stock)}',
                if (_nextExpiry(d, r.p.id) case final e when e.isNotEmpty) 'next expiry ${showDate(e)}',
              ].join(' · ')),
              trailing: Text(st.money(r.value), style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
          _more(dead.length),
              ]),
            ),
        ],
        if (_tab == 'orders') ...[
          if (orders.isEmpty)
            EmptyState('No purchase orders yet. Create them from the reorder suggestions and send them to your suppliers.', actionLabel: 'See what to reorder', onAction: () => setState(() => _tab = 'reorder')),
          if (orders.isNotEmpty)
            TableOrList(
              table: (_) => RecordTable<Map<String, Object?>>(
                id: 'purchase-orders', rows: orders, currency: st.currency, rowKey: (po) => Key('order-${po['number']}'), actions: acts, actionsWidth: 120,
                onTap: (po) => _openPo(po, d, approver: approver, branchName: branches.length > 1 ? branchName : ''),
                cols: [
                  RecordCol('number', 'Order', (po) => '${po['number']}'),
                  RecordCol('date', 'Date', (po) => friendlyWord(po['date']).isEmpty ? showDate(po['date']) : friendlyWord(po['date']), sort: (po) => '${po['date']}'),
                  RecordCol('supplier', 'Supplier', (po) => '${po['supplierName']}', flex: 2),
                  RecordCol('lines', 'Lines', (po) => '${recs(po['items']).length}', sort: (po) => recs(po['items']).length, numeric: true),
                  RecordCol('status', 'Status', (po) => '${po['status']}', cell: (po) => StatusPill('${po['status']}')),
                  RecordCol('value', 'Est. value', (po) => st.money(_poValue(po)), sort: _poValue, numeric: true),
                ],
              ),
              list: (_) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (final po in orders.take(_most))
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: SwipeOpen(left: ('Open', () => _openPo(po, d, approver: approver, branchName: branches.length > 1 ? branchName : '')), child: InkWell(
                onTap: () => _openPo(po, d, approver: approver, branchName: branches.length > 1 ? branchName : ''),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 10, 10, 6),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(children: [
                      Expanded(child: Text('${po['supplierName']}', style: const TextStyle(fontWeight: FontWeight.w700))),
                      Text(st.money(_poValue(po)), style: const TextStyle(fontWeight: FontWeight.w800)),
                    ]),
                    const SizedBox(height: 4),
                    Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                      Text('${po['number']} · ${friendlyWord(po['date']).isEmpty ? showDate(po['date']) : friendlyWord(po['date'])} · ${recs(po['items']).length} line${recs(po['items']).length == 1 ? '' : 's'}'),
                      StatusPill('${po['status']}'),
                      TextButton(onPressed: () => _openPo(po, d, approver: approver, branchName: branches.length > 1 ? branchName : ''), child: const Text('Open')),
                      ...acts(po),
                    ]),
                  ]),
                ),
              )),
            ),
          _more(orders.length),
              ]),
            ),
        ],
      ]),
    );
  }

  String _nextExpiry(PharmacyData d, String id) => d.stock.batchesOf(id).where((b) => b.qty > 0 && b.expiry.isNotEmpty).firstOrNull?.expiry ?? '';

  Widget _suggestion(Suggestion r, PharmacySettings st, int lead) {
    final urgent = r.daysLeft <= lead, missed = r.asked;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(4, 6, 12, 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Checkbox(key: Key('pick-${r.p.id}'), semanticLabel: 'Order ${r.p.name}', value: _picked[r.p.id] ?? true, onChanged: (x) => setState(() => _picked[r.p.id] = x ?? false)),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const SizedBox(height: 8),
            Text(r.p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
            Text.rich(TextSpan(children: [
              TextSpan(text: 'in stock ${formatQty(r.stock)} · sells ${r.perDay.toStringAsFixed(1)} a day'),
              if (r.daysLeft.isFinite)
                TextSpan(text: ' · ${r.daysLeft.floor()} day${r.daysLeft.floor() == 1 ? '' : 's'} left', style: TextStyle(color: urgent ? Theme.of(context).colorScheme.error : context.tones.warn, fontWeight: FontWeight.w700)),
            ])),
            if (missed != null)
              Text('Asked for ${missed.times} time${missed.times == 1 ? '' : 's'} while out of stock (${jsText(missed.qty)} wanted): counted in what sells a day', style: TextStyle(color: context.tones.warn, fontSize: 12)),
            const SizedBox(height: 6),
            // each supplier's last price, the cheapest marked; a tap uses that supplier and price
            if (r.options.length > 1)
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final (n, o) in r.options.indexed)
                  ChoiceChip(
                    key: Key('price-${r.p.id}-${o.supplierId}'),
                    label: Text('${o.supplierName} · ${st.money(o.cost)}${n == 0 ? ' · cheapest' : ''}'),
                    selected: r.buy?.supplierId == o.supplierId,
                    tooltip: 'Last bought ${showDate(o.date)}',
                    onSelected: (_) => setState(() => _chosen[r.p.id] = o.supplierId),
                  ),
              ])
            else
              Text('buy from ${r.buy?.supplierName ?? '—'}'),
            if (r.options.length > 1 && r.buy != null && r.buy!.cost > r.options.first.cost)
              Text('${st.money(r.buy!.cost - r.options.first.cost)} more than ${r.options.first.supplierName}', style: TextStyle(color: context.tones.warn, fontSize: 12)),
            const SizedBox(height: 8),
            _qtyBox(r, st),
          ])),
        ]),
      ),
    );
  }

  /// Order quantity typed by hand, with what it means in packs and its estimated cost
  Widget _qtyBox(Suggestion r, PharmacySettings st) {
    final q = _qtyOf(r), pk = mainPack(r.p);
    final small = Theme.of(context).textTheme.bodySmall;
    return Wrap(spacing: 10, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
      SizedBox(
        width: 130,
        child: TextFormField(
          key: Key('qty-${r.p.id}'),
          initialValue: _qty[r.p.id] ?? formatQty(r.qty),
          keyboardType: TextInputType.number,
          textAlign: TextAlign.right,
          decoration: InputDecoration(isDense: true, labelText: 'Order qty', errorText: q == null ? 'Whole number ≥ 1' : null),
          onChanged: (x) => setState(() => _qty[r.p.id] = x),
        ),
      ),
      if (q != null) ...[
        if (pk != null || q != r.qty) Text([if (q != r.qty) 'suggested ${formatQty(r.qty)}', if (pk != null) packCountText(q, pk.name, pk.size)].join(' · '), style: small),
        Text('est. ${st.money(q * ((r.buy?.cost ?? 0) > 0 ? r.buy!.cost : r.p.cost))}', style: small?.copyWith(fontWeight: FontWeight.w700)),
      ],
    ]);
  }

  /// The orders about to be created, grouped by supplier, with estimated totals. True when the user chose Create.
  Future<bool> _review(List<PoPlan> plan, PharmacySettings st, String rule, bool approver) async {
    final ok = await showAppDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Review ${plan.length} purchase order${plan.length == 1 ? '' : 's'}'),
        content: SizedBox(
          width: 560,
          child: ListView(shrinkWrap: true, children: [
            Text('Grouped by $rule. Costs are estimates from past purchases; confirm prices with each supplier. '
                'The orders are saved as drafts and are not sent to anyone.', style: Theme.of(c).textTheme.bodySmall),
            for (final o in plan)
              Card(
                margin: const EdgeInsets.only(top: 8),
                child: Padding(
                  padding: const EdgeInsets.all(10),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(children: [
                      Expanded(child: Text(o.supplierName, style: const TextStyle(fontWeight: FontWeight.w800))),
                      Text('${o.lines.length} line${o.lines.length == 1 ? '' : 's'} · ', style: Theme.of(c).textTheme.bodySmall),
                      Text(st.money(o.total), style: const TextStyle(fontWeight: FontWeight.w800)),
                    ]),
                    if (o.supplierId.isEmpty) const _Warn('These medicines have no past supplier. Choose a supplier on the order before sending it.'),
                    for (final l in o.lines)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Row(children: [
                          Expanded(child: Text(l.p.name, overflow: TextOverflow.ellipsis, maxLines: 2)),
                          Text('${formatQty(l.qty)} × ${_unitCost(l) > 0 ? st.money(_unitCost(l)) : 'no price yet'} = ${st.money(l.cost)}'),
                        ]),
                      ),
                    if (o.unpriced > 0) _Warn('${o.unpriced} line${o.unpriced == 1 ? ' has' : 's have'} no known price; the total leaves ${o.unpriced == 1 ? 'it' : 'them'} out.'),
                  ]),
                ),
              ),
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text('Estimated total ${st.money(plan.fold<double>(0, (a, o) => a + o.total))}', textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Back')),
          FilledButton.icon(onPressed: () => Navigator.pop(c, true), icon: const Icon(Icons.assignment_outlined), label: Text(approver ? 'Create ${plan.length} draft order${plan.length == 1 ? '' : 's'}' : 'Send ${plan.length} request${plan.length == 1 ? '' : 's'} to the manager')),
        ],
      ),
    );
    return ok == true;
  }

  double _unitCost(Suggestion l) => (l.buy?.cost ?? 0) > 0 ? l.buy!.cost : l.p.cost;

  double _poValue(Map<String, Object?> po) => ((po['items'] as List?) ?? const []).cast<Map>().fold<double>(0, (a, i) => a + ((i['qty'] as num?) ?? 0) * ((i['cost'] as num?) ?? 0));

  /// The levels worked out from sales, each with a tick: only the ticked ones change, and only when approved.
  Future<void> _levels(List<ReorderChange> changes, PharmacyData d) async {
    final c = reorderSettings(d.settings.raw), off = <String>{};
    final picked = await showAppDialog<List<ReorderChange>>(
      context: context,
      builder: (ctx) => StatefulBuilder(builder: (ctx, set) {
        final on = [for (final x in changes) if (!off.contains(x.product.id)) x];
        return AlertDialog(
          title: const Text('Reorder levels from sales'),
          content: SizedBox(
            width: 520,
            child: ListView(shrinkWrap: true, children: [
              Text('Level = average daily sales over the last ${c.days} days × (lead time ${c.lead} + safety ${c.safety} days). Only medicines that sold are changed. Untick any you want to leave as they are.'),
              if (changes.isEmpty) const Padding(padding: EdgeInsets.all(12), child: Text('All reorder levels already match recent sales.')),
              for (final x in changes)
                CheckboxListTile(
                  key: ValueKey('level-${x.product.id}'),
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: !off.contains(x.product.id),
                  onChanged: (v) => set(() => v == true ? off.remove(x.product.id) : off.add(x.product.id)),
                  title: Text(x.product.name),
                  subtitle: Text('${formatQty(x.sold)} sold · ${x.perDay.toStringAsFixed(1)} a day'),
                  secondary: Text('${formatQty(x.product.reorder)} → ${x.level}', style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(onPressed: on.isEmpty ? null : () => Navigator.pop(ctx, on), child: Text('Apply ${on.length} change${on.length == 1 ? '' : 's'}')),
          ],
        );
      }),
    );
    if (picked == null) return;
    final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
    await applyReorderLevels(ref.read(recordStoreProvider), picked, user: user, branchId: d.branch);
    if (mounted) say(context, '${picked.length} reorder level${picked.length == 1 ? '' : 's'} updated');
  }

  Future<void> _openPo(Map<String, Object?> po, PharmacyData d, {required bool approver, required String branchName}) async {
    final st = d.settings;
    final supplier = d.suppliers.where((x) => x.id == po['supplierId']).firstOrNull;
    final phone = normalizePhone(supplier?.phone ?? '');
    final items = ((po['items'] as List?) ?? const []).cast<Map>();
    // Printing or opening WhatsApp does not mean the order reached the supplier: marking it sent is a separate, deliberate step
    var current = po;
    await showAppDialog<void>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, setDialog) => AlertDialog(
        title: Text('Purchase order ${po['number']}'),
        content: SizedBox(
          width: 520,
          child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('${st.name} · ${showDate(po['date'])}\nTo: ${po['supplierName']}'),
            const SizedBox(height: 8),
            _PoSteps(current),
            Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text('Status:', style: Theme.of(c).textTheme.bodySmall),
              StatusPill('${current['status']}'),
              Text('${[
                if (truthy(current['requestedBy'])) 'requested by ${current['requestedBy']} · ',
                if (truthy(current['approvedBy'])) 'approved by ${current['approvedBy']} · ',
                if (truthy(current['sentAt'])) 'marked sent ${showDateTime(current['sentAt'])}${truthy(current['sentBy']) ? ' by ${current['sentBy']}' : ''} · ',
              ].join()}'
                  'Printing or opening WhatsApp does not change the status.', key: const Key('po-status'), style: Theme.of(c).textTheme.bodySmall),
            ]),
            const Divider(),
            for (final (n, i) in items.indexed)
              Row(children: [Expanded(child: Text('${n + 1}. ${i['name']} × ${formatQty(i['qty'] as num? ?? 0)} @ ${st.money(i['cost'] as num? ?? 0)}')), Text(st.money(((i['qty'] as num?) ?? 0) * ((i['cost'] as num?) ?? 0)))]),
            const Divider(),
            Text('Estimated total ${st.money(_poValue(po))}', style: const TextStyle(fontWeight: FontWeight.w800), textAlign: TextAlign.right),
          ])),
        ),
        actions: [
          if (po['status'] != 'Received')
            TextButton(
              style: TextButton.styleFrom(foregroundColor: Theme.of(c).colorScheme.error),
              onPressed: () async {
                if (!await confirmAction(c, 'Delete this purchase order?', '${po['number']} · ${po['supplierName']}', 'Delete')) return;
                await ref.read(recordStoreProvider).update((x) => x.del('purchaseOrders', po['id'] as String));
                if (c.mounted) Navigator.pop(c);
              },
              child: const Text('Delete'),
            ),
          TextButton.icon(
            onPressed: phone.length < 12 ? null : () async {
              await launchUrl(Uri.parse(whatsappLink(phone, poText(po, st.name, branchName: branchName))), mode: LaunchMode.externalApplication);
            },
            icon: const Icon(Icons.chat_outlined),
            label: Text(phone.length < 12 ? 'Add the supplier’s phone number first' : 'WhatsApp to supplier'),
          ),
          OutlinedButton.icon(
            onPressed: () async {
              await Printing.layoutPdf(name: '${po['number']}', onLayout: (_) => tablesPdf(st, title: 'Purchase order ${po['number']}', subtitle: 'To: ${po['supplierName']} · ${showDate(po['date'])}', tables: [
                PdfTable(head: const ['#', 'Medicine', 'Qty', 'Last cost', 'Total'], numeric: const [2, 3, 4], body: [
                  for (final (n, i) in items.indexed) ['${n + 1}', '${i['name']}', formatQty(i['qty'] as num? ?? 0), st.money(i['cost'] as num? ?? 0), st.money(((i['qty'] as num?) ?? 0) * ((i['cost'] as num?) ?? 0))],
                ], foot: ['', '', '', 'Estimated total', st.money(_poValue(po))]),
              ]));
            },
            icon: const Icon(Icons.print),
            label: const Text('Print'),
          ),
          if (current['status'] == 'Requested' && approver)
            FilledButton(
              key: const Key('po-approve'),
              onPressed: () async {
                final saved = await _approve(current, d);
                if (saved != null && c.mounted) setDialog(() => current = saved);
              },
              child: const Text('Approve'),
            ),
          if (nextPoStatus(current['status']) != null)
            FilledButton.icon(
              key: const Key('po-mark-sent'),
              onPressed: () async {
                if (!await confirmAction(c, 'Mark ${po['number']} as sent?', 'Only do this once ${po['supplierName']} has the order.', 'Mark as sent')) return;
                final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
                final saved = await markPoSent(ref.read(recordStoreProvider), current, user: user, branchId: d.branch);
                if (saved != null && c.mounted) {
                  setDialog(() => current = saved);
                  say(c, '${po['number']} marked as sent');
                }
              },
              icon: const Icon(Icons.outgoing_mail),
              label: const Text('Mark as sent'),
            ),
        ],
      )),
    );
  }
}

/// The order's steps, each with who and when
class _PoSteps extends StatelessWidget {
  const _PoSteps(this.po);
  final Rec po;
  @override
  Widget build(BuildContext context) {
    final requested = truthy(po['requestedBy']), status = po['status'], quiet = Theme.of(context).textTheme.bodySmall;
    final steps = [
      if (requested) ('Requested', po['requestedBy'], po['createdAt'] ?? po['date'], true),
      ('Approved', po['approvedBy'], po['approvedAt'], truthy(po['approvedBy']) || status != 'Requested'),
      ('Sent', po['sentBy'], po['sentAt'], status == 'Sent' || status == 'Received'),
      ('Received', null, po['receivedAt'], status == 'Received'),
    ];
    return Column(children: [
      for (final (step, who, at, done) in steps)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(children: [
            Icon(done ? Icons.check_circle : Icons.radio_button_unchecked, size: 18, color: done ? context.tones.ok : Theme.of(context).disabledColor),
            const SizedBox(width: 8),
            SizedBox(width: 90, child: Text(step, style: const TextStyle(fontWeight: FontWeight.w700))),
            Expanded(child: Text(!done ? 'Not yet' : [if (truthy(who)) '$who', if (truthy(at)) showDate(at)].join(' · ').ifBlank('Done'), style: quiet)),
          ]),
        ),
    ]);
  }
}

extension on String {
  String ifBlank(String other) => isEmpty ? other : this;
}

/// A warning with an icon and words (never colour alone)
class _Warn extends StatelessWidget {
  const _Warn(this.text);
  final String text;
  @override
  Widget build(BuildContext context) {
    final color = context.tones.warn;
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(Icons.warning_amber_rounded, size: 16, color: color, semanticLabel: 'Warning'),
        const SizedBox(width: 4),
        Expanded(child: Text(text, style: TextStyle(color: color, fontSize: 12))),
      ]),
    );
  }
}

/// '3 boxes of 10'
String packCountText(double q, String name, num size) {
  final n = (q / size).ceil(), w = name.toLowerCase();
  return '$n ${n == 1 ? w : RegExp(r'(s|x|ch|sh)$').hasMatch(w) ? '${w}es' : '${w}s'} of ${formatQty(size)}';
}
