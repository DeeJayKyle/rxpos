
import '../../../core/theme/line_colors.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rxpos/core/platform.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/medicine_groups.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/presentation/date_cell.dart';
import '../../../core/presentation/page_tip.dart';
import '../../../core/rules/mini_count.dart';
import '../../../core/rules/packs.dart' show packSlip, packText;
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/rules/js.dart' show Rec;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_control.dart' show lossLimit;
import '../../auth/application/manager_approval.dart';
import '../../auth/application/session_controller.dart';
import '../../auth/presentation/approval_fields.dart';
import '../../inventory/presentation/stock_editors.dart' show whoIsHere;
import '../../sync_status/application/sync_controller.dart';
import '../../../core/rules/gs1.dart';
import '../../../core/scan/camera_scan.dart';
import '../../../core/scan/scan_catcher.dart';
import '../domain/stock_count.dart';
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

/// The live figures of an open count: worked out again when stock moves or another medicine is counted
final countLiveProvider = FutureProvider.autoDispose.family<CountLive, String>((ref, id) async {
  final store = ref.watch(recordStoreProvider);
  final (branch, stock, counted) = await (ref.watch(deviceBranchProvider.future), ref.watch(stockIndexProvider.future), ref.watch(tableProvider('countItems').future)).wait;
  final items = counted.where((r) => r['countId'] == id).map(CountItem.fromRecord);
  final from = countedFrom(items);
  return liveFigures(from.isEmpty ? const <Rec>[] : await store.movementsFrom(from), stock, branch);
});

String _file(Object? name) => '$name'.replaceAll(RegExp(r'[^\w-]+'), '-');
String _unit(Product p) => (p.unit.isEmpty ? 'unit' : p.unit).toLowerCase();

/// Stock count (src/pages/StockCount.tsx): start a count (whole pharmacy, a shelf, a formulation, expiring stock, the
/// highest value items, a random spot check or scan as you go; blind or not), count and scan, review the differences
/// and post them; the history keeps every count with its figures.
class StockCountScreen extends ConsumerStatefulWidget {
  const StockCountScreen({super.key});
  @override
  ConsumerState<StockCountScreen> createState() => _StockCountScreenState();
}

class _StockCountScreenState extends ConsumerState<StockCountScreen> {
  String? _open;

  @override
  Widget build(BuildContext context) {
    final counts = ref.watch(tableProvider('stockCounts')).value;
    final items = ref.watch(tableProvider('countItems')).value ?? const [];
    final d = ref.watch(pharmacyProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (counts == null || d == null) return const PageSkeleton();
    final here = counts.where((c) => (c['branchId'] ?? 'main') == d.branch).toList();
    final count = here.where((c) => c['id'] == _open).firstOrNull;
    if (count != null) return _CountSheet(count: count, onBack: () => setState(() => _open = null));
    final open = here.where((c) => c['status'] == 'open').toList();
    final done = here.where((c) => c['status'] != 'open').toList()..sort((a, b) => '${b['postedAt'] ?? b['date']}'.compareTo('${a['postedAt'] ?? a['date']}'));
    final n = <String, int>{};
    for (final i in items) {
      n['${i['countId']}'] = (n['${i['countId']}'] ?? 0) + 1;
    }
    final st = d.settings, costs = seesCosts(can);
    final branch = (ref.watch(tableProvider('branches')).value ?? const []).where((b) => b['id'] == d.branch).firstOrNull;
    return PageFrame(
      title: 'Stock Count',
      subtitle: '${branch?['name'] ?? 'Main branch'} · posting a count corrects the stock',
      actions: [
        if (done.isNotEmpty)
          ExportButtons(name: 'stock-counts', settings: st, title: 'Stock counts', subtitle: '${done.length} finished', csv: () => [
            for (final (c, x) in done.map((c) => (c, _summaryOf(c))))
              {'count': c['name'], 'status': c['status'] == 'posted' ? 'Posted' : 'Cancelled', 'posted': dayOf('${c['postedAt'] ?? ''}'), 'by': c['postedBy'] ?? '', 'counted': x?.counted ?? '',
                'matched': x?.matched ?? '', 'short': x?.short ?? '', 'extra': x?.over ?? '', if (costs) 'netValue': x?.net ?? ''},
          ], pdf: () => [
            PdfTable(head: ['Count', 'Status', 'Posted', 'Counted', 'Matched', 'Short', 'Extra', if (costs) 'Net value'], numeric: const [3, 4, 5, 6, 7], body: [
              for (final (c, x) in done.map((c) => (c, _summaryOf(c))))
                ['${c['name']}', c['status'] == 'posted' ? 'Posted' : 'Cancelled', showDate(c['postedAt']), '${x?.counted ?? '—'}', '${x?.matched ?? '—'}', '${x?.short ?? '—'}', '${x?.over ?? '—'}', if (costs) x == null ? '—' : st.money(x.net)],
            ]),
          ]),
        if (can.contains('stock.count') || can.contains('stock.adjust'))
          FilledButton.icon(onPressed: () async {
            final id = await showAppDialog<String>(context: context, builder: (_) => const _NewCount());
            if (id != null) setState(() => _open = id);
          }, icon: const Icon(Icons.add), label: const Text('New stock count')),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const PageTip(id: 'stock-count', title: 'How a count works',
            text: '1. Start a count: the whole pharmacy, one shelf, a formulation, or a quick spot check.\n2. Count and scan what is on the shelf. Several people can count at once.\n3. Review the shortages and extras, then post to make stock match.'),
        MiniCountCard(onOpen: (id) => setState(() => _open = id)),
        const SizedBox(height: 12),
        Text('In progress', style: Theme.of(context).textTheme.titleMedium),
        if (open.isEmpty) const Padding(padding: EdgeInsets.all(12), child: Text('No count in progress. Start one with “New stock count”.')),
        for (final c in open)
          Card(
            child: ListTile(
              title: Text('${c['name']}${c['blind'] == true ? ' · blind' : ''}'),
              subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${c['scopeLabel'] ?? ''} · started by ${c['startedBy'] ?? ''} ${showDateTime(c['startedAt'])}'),
                const SizedBox(height: 4),
                LinearProgressIndicator(value: ((c['productIds'] as List?)?.length ?? 0) == 0 ? 0 : ((n['${c['id']}'] ?? 0) / (c['productIds'] as List).length).clamp(0, 1).toDouble()),
                Text('${n['${c['id']}'] ?? 0} of ${(c['productIds'] as List?)?.length ?? 0} counted'),
              ]),
              trailing: FilledButton.tonal(onPressed: () => setState(() => _open = c['id'] as String), child: const Text('Continue')),
            ),
          ),
        const SizedBox(height: 12),
        Text('History', style: Theme.of(context).textTheme.titleMedium),
        if (done.isEmpty) const Padding(padding: EdgeInsets.all(12), child: Text('No finished counts yet. A stock count you post shows here with what was found over or short.')),
        for (final c in done)
          () {
            final s = _summaryOf(c);
            return SwipeOpen(left: ('View', () => setState(() => _open = c['id'] as String)), child: ListTile(
              title: Text('${c['name']} · ${c['status'] == 'posted' ? 'Posted' : 'Cancelled'}'),
              subtitle: Text([
                '${c['scopeLabel'] ?? ''}',
                if (c['postedAt'] != null) '${showDate(c['postedAt'])} by ${c['postedBy'] ?? ''}',
                if (s != null) '${s.counted} counted · ${s.matched} matched · ${s.short} short · ${s.over} extra',
              ].join(' · ')),
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                if (s != null && costs) Text(st.money(s.net), style: TextStyle(fontWeight: FontWeight.w700, color: s.net < 0 ? Theme.of(context).colorScheme.error : s.net > 0 ? context.tones.ok : null)),
                TextButton(onPressed: () => setState(() => _open = c['id'] as String), child: const Text('View')),
              ]),
            ));
          }(),
      ]),
    );
  }
}

CountSummary? _summaryOf(Rec c) => c['summary'] is Map ? CountSummary.fromJson((c['summary'] as Map).cast<String, Object?>()) : null;

/// Today's mini count (src/components/MiniCount.tsx): about ten medicines, fast sellers and costly stock first
class MiniCountCard extends ConsumerStatefulWidget {
  const MiniCountCard({super.key, required this.onOpen});
  final ValueChanged<String> onOpen;
  @override
  ConsumerState<MiniCountCard> createState() => _MiniCountCardState();
}

class _MiniCountCardState extends ConsumerState<MiniCountCard> {
  bool _busy = false;

  Future<void> _start(PharmacyData d) async {
    setState(() => _busy = true);
    try {
      final id = await startMini(ref.read(recordStoreProvider), d, user: await whoIsHere(ref));
      if (!mounted) return;
      id == null ? say(context, 'Nothing in stock to count here') : widget.onOpen(id);
    } catch (e) {
      if (mounted) say(context, 'Not started: $e', error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, can = ref.watch(permissionsProvider).value ?? const <String>{};
    final size = d == null ? 0 : miniSize(d.settings.raw);
    if (d == null || size == 0 || !(can.contains('stock.count') || can.contains('stock.adjust')) || !d.products.any((p) => d.stockOf(p.id) > 0)) return const SizedBox.shrink();
    final id = miniId(d.branch, today()), rec = (ref.watch(tableProvider('stockCounts')).value ?? const []).where((c) => c['id'] == id).firstOrNull;
    final total = (rec?['productIds'] as List?)?.length ?? size, counted = (ref.watch(tableProvider('countItems')).value ?? const []).where((i) => i['countId'] == id).length;
    final done = rec != null && (rec['status'] != 'open' || counted >= total);
    String meds(int n) => '$n medicine${n == 1 ? '' : 's'}';
    void go() => _start(d);
    return Card(
      key: const Key('mini-count'),
      child: ListTile(
        leading: Icon(done ? Icons.check_circle_outline : Icons.assignment_turned_in_outlined, color: done ? context.tones.ok : null),
        title: const Text("Today's mini count", style: TextStyle(fontWeight: FontWeight.w700)),
        subtitle: Text(done
            ? (rec['status'] == 'open' ? 'All counted. Open it to review and post.' : 'Done for today.')
            : rec != null ? '$counted of ${meds(total)} counted' : '${meds(size)} to check: fast sellers and costly ones first, a few minutes a day'),
        trailing: done
            ? TextButton(key: const Key('mini-go'), onPressed: _busy ? null : go, child: const Text('Open'))
            : FilledButton(key: const Key('mini-go'), onPressed: _busy ? null : go, child: Text(rec != null ? 'Continue' : 'Start')),
      ),
    );
  }
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
String _dayName(DateTime d) => '${d.day} ${_months[d.month - 1]} ${d.year}';

class _NewCount extends ConsumerStatefulWidget {
  const _NewCount();
  @override
  ConsumerState<_NewCount> createState() => _NewCountState();
}

class _NewCountState extends ConsumerState<_NewCount> {
  final _name = TextEditingController(text: 'Stock count ${_dayName(DateTime.now())}');
  CountScope _scope = CountScope.all;
  String _shelf = '', _form = '';
  int _size = 20;
  bool _blind = true;

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const SizedBox();
    final stocked = d.products.where((p) => d.stockOf(p.id) != 0).toList();
    final shelves = ({for (final p in stocked) shelfOf(p)}..remove('')).toList()..sort();
    final forms = ({for (final p in stocked) p.form}..remove('')).toList()..sort();
    if (_shelf.isEmpty && shelves.isNotEmpty) _shelf = shelves.first;
    if (_form.isEmpty && forms.isNotEmpty) _form = forms.first;
    final warn = d.settings.expiryWarnDays.round();
    final pick = countScope(_scope, stocked, d.stock.batchesOf, shelf: _shelf, form: _form, size: _size, warn: warn);
    final value = pick.list.fold<double>(0, (a, p) => a + d.stock.batchesOf(p.id).fold<double>(0, (x, b) => x + (b.qty > 0 ? b.qty : 0) * (b.cost != 0 ? b.cost : p.cost)));
    Widget opt(CountScope k, String title, String sub, [Widget? extra]) => RadioListTile<CountScope>(
          value: k,
          title: Text(title),
          subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(sub), if (_scope == k && extra != null) extra]),
        );
    Widget sizeBox() => SizedBox(width: 120, child: TextFormField(initialValue: '$_size', keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'How many', isDense: true),
        onChanged: (v) => setState(() => _size = int.tryParse(v) ?? 20)));
    return AlertDialog(
      title: const Text('New stock count'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: _name, decoration: const InputDecoration(labelText: 'Name')),
          RadioGroup<CountScope>(groupValue: _scope, onChanged: (v) => setState(() => _scope = v!), child: Column(children: [
          opt(CountScope.all, 'Full stock take', '${stocked.length} medicines in stock here, in shelf order'),
          opt(CountScope.shelf, 'One shelf / location', shelves.isEmpty ? 'Set shelves in Quick Edit to use this' : '${shelves.length} shelves set on medicines',
              shelves.isEmpty ? null : DropdownButton<String>(value: _shelf, items: [for (final x in shelves) DropdownMenuItem(value: x, child: Text(x))], onChanged: (v) => setState(() => _shelf = v!))),
          opt(CountScope.form, 'One formulation', 'e.g. all syrups or all injectables',
              forms.isEmpty ? null : DropdownButton<String>(value: _form, items: [for (final x in forms) DropdownMenuItem(value: x, child: Text(x))], onChanged: (v) => setState(() => _form = v!))),
          opt(CountScope.expiring, 'Expiring stock', 'Batches expiring within $warn days or expired'),
          opt(CountScope.value, 'Highest value items', 'Count the expensive items more often', sizeBox()),
          opt(CountScope.random, 'Random spot check', 'A quick daily check of a few items', sizeBox()),
          opt(CountScope.empty, 'Scan as you go', 'Start with an empty list; every item you scan or search is added'),
          ])),
          CheckboxListTile(value: _blind, onChanged: (v) => setState(() => _blind = v ?? false),
              title: const Text('Blind count: hide the system quantities while counting (gives honest counts; differences show at review)')),
          Text(_scope == CountScope.empty ? 'Items are added as you count them.' : '${pick.list.length} items${seesCosts(ref.watch(permissionsProvider).value ?? const {}) ? ' · ${d.settings.money(value)} at cost' : ''}', style: Theme.of(context).textTheme.bodySmall),
        ])),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton.icon(
          onPressed: () async {
            try {
              final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
              final rec = await startCount(ref.read(recordStoreProvider), name: _name.text, scope: _scope, label: pick.label, productIds: [for (final p in pick.list) p.id],
                  user: user, blind: _blind, branchId: d.branch);
              if (context.mounted) Navigator.pop(context, rec['id'] as String);
            } on CountProblem catch (e) {
              if (context.mounted) say(context, e.message, error: true);
            }
          },
          icon: const Icon(Icons.fact_check_outlined),
          label: const Text('Start counting'),
        ),
      ],
    );
  }
}

class _CountSheet extends ConsumerStatefulWidget {
  const _CountSheet({required this.count, required this.onBack});
  final Map<String, Object?> count;
  final VoidCallback onBack;
  @override
  ConsumerState<_CountSheet> createState() => _CountSheetState();
}

class _CountSheetState extends ConsumerState<_CountSheet> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode();
  String _q = '', _shelf = '';
  final _folded = <String>{};
  /// the medicine whose box takes the cursor next (scanned or searched)
  String? _want;
  late String _tab = widget.count['status'] == 'open' ? 'todo' : 'diff';
  bool _reveal = false;
  int _limit = 150;

  Future<String> _by() async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

  Product? _byCode(PharmacyData d, String code) => d.byBarcode[code] ?? switch (parseGs1(code)) { null => null, final g => d.byGtin(g.gtin) };

  /// A medicine of the count (put on its list when it isn't yet), shown by itself to type its quantity.
  Future<void> _openOn(Product p) async {
    await addToCount(ref.read(recordStoreProvider), widget.count, p.id);
    if (!mounted) return;
    setState(() {
      _tab = 'all';
      _q = p.name;
      _search.text = p.name;
      _want = p.id;
    });
  }

  /// A scanner's code read while no box has the cursor: finds the medicine, as in the search box.
  Future<void> _onScan(String code) async {
    final d = ref.read(pharmacyProvider).value;
    if (d == null || widget.count['status'] != 'open') return;
    final p = _byCode(d, code);
    if (p == null) return say(context, 'No medicine has the barcode $code', error: true);
    await _openOn(p);
  }

  /// Scan & count: one more pack, on what is saved and in stock at this moment
  Future<Scanned> _tally(String code) async {
    final d = await ref.read(pharmacyProvider.future), store = ref.read(recordStoreProvider), id = '${widget.count['id']}';
    final p = _byCode(d, code);
    if (p == null) return Scanned.none(code);
    await addToCount(store, widget.count, p.id);
    final cur = await store.get('countItems', countItemId(id, p.id));
    return Scanned(await tallyOne(store, count: widget.count, p: p, batches: d.stock.batchesOf(p.id), item: cur == null ? null : CountItem.fromRecord(cur), by: await _by(), branchId: d.branch));
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false, // Back goes to the list of counts
        onPopInvokedWithResult: (popped, _) => popped ? null : widget.onBack(),
        child: ScanCatcher(onScan: _onScan, child: _page(context)),
      );

  Widget _page(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    final rows = ref.watch(tableProvider('countItems')).value ?? const [];
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null) return const PageSkeleton();
    final count = widget.count;
    final st = d.settings;
    final readOnly = count['status'] != 'open';
    final blind = count['blind'] == true && !_reveal && !readOnly;
    final items = [for (final r in rows.where((r) => r['countId'] == count['id'])) CountItem.fromRecord(r)];
    final itemBy = {for (final i in items) i.productId: i};
    final listed = ((count['productIds'] as List?) ?? const []).cast<String>();
    final ids = [...listed, ...items.map((i) => i.productId).where((id) => !listed.contains(id))];
    final all = [for (final id in ids) ?d.byId[id]];
    final shelves = ({for (final p in all) shelfOf(p)}..remove('')).toList()..sort();
    final live = readOnly ? null : ref.watch(countLiveProvider('${count['id']}')).value, costs = seesCosts(can);
    // the system quantity would tell the counters what to find: not in a blind count's file until it is posted
    final blindFile = count['blind'] == true && !readOnly;
    final sum = summarise(listed.length, items, d.byId, live);
    bool hasDiff(Product p) => lineDiffs(itemBy[p.id], p, live).any((l) => l.diff != 0);
    final ql = _q.trim().toLowerCase();
    final shown = all.where((p) => (_shelf.isEmpty || shelfOf(p) == _shelf) && (ql.isEmpty || '${p.name} ${p.generic} ${p.barcode}'.toLowerCase().contains(ql)) &&
        (_tab == 'all' || (_tab == 'todo' ? !itemBy.containsKey(p.id) : _tab == 'done' ? itemBy.containsKey(p.id) : itemBy.containsKey(p.id) && hasDiff(p)))).toList();
    final outside = !readOnly && ql.length > 1 ? searchProducts(d.products, _q, stockOf: (p) => d.stockOf(p.id)).where((p) => !ids.contains(p.id)).take(6).toList() : const <Product>[];
    final pct = all.isEmpty ? 0 : (items.length / all.length * 100).round();
    final order = medicineOrderOf(ref);

    final phone = MediaQuery.sizeOf(context).width < 600, mayReveal = count['blind'] == true && !readOnly && can.contains('stock.adjust');
    Future<void> cancel() async {
      if (!await confirmAction(context, 'Cancel this count?', 'Nothing is changed in stock. The counts entered so far are kept in the history.', 'Cancel count')) return;
      await cancelCount(ref.read(recordStoreProvider), count, sum, user: await _by(), branchId: d.branch);
      widget.onBack();
    }

    final summary = Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Text('${items.length} of ${all.length} counted ($pct%)', style: const TextStyle(fontWeight: FontWeight.w700))),
                Flexible(child: Text(blind ? '${sum.matched} match' : '${sum.matched} match · ${sum.short} short${costs ? ' (${st.money(sum.shortValue)})' : ''} · ${sum.over} extra${costs ? ' (${st.money(sum.overValue)})' : ''}', textAlign: TextAlign.end)),
              ]),
              const SizedBox(height: 6),
              LinearProgressIndicator(value: pct / 100),
            ]),
          ),
        );
    final tabRow = Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          ...() {
            final tabs = [
              ('todo', 'To count (${all.length - items.length})'),
              ('done', 'Counted (${items.length})'),
              if (!blind) ('diff', 'Differences (${sum.short + sum.over})'),
              ('all', 'All'),
            ];
            final chosen = _tab == 'diff' && blind ? 'todo' : _tab;
            void choose(String v) => setState(() {
                  _tab = v;
                  _limit = 150;
                });
            // chips on a phone: they go on a second line when there is no room, so none is ever cut off
            return MediaQuery.sizeOf(context).width < 600
                ? [for (final (v, label) in tabs) ChoiceChip(label: Text(label), showCheckmark: false, selected: chosen == v, onSelected: (_) => choose(v))]
                : [
                    SegmentedButton<String>(
                      segments: [for (final (v, label) in tabs) ButtonSegment(value: v, label: Text(label))],
                      selected: {chosen},
                      onSelectionChanged: (v) => choose(v.first),
                    ),
                  ];
          }(),
          const MedicineOrderMenu(),
          if (shelves.length > 1)
            DropdownButton<String>(value: _shelf, items: [const DropdownMenuItem(value: '', child: Text('All shelves')), for (final x in shelves) DropdownMenuItem(value: x, child: Text(x))],
                onChanged: (v) => setState(() => _shelf = v ?? '')),
        ]);
    // a phone is short: the figures and the tabs scroll away with the list, and only the search box stays
    final lead = phone ? [summary, const SizedBox(height: 6), tabRow, const SizedBox(height: 6)] : const <Widget>[];
    return PageFrame(
      title: '${count['name']}',
      subtitle: '${count['scopeLabel'] ?? ''} · ${readOnly ? (count['status'] == 'posted' ? 'posted by ${count['postedBy']} ${showDateTime(count['postedAt'])}' : 'cancelled') : 'started by ${count['startedBy']}'}',
      actions: [
        phone
            ? IconButton(tooltip: 'All counts', onPressed: widget.onBack, icon: const Icon(Icons.arrow_back))
            : TextButton.icon(onPressed: widget.onBack, icon: const Icon(Icons.arrow_back), label: const Text('All counts')),
        if (mayReveal && !phone)
          OutlinedButton.icon(onPressed: () => setState(() => _reveal = !_reveal), icon: Icon(_reveal ? Icons.visibility_off : Icons.visibility), label: Text(_reveal ? 'Hide system qty' : 'Show system qty')),
        ExportButtons(
          name: _file(count['name']),
          settings: st,
          title: '${count['name']}',
          subtitle: '${count['scopeLabel'] ?? ''} · ${all.length} items',
          csv: () => [
            for (final p in all)
              if (itemBy[p.id] == null)
                {'medicine': p.name, 'shelf': shelfOf(p), 'batch': '', 'expiry': '', if (!blindFile) 'system': d.stockOf(p.id), 'counted': '', if (!blindFile) 'difference': '', if (!blindFile && costs) 'value': '', 'countedBy': ''}
              else
                for (final x in lineDiffs(itemBy[p.id], p, live))
                  {'medicine': p.name, 'shelf': shelfOf(p), 'batch': x.l.batch, 'expiry': x.l.expiry, if (!blindFile) 'system': x.l.sys, 'counted': x.l.qty, if (!blindFile) 'difference': x.diff, if (!blindFile && costs) 'value': x.value, 'countedBy': itemBy[p.id]!.by},
          ],
          pdf: () => [
            PdfTable(heading: '${count['name']} – count sheet', head: ['Medicine', 'Shelf', 'Batch', 'Expiry', if (count['blind'] != true) 'System', 'Counted'], body: [
              for (final p in all)
                for (final (n, b) in <BatchStock?>[...d.stock.batchesOf(p.id).where((b) => b.qty != 0)].ifEmptyNull.indexed)
                  [n == 0 ? p.name : '', n == 0 ? shelfOf(p) : '', b?.batch ?? '', b?.expiry ?? '', if (count['blind'] != true) formatQty(b?.qty ?? 0), ''],
            ]),
          ],
        ),
        if (!readOnly && phone)
          PopupMenuButton<String>(
            key: const Key('count-more'),
            onSelected: (v) => v == 'cancel' ? cancel() : setState(() => _reveal = !_reveal),
            itemBuilder: (_) => [
              if (mayReveal) PopupMenuItem(value: 'reveal', child: Text(_reveal ? 'Hide system qty' : 'Show system qty')),
              const PopupMenuItem(value: 'cancel', child: Text('Cancel this count')),
            ],
          ),
        if (!readOnly && !phone) OutlinedButton.icon(onPressed: cancel, icon: const Icon(Icons.block), label: const Text('Cancel')),
        if (!readOnly)
          FilledButton.icon(
              style: phone ? const ButtonStyle(padding: WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 10))) : null, // beside the icons, not under them
              onPressed: items.isEmpty ? null : () => _review(count), icon: const Icon(Icons.fact_check_outlined), label: const Text('Review & post')),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (!phone) summary,
        if (!readOnly)
          Row(children: [
            Expanded(
              child: TextField(
                key: const Key('count-search'),
                controller: _search,
                focusNode: _searchFocus,
                autofocus: true,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.qr_code_scanner), hintText: 'Scan a barcode or type a medicine name, then Enter'),
                onChanged: (v) => setState(() => _q = v),
                onSubmitted: (_) async {
                  if (ql.isEmpty) return;
                  final code = d.byBarcode.entries.where((e) => e.key.toLowerCase() == ql).firstOrNull?.value ?? (shown.length == 1 ? shown.first : shown.isEmpty ? outside.firstOrNull : null);
                  if (code != null) await _openOn(code);
                },
              ),
            ),
            if (canScan) ...[
              IconButton(tooltip: 'Scan to find an item', icon: const Icon(Icons.photo_camera_outlined), onPressed: () => scanWithCamera(context, title: 'Scan to find an item', once: true, onCode: (code) async {
                final p = _byCode(await ref.read(pharmacyProvider.future), code);
                if (p == null) return Scanned.none(code);
                await _openOn(p);
                return Scanned(p.name);
              })),
              OutlinedButton.icon(onPressed: () => scanWithCamera(context, title: 'Scan & count: each scan counts one pack', onCode: _tally,
                  note: 'Each pack goes on its earliest-expiry batch; set other batches on the item’s card.'), icon: const Icon(Icons.qr_code), label: const Text('Scan & count')),
            ],
          ]),
        if (outside.isNotEmpty)
          Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text("Not on this count's list. Tap to add and count it:", style: Theme.of(context).textTheme.bodySmall),
            for (final p in outside) ActionChip(avatar: const Icon(Icons.add_box_outlined, size: 16), label: Text(p.name), onPressed: () => _openOn(p)),
          ]),
        const SizedBox(height: 6),
        if (!phone) tabRow,
        const SizedBox(height: 6),
        Expanded(
          child: shown.isEmpty
              ? ListView(children: [...lead, EmptyState(_tab == 'todo' && all.isNotEmpty ? 'Everything here is counted 🎉 Review & post when ready.' : ql.isNotEmpty ? 'Nothing matches. Scan or type another name.' : 'Nothing here')])
              : Builder(builder: (_) {
                  final rows = groupedRows(shown.take(_limit), order, _folded);
                  final medicine = hued((_, i) {
                      if (i == rows.length) return TextButton(onPressed: () => setState(() => _limit += 150), child: Text('Show more (${shown.length - _limit} left)'));
                      final row = rows[i];
                      if (row is GroupHeading) {
                        return GroupHeadingTile(heading: row, onToggle: () => setState(() => _folded.contains(row.name) ? _folded.remove(row.name) : _folded.add(row.name)));
                      }
                      final p = (row as GroupedMedicine).p;
                      return _CountRow(key: ValueKey('row-${p.id}'), count: count, p: p, item: itemBy[p.id], live: live, blind: blind, readOnly: readOnly, warn: st.expiryWarnDays.round(), focus: _want == p.id,
                          onFocused: () => _want = null, toSearch: _searchFocus.requestFocus);
                  });
                  return ListView.builder(
                    itemCount: lead.length + rows.length + (shown.length > _limit ? 1 : 0),
                    itemBuilder: (c, at) => at < lead.length ? lead[at] : medicine(c, at - lead.length),
                  );
                }),
        ),
      ]),
    );
  }

  Future<void> _review(Rec count) async {
    // the latest sales and deliveries from the other devices first, so the differences are worked out on all of them
    ref.read(syncControllerProvider.notifier).pull();
    final done = await showAppDialog<bool>(context: context, builder: (_) => _Review(countId: '${count['id']}'));
    if (done == true && mounted) widget.onBack();
  }
}

/// The differences, kept up to date while it is open, and posting them: stock becomes what was counted. Closes with
/// true once the count is posted (here or on another device).
class _Review extends ConsumerStatefulWidget {
  const _Review({required this.countId});
  final String countId;
  @override
  ConsumerState<_Review> createState() => _ReviewState();
}

class _ReviewState extends ConsumerState<_Review> {
  bool _zero = false, _recounted = false, _busy = false;
  ApprovalBox? _approval;
  String? _problem;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final a = await managerApproval(ref, lossLimit((await ref.read(settingsProvider.future)).raw));
    if (mounted && a != null) setState(() => _approval = ApprovalBox(a));
  }

  @override
  void dispose() {
    _approval?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, live = ref.watch(countLiveProvider(widget.countId)).value;
    final count = (ref.watch(tableProvider('stockCounts')).value ?? const []).where((c) => c['id'] == widget.countId).firstOrNull;
    final records = ref.watch(tableProvider('countItems')).value;
    if (d == null || live == null || count == null || records == null) return const AlertDialog(content: SizedBox(height: 120, child: Center(child: CircularProgressIndicator())));
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, st = d.settings, t = Theme.of(context), costs = seesCosts(can);
    final items = [for (final r in records.where((r) => r['countId'] == widget.countId)) CountItem.fromRecord(r)];
    final listed = ((count['productIds'] as List?) ?? const []).cast<String>();
    final all = [for (final id in {...listed, ...items.map((i) => i.productId)}) ?d.byId[id]];
    final sum = summarise(listed.length, items, d.byId, live), diffs = differences(items, d.byId, live);
    final couldZero = zeroable(all, items, d.stock.batchesOf), zero = _zero ? couldZero : const <({Product p, BatchStock b})>[];
    final counted = {for (final i in items) i.productId}, left = all.where((p) => !counted.contains(p.id)).length;
    final limit = lossLimit(st.raw), allowed = can.contains('stock.adjust');
    bool isBig(DiffRow r) => limit > 0 && r.value.abs() > limit;
    final big = diffs.where(isBig).length;
    final loss = diffs.fold<double>(0, (a, r) => r.value < 0 ? a - r.value : a) + zeroCost(zero), ap = _approval != null && loss > limit ? _approval : null;

    Future<void> post() async {
      if (big > 0 && !_recounted) return setState(() => _problem = 'Recount the $big line${big == 1 ? '' : 's'} over ${st.money(limit)} first, then tick that you did');
      setState(() {
        _busy = true;
        _problem = null;
      });
      try {
        final by = await ap?.check();
        if (ap != null && by == null || !context.mounted) return;
        if (!await confirmAction(context, 'Post this stock count?',
            '${diffs.length} batch quantities${zero.isNotEmpty ? ' and ${zero.length} uncounted batches (set to 0)' : ''} will be corrected so RxPOS matches what was counted.${costs ? ' Net change ${st.money(sum.net - zeroCost(zero))} at cost.' : ''}',
            'Post count')) {
          return;
        }
        final posted = await postCount(ref.read(recordStoreProvider), count: count, diffs: diffs, sum: sum, zero: zero, settings: st, user: await whoIsHere(ref), branchId: d.branch, approvedBy: by, recounted: big);
        if (!context.mounted) return;
        say(context, posted == null ? 'This count was already posted or cancelled; nothing was changed' : 'Stock count posted: stock now matches what was counted', error: posted == null);
        Navigator.pop(context, true);
      } catch (e) {
        if (mounted) setState(() => _problem = 'The count was NOT posted; stock is unchanged. $e');
      } finally {
        if (mounted) setState(() => _busy = false);
      }
    }

    String money(double v) => costs ? st.money(v) : '';
    final head = ['Medicine', 'Batch', 'Expiry', 'System', 'Counted', 'Difference', if (costs) 'Value', 'By'];
    Widget warn(List<Widget> children) => Container(
          margin: const EdgeInsets.only(top: 10),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: context.tones.warnSoft, borderRadius: BorderRadius.circular(8)),
          child: Material(type: MaterialType.transparency, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)),
        );
    Widget tick(String key, String text, bool value, ValueChanged<bool> on) => CheckboxListTile(
        key: Key(key), contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: value, onChanged: (v) => on(v == true), title: Text(text, style: t.textTheme.bodyMedium));
    return AlertDialog(
      title: Text('Review: ${count['name']}'),
      content: SizedBox(
        width: 640,
        child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Text.rich(TextSpan(children: [
            TextSpan(text: '${sum.counted} of ${all.length} counted, ${sum.matched} match'),
            TextSpan(text: '\n${sum.short} short ${money(sum.shortValue)}'.trimRight(), style: TextStyle(color: t.colorScheme.error, fontWeight: FontWeight.w700)),
            TextSpan(text: '   ${sum.over} extra ${money(sum.overValue)}'.trimRight(), style: TextStyle(color: context.tones.ok, fontWeight: FontWeight.w700)),
          ]), key: const Key('review-sum'), style: t.textTheme.bodyLarge),
          const SizedBox(height: 10),
          Text('Differences to post', style: t.textTheme.titleSmall),
          if (diffs.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('Everything counted matches the system 🎉')),
          for (final r in diffs)
            Container(
              key: Key('diff-${r.p.id}-${r.l.key}'),
              padding: const EdgeInsets.symmetric(vertical: 6),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: t.dividerColor))),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(r.p.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text('Batch ${r.l.batch.isEmpty ? '—' : r.l.batch}${r.l.found ? ' (found)' : ''}${r.l.expiry.isEmpty ? '' : ', expires ${showDate(r.l.expiry)}'}\nSystem ${formatQty(r.l.sys)}, counted ${formatQty(r.l.qty)} by ${r.by}', style: t.textTheme.bodySmall),
                  if (isBig(r)) Text('Recount', style: t.textTheme.labelMedium?.copyWith(color: context.tones.warn, fontWeight: FontWeight.w700)),
                ])),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text('${r.diff > 0 ? '+' : ''}${formatQty(r.diff)}', style: TextStyle(fontWeight: FontWeight.w700, color: r.diff < 0 ? t.colorScheme.error : context.tones.ok)),
                  if (costs) Text(st.money(r.value), style: t.textTheme.bodySmall),
                ]),
              ]),
            ),
          if (left > 0)
            warn([
              Text('$left item${left > 1 ? 's were' : ' was'} not counted. They stay as they are'),
              tick('zero-uncounted', '…unless you tick this: not found on the shelf, set them to 0${costs ? ' (${st.money(zeroCost(couldZero))} at cost)' : ''}', _zero, (v) => setState(() => _zero = v)),
            ]),
          if (big > 0 && allowed)
            warn([
              Text('$big line${big == 1 ? ' is' : 's are'} over ${st.money(limit)} each (marked Recount, biggest losses first). A slip of the hand or a box counted as a tablet looks like this.'),
              tick('recounted', 'I had ${big == 1 ? 'it' : 'them'} counted again and the figures are right', _recounted, (v) => setState(() {
                _recounted = v;
                _problem = null;
              })),
            ]),
          if (allowed && ap != null)
            Padding(padding: const EdgeInsets.only(top: 12), child: ApprovalFields(box: ap, legend: 'A manager must approve a count that takes off more than ${st.money(limit)} (this one: ${st.money(loss)})', onChanged: () => setState(() {}))),
          if (!allowed) Padding(padding: const EdgeInsets.only(top: 12), child: Text('A manager or pharmacist with “Stock counts, adjustments” permission posts the count.', style: TextStyle(color: context.tones.warn))),
          if (_problem != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_problem!, key: const Key('review-problem'), style: TextStyle(color: t.colorScheme.error))),
          Align(
            alignment: Alignment.centerLeft,
            child: ExportButtons(name: '${_file(count['name'])}-differences', settings: st, title: '${count['name']} – differences',
                subtitle: '${sum.counted} counted · ${sum.short} short${costs ? ' (${st.money(sum.shortValue)})' : ''} · ${sum.over} extra${costs ? ' (${st.money(sum.overValue)})' : ''}',
                csv: () => [
                  for (final r in diffs) {'medicine': r.p.name, 'batch': r.l.batch, 'expiry': r.l.expiry, 'system': r.l.sys, 'counted': r.l.qty, 'difference': r.diff, if (costs) 'value': r.value, 'by': r.by},
                ],
                pdf: () => [
                  PdfTable(head: head, numeric: [3, 4, 5, if (costs) 6], body: [
                    for (final r in diffs)
                      [r.p.name, r.l.batch, showDate(r.l.expiry), formatQty(r.l.sys), formatQty(r.l.qty), formatQty(r.diff), if (costs) st.money(r.value), r.by],
                  ]),
                ]),
          ),
        ])),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Keep counting')),
        if (allowed) FilledButton(key: const Key('post-count'), onPressed: _busy || ap?.nobody == true || count['status'] != 'open' ? null : post, child: const Text('Post count')),
      ],
    );
  }
}

/// One medicine on the count: a box per batch (blank = not counted), ± steppers, "Matches system", a batch found on
/// the shelf, clear the count.
class _CountRow extends ConsumerStatefulWidget {
  const _CountRow({super.key, required this.count, required this.p, required this.item, required this.live, required this.blind, required this.readOnly, required this.warn, required this.focus, required this.onFocused, required this.toSearch});
  final Map<String, Object?> count;
  final Product p;
  final CountItem? item;
  final CountLive? live;
  /// [focus]: its first box takes the cursor as it is drawn
  final bool blind, readOnly, focus;
  final int warn;
  final VoidCallback onFocused, toSearch;
  @override
  ConsumerState<_CountRow> createState() => _CountRowState();
}

class _CountRowState extends ConsumerState<_CountRow> {
  final _ctl = <String, TextEditingController>{};
  final _focus = <String, _CountBox>{};
  bool _adding = false;
  final _fb = TextEditingController(), _fq = TextEditingController();
  String _fe = '';

  @override
  void didUpdateWidget(_CountRow old) {
    super.didUpdateWidget(old);
    // counted again here, by a scan or on another device: what is saved is shown
    if (old.item?.at == widget.item?.at) return;
    for (final MapEntry(:key, value: c) in _ctl.entries) {
      final l = widget.item?.lines.where((l) => (l.batchId ?? l.key) == key).firstOrNull, text = l == null || l.skipped ? '' : formatQty(l.qty);
      if (c.text != text) c.text = text;
    }
  }

  @override
  void dispose() {
    for (final c in [..._ctl.values, _fb, _fq]) {
      c.dispose();
    }
    for (final f in _focus.values) {
      f.dispose();
    }
    super.dispose();
  }

  /// Enter: save, and on to the next box down the page (the search box after the last)
  void _next(String key) {
    final here = _focus[key]!, boxes = here.enclosingScope?.traversalDescendants.whereType<_CountBox>().toList() ?? const <_CountBox>[];
    final after = boxes.where((b) => b.rect.top > here.rect.top + 1).fold<_CountBox?>(null, (a, b) => a == null || b.rect.top < a.rect.top ? b : a);
    _commit();
    after == null ? widget.toSearch() : after.requestFocus();
  }

  Future<void> _commit({Map<String, String> patch = const {}, List<CountLine> extra = const []}) async {
    final d = await ref.read(pharmacyProvider.future);
    final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
    await saveCount(ref.read(recordStoreProvider), count: widget.count, product: widget.p, batches: d.stock.batchesOf(widget.p.id), item: widget.item,
        typed: {for (final e in _ctl.entries) e.key: e.value.text, ...patch}, extra: extra, by: user, branchId: d.branch);
  }

  /// What the figure is in packs, or a figure that looks typed in packs, with the units it probably means
  Widget? _packs(Product p, String key, double system) {
    final c = _ctl[key]!, n = double.tryParse(c.text.trim()), t = Theme.of(context).textTheme.bodySmall;
    if (n == null) return null;
    final slip = widget.blind ? null : packSlip(p, n, system), text = packText(p, n);
    if (slip == null) return text.isEmpty ? null : Align(alignment: Alignment.centerRight, child: Text('= $text', style: t));
    return Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
      Text('Counted by the ${slip.pack.name.toLowerCase()}? ${formatQty(n)} × ${formatQty(slip.pack.size)} = ${formatQty(slip.units)} ${_unit(p)}s (stock is counted in ${_unit(p)}s).', style: t?.copyWith(color: context.tones.warn)),
      TextButton(key: Key('use-$key'), onPressed: () {
        setState(() => c.text = formatQty(slip.units));
        _commit();
      }, child: Text('Use ${formatQty(slip.units)}')),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    if (d == null) return const SizedBox();
    final p = widget.p;
    final th = Theme.of(context);
    final rows = countRows(p, d.stock.batchesOf(p.id), widget.item);
    for (final r in rows) {
      _ctl.putIfAbsent(r.key, () => TextEditingController(text: r.saved == null || r.saved!.skipped ? '' : formatQty(r.saved!.qty)));
    }
    if (widget.focus && rows.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final f = _focus[rows.first.key];
        if (!mounted || f == null) return;
        widget.onFocused();
        f.requestFocus();
        _ctl[rows.first.key]!.selection = TextSelection(baseOffset: 0, extentOffset: _ctl[rows.first.key]!.text.length);
      });
    }
    final counted = widget.item != null;
    final diffs = lineDiffs(widget.item, p, widget.live);
    final diff = diffs.fold<double>(0, (a, l) => a + l.diff);
    final sys = rows.fold<double>(0, (a, r) => a + r.sysNow);
    final badge = !counted
        ? null
        : widget.blind
            ? const Chip(label: Text('Counted'), visualDensity: VisualDensity.compact)
            : diffs.every((l) => l.diff == 0)
                ? const Chip(label: Text('Matches'), visualDensity: VisualDensity.compact)
                : Chip(label: Text('${diff > 0 ? '+' : ''}${formatQty(diff)}'), backgroundColor: diff < 0 ? th.colorScheme.errorContainer : context.tones.warnSoft, visualDensity: VisualDensity.compact);
    return Card(
      color: counted ? (diffs.any((l) => l.diff != 0) && !widget.blind ? Colors.amber.withValues(alpha: .08) : Colors.green.withValues(alpha: .06)) : null,
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              Text([p.form, if (shelfOf(p).isNotEmpty) 'shelf ${shelfOf(p)}', p.barcode].where((x) => x.isNotEmpty).join(' · '), style: th.textTheme.bodySmall),
            ])),
            if (!widget.blind) Padding(padding: const EdgeInsets.only(right: 8), child: Text('System ${formatQty(sys)}')),
            ?badge,
          ]),
          for (final r in rows) ...[
            Row(children: [
              Expanded(
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: 'Batch ${r.batch.isEmpty ? '—' : r.batch}${r.saved?.found == true ? ' (found)' : ''}'),
                  if (r.expiry.isNotEmpty)
                    TextSpan(text: ' · exp ${showDate(r.expiry)}', style: TextStyle(color: daysUntil(r.expiry) < 0 ? th.colorScheme.error : daysUntil(r.expiry) <= widget.warn ? context.tones.warn : null)),
                  if (!widget.blind && rows.length > 1) TextSpan(text: ' · system ${formatQty(r.sysNow)}'),
                ]), style: th.textTheme.bodySmall),
              ),
              if (widget.readOnly)
                Text(r.saved == null ? '—' : formatQty(r.saved!.qty), style: const TextStyle(fontWeight: FontWeight.w700))
              else ...[
                IconButton(tooltip: 'One less', icon: const Icon(Icons.remove), onPressed: () {
                  final v = ((double.tryParse(_ctl[r.key]!.text) ?? 0) - 1).clamp(0, double.infinity).toDouble();
                  _ctl[r.key]!.text = formatQty(v);
                  _commit();
                }),
                SizedBox(
                  width: 92,
                  child: TextField(
                    key: Key('count-${p.id}-${r.key}'),
                    focusNode: _focus.putIfAbsent(r.key, _CountBox.new),
                    controller: _ctl[r.key],
                    keyboardType: TextInputType.number,
                    textAlign: TextAlign.center,
                    decoration: InputDecoration(hintText: '${_unit(p)}s', isDense: true),
                    onChanged: (_) => setState(() {}),
                    onEditingComplete: () => _next(r.key),
                    onTapOutside: (_) {
                      final saved = r.saved == null || r.saved!.skipped ? '' : formatQty(r.saved!.qty);
                      if (_ctl[r.key]!.text != saved) _commit();
                    },
                  ),
                ),
                IconButton(tooltip: 'One more', icon: const Icon(Icons.add), onPressed: () {
                  _ctl[r.key]!.text = formatQty((double.tryParse(_ctl[r.key]!.text) ?? 0) + 1);
                  _commit();
                }),
              ],
            ]),
            if (!widget.readOnly) ?_packs(p, r.key, r.sysNow),
          ],
          if (rows.isEmpty && !_adding) Text('No batch recorded here. If it is on the shelf, add the batch you find.', style: th.textTheme.bodySmall),
          if (!widget.readOnly)
            Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
              if (!widget.blind && rows.isNotEmpty)
                TextButton.icon(onPressed: () => _commit(patch: {for (final r in rows) r.key: formatQty(r.sysNow < 0 ? 0 : r.sysNow)}), icon: const Icon(Icons.check, size: 16), label: const Text('Matches system')),
              if (!_adding) TextButton.icon(onPressed: () => setState(() => _adding = true), icon: const Icon(Icons.add_box_outlined, size: 16), label: const Text('Found another batch')),
              if (counted) TextButton.icon(onPressed: () => clearCount(ref.read(recordStoreProvider), widget.count, p.id), icon: const Icon(Icons.delete_outline, size: 16), label: const Text('Clear count')),
              if (counted) Text('by ${widget.item!.by}', style: th.textTheme.bodySmall),
            ]),
          if (_adding)
            Row(children: [
              Expanded(child: TextField(controller: _fb, decoration: const InputDecoration(labelText: 'Batch no.', isDense: true))),
              const SizedBox(width: 6),
              Expanded(child: DateCell(key: Key('found-expiry-${p.id}'), label: 'Expiry', value: _fe, format: dateOrder, monthYear: true, tight: true, onChanged: (v) => _fe = v)),
              const SizedBox(width: 6),
              SizedBox(width: 80, child: TextField(controller: _fq, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Qty', isDense: true))),
              TextButton(onPressed: () async {
                if (DateCell.refuses(this.context)) return;
                try {
                  final l = foundBatch(batch: _fb.text, expiry: _fe, qty: double.tryParse(_fq.text) ?? 0, cost: p.cost);
                  await _commit(extra: [l]);
                  _fb.clear();
                  _fq.clear();
                  if (mounted) {
                    setState(() {
                      _adding = false;
                      _fe = '';
                    });
                  }
                } on CountProblem catch (e) {
                  if (context.mounted) say(context, e.message, error: true);
                }
              }, child: const Text('Add')),
              TextButton(onPressed: () => setState(() => _adding = false), child: const Text('Cancel')),
            ]),
        ]),
      ),
    );
  }
}

/// A box a counted quantity is typed in (Enter goes from one to the next)
class _CountBox extends FocusNode {}

extension on List<BatchStock?> {
  List<BatchStock?> get ifEmptyNull => isEmpty ? [null] : this;
}
