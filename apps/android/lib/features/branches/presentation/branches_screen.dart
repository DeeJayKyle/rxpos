import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'working_branch.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/branch_rules.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/kits.dart' show isKitRecord;
import '../../../core/rules/stock.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../domain/branch_board.dart';

final _salesVersion = StreamProvider.autoDispose<int>((ref) => ref.watch(recordStoreProvider).version('sales'));

/// The sales this page adds up: this month's and the last 14 days', and older ones refunded since
final _recentSales = FutureProvider.autoDispose<List<Rec>>((ref) async {
  final store = ref.watch(recordStoreProvider);
  await ref.watch(_salesVersion.future);
  final day = today(), back = dayBefore(day, 14), month = '${day.substring(0, 7)}-01';
  // a day earlier: the records are dated in UTC
  return store.salesTouchedFrom(dayBefore(back.compareTo(month) < 0 ? back : month, 1));
});

typedef _Stock = ({double value, double expired, int low, double coming});

/// All Branches (src/pages/Branches.tsx): every branch side by side, its opening hours, its own prices and alert levels.
/// Branches themselves are added and removed by the RxPOS owner.
class BranchesScreen extends ConsumerStatefulWidget {
  const BranchesScreen({super.key});
  @override
  ConsumerState<BranchesScreen> createState() => _BranchesScreenState();
}

class _BranchesScreenState extends ConsumerState<BranchesScreen> {
  String _span = 'today';

  Future<String> _by() async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

  Future<void> _togglePrices(bool on, String branch) async {
    final store = ref.read(recordStoreProvider), by = await _by(), rec = await store.settingsRecord();
    await store.update((d) {
      d.saveSettings({...rec, 'branchPrices': on});
      d.audit(by, 'Settings changed', 'Own prices at each branch: ${on ? 'on' : 'off'}', branch);
    });
    if (mounted) say(context, on ? 'Each branch can now have its own prices' : 'Every branch charges the usual prices again (branch prices are kept)');
  }

  Future<void> _hours(Rec b, PharmacySettings st) async {
    final h = hoursOf({'branchHours': st.raw['branchHours']}, '${b['id']}'), usual = '${st.raw['closingTime'] ?? ''}';
    final v = await showAppDialog<({String open, String close})>(context: context, builder: (_) => _HoursDialog('${b['name']}', h, usual));
    if (v == null) return;
    final store = ref.read(recordStoreProvider), by = await _by(), rec = await store.settingsRecord();
    await store.update((d) {
      d.saveSettings(withBranchHours(rec, '${b['id']}', v.open, v.close));
      d.audit(by, 'Branch hours changed', '${b['name']}: ${v.open.isEmpty && v.close.isEmpty ? 'cleared' : '${v.open.isEmpty ? '—' : v.open} to ${v.close.isEmpty ? '—' : v.close}'}', '${b['id']}');
    });
    if (mounted) say(context, 'Opening hours saved for ${b['name']}');
  }

  @override
  Widget build(BuildContext context) {
    final branches = ref.watch(tableProvider('branches')).value, d = ref.watch(pharmacyProvider).value, sales = ref.watch(_recentSales).value;
    final lots = ref.watch(batchesByProductProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (branches == null || d == null || sales == null || lots == null) return const PageSkeleton();
    final st = d.settings, day = today(), month = day.substring(0, 7), quiet = Theme.of(context).textTheme.bodySmall;
    final db = {'sales': sales, for (final t in ['payments', 'expenses', 'cashMoves', 'shifts']) t: ref.watch(tableProvider(t)).value ?? const <Rec>[]};
    final transfers = ref.watch(tableProvider('transfers')).value ?? const <Rec>[];
    final own = d.products.where((p) => !p.isCatalog).toList();
    _Stock stockOf(String id) {
      final view = StockView(products: const [], batches: const [], index: d.stock.index, branch: id, productsById: d.byId, batchesByProduct: lots);
      final value = stockValue(d.products.where((p) => view.stockOf(p.id) > 0), view.batchesOf);
      // this branch's own alert level, and only medicines it has stocked
      final low = own.where((p) => (d.stock.index.stocked(id, p.id) || branchReorderOf(p.raw, id) != null) && view.stockOf(p.id) <= reorderAt(p.raw, id)).length;
      final coming = transfers.where((t) => t['toId'] == id && t['status'] == 'In transit').expand((t) => recs(t['items'] ?? t['lines'])).fold<double>(0, (a, l) {
        final cost = num0(l['cost']);
        return a + num0(l['qty']) * (cost != 0 ? cost : d.byId['${l['productId'] ?? l['id']}']?.cost ?? 0);
      });
      return (value: value.value, expired: value.expired, low: low, coming: coming);
    }

    final stock = {for (final b in branches) '${b['id']}': stockOf('${b['id']}')};
    double sum(double Function(_Stock) of) => stock.values.fold(0, (a, s) => a + of(s));
    ({double today, int count, double month}) sold(String id) {
      final here = sales.where((s) => s['status'] != 'refunded' && (truthy(s['branchId']) ? s['branchId'] : 'main') == id);
      final todays = here.where((s) => dayOf('${s['date']}') == day);
      return (today: todays.fold(0, (a, s) => a + num0(s['total'])), count: todays.length, month: here.where((s) => dayOf('${s['date']}').startsWith(month)).fold(0, (a, s) => a + num0(s['total'])));
    }

    final monthly = branches.fold<double>(0, (a, b) => a + sold('${b['id']}').month), expired = sum((s) => s.expired), coming = sum((s) => s.coming);
    final rows = branchesNow(branches, db, span: _span, today: day);
    final then = switch (_span) { 'today' => 'yesterday', 'yesterday' => 'the day before', _ => 'the 7 days before' };
    final nameHere = branches.where((b) => b['id'] == d.branch).firstOrNull?['name'] ?? d.branch;

    Widget now(BranchNow r, {bool all = false}) {
      final s = all ? null : stock[r.id], low = all ? stock.values.fold(0, (a, s) => a + s.low) : s!.low;
      Widget fig(String label, double v, String more, {bool warn = false}) => Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: quiet),
              Tooltip(message: st.money(v), child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(st.moneyShort(v), style: const TextStyle(fontWeight: FontWeight.w700)))),
              if (more.isNotEmpty) Text(more, style: quiet?.copyWith(color: warn ? context.tones.warn : null)),
            ]),
          );
      return Padding(
        key: Key('branch-now-${all ? 'all' : r.id}'),
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(r.name, style: const TextStyle(fontWeight: FontWeight.w700)),
          if (!all) Text(r.working.isEmpty ? 'No shift open' : 'Working: ${r.working.join(', ')}', style: quiet),
          const SizedBox(height: 4),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            fig('Sales', r.sales, '${r.count} sale${r.count == 1 ? '' : 's'}'),
            const SizedBox(width: 8),
            fig('Cash', r.cash, r.momo > 0 ? 'Mobile Money ${st.moneyShort(r.momo)}' : ''),
            const SizedBox(width: 8),
            fig('Stock', all ? sum((s) => s.value) : s!.value, low > 0 ? '$low low' : 'none low', warn: low > 0),
          ]),
          Text('$then ${st.moneyShort(r.before)}', style: quiet),
          if (r.credit > .5) Text('${st.money(r.credit)} sold on credit and not paid', style: quiet?.copyWith(color: context.tones.warn)),
        ]),
      );
    }

    return PageFrame(
      title: 'Branches',
      subtitle: 'This device works as $nameHere',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Wrap(spacing: 12, runSpacing: 8, alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, children: [
                Text('All branches', style: Theme.of(context).textTheme.titleMedium),
                SegmentedButton<String>(
                  showSelectedIcon: false,
                  segments: const [ButtonSegment(value: 'today', label: Text('Today')), ButtonSegment(value: 'yesterday', label: Text('Yesterday')), ButtonSegment(value: 'week', label: Text('7 days'))],
                  selected: {_span},
                  onSelectionChanged: (v) => setState(() => _span = v.first),
                ),
              ]),
              if (rows.length > 1) ...[now(together(rows), all: true), const Divider(height: 1)],
              for (final (i, r) in rows.indexed) ...[if (i > 0) const Divider(height: 1), now(r)],
              Text('Cash is what the drawers took in less what went out. A till that is offline shows here once it syncs.', style: quiet),
            ]),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text('This month${branches.length > 1 ? ', all branches' : ''}: ${st.money(monthly)}${expired > 0 ? ' · ${st.money(expired)} of expired stock is not counted' : ''}${coming > 0 ? ' · ${st.money(coming)} more between branches' : ''}'),
        ),
        Wrap(spacing: 12, runSpacing: 12, children: [
          for (final b in branches)
            SizedBox(
              width: 400,
              child: _BranchCard(
                b: b, st: st, here: b['id'] == d.branch, stock: stock['${b['id']}']!, sold: sold('${b['id']}'),
                onHours: can.contains('settings.manage') ? () => _hours(b, st) : null,
                onRules: can.contains('prices.edit') || can.contains('inventory.edit') ? () => showAppDialog<void>(context: context, builder: (_) => BranchRulesDialog(b)) : null,
                onUse: !ref.watch(myBranchesProvider).any((m) => m['id'] == b['id']) ? null : () async {
                  if (!await confirmAction(context, 'Switch this device to ${b['name']}?', 'Sales, stock and receipts on this device will be recorded for that branch.', 'Switch')) return;
                  await workAt(ref, '${b['id']}');
                  if (context.mounted) say(context, 'This device now works as ${b['name']}');
                },
              ),
            ),
        ]),
        if (branches.length > 1 && can.contains('settings.manage'))
          Card(
            margin: const EdgeInsets.only(top: 12),
            clipBehavior: Clip.antiAlias,
            child: SwitchListTile(
              key: const Key('own-prices'),
              title: const Text('Own prices at each branch'),
              subtitle: const Text('Off: every branch charges each medicine’s usual price. On: a branch can have its own retail price for a medicine (set under Prices & alert levels). Wholesale prices and packs with their own price stay the same everywhere.'),
              value: branchPricesOn(st.raw),
              onChanged: (v) => _togglePrices(v, d.branch),
            ),
          ),
        Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text('To add, rename or remove a branch, contact your RxPOS provider.', style: quiet)),
      ]),
    );
  }
}

class _BranchCard extends StatelessWidget {
  const _BranchCard({required this.b, required this.st, required this.here, required this.stock, required this.sold, this.onUse, this.onHours, this.onRules});
  final Rec b;
  final PharmacySettings st;
  final bool here;
  final _Stock stock;
  final ({double today, int count, double month}) sold;
  final VoidCallback? onUse;
  final VoidCallback? onHours, onRules;

  @override
  Widget build(BuildContext context) {
    final id = '${b['id']}', h = hoursOf(st.raw, id), own = (st.raw['branchHours'] as Map?)?[id] != null, open = openNow(h, DateTime.now()), quiet = Theme.of(context).textTheme.bodySmall;
    Widget kv(String k, String v, [String more = '', Color? color]) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text(k)),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text(v, textAlign: TextAlign.right, style: TextStyle(fontWeight: FontWeight.w700, color: color)),
                if (more.isNotEmpty) Text(more, textAlign: TextAlign.right, style: quiet),
              ]),
            ),
          ]),
        );
    return Card(
      key: Key('branch-$id'),
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      shape: here ? RoundedRectangleBorder(side: BorderSide(color: Theme.of(context).colorScheme.primary, width: 2), borderRadius: BorderRadius.circular(12)) : null,
      child: ExpansionTile(
        shape: const Border(),
        leading: const Icon(Icons.store_mall_directory_outlined),
        title: Text('${b['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
        subtitle: here ? Text('This device', style: TextStyle(color: context.tones.ok)) : null,
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (truthy(b['address'])) Text('${b['address']}', style: quiet),
          kv('Today', st.money(sold.today), '${sold.count} sale${sold.count == 1 ? '' : 's'}'),
          kv('This month', st.money(sold.month)),
          kv('Stock value', st.money(stock.value), stock.expired > 0 ? '+ ${st.money(stock.expired)} expired' : ''),
          if (stock.coming > 0) kv('On its way here', st.money(stock.coming), 'not in the stock value yet'),
          kv('Low / out of stock', '${stock.low}', '', stock.low > 0 ? context.tones.warn : null),
          kv('Hours', h.open.isEmpty && h.close.isEmpty ? 'Not set' : '${h.open.isEmpty ? '—' : h.open} to ${h.close.isEmpty ? '—' : h.close}',
              [if (open != null) open ? 'Open now' : 'Closed now', if (!own && h.close.isNotEmpty) 'pharmacy closing time'].join(' · ')),
          const SizedBox(height: 4),
          Wrap(spacing: 8, runSpacing: 8, children: [
            if (onHours != null) OutlinedButton.icon(key: Key('hours-$id'), onPressed: onHours, icon: const Icon(Icons.schedule), label: const Text('Opening hours')),
            if (onRules != null) OutlinedButton.icon(key: Key('rules-$id'), onPressed: onRules, icon: const Icon(Icons.sell_outlined), label: const Text('Prices & alert levels')),
            if (!here && onUse != null) FilledButton.tonal(key: Key('use-$id'), onPressed: onUse, child: const Text('Use on this device')),
          ]),
        ],
      ),
    );
  }
}

class _HoursDialog extends StatefulWidget {
  const _HoursDialog(this.name, this.hours, this.usual);
  final String name, usual;
  final ({String open, String close}) hours;
  @override
  State<_HoursDialog> createState() => _HoursDialogState();
}

class _HoursDialogState extends State<_HoursDialog> {
  late String _open = widget.hours.open, _close = widget.hours.close;

  Widget _time(String label, String value, ValueChanged<String> set) => ListTile(
        key: Key('time-$label'),
        contentPadding: EdgeInsets.zero,
        title: Text(label),
        subtitle: Text(value.isEmpty ? 'Not set' : value),
        trailing: value.isEmpty ? const Icon(Icons.schedule) : IconButton(tooltip: 'Clear', onPressed: () => setState(() => set('')), icon: const Icon(Icons.close)),
        onTap: () async {
          final p = value.split(':'), at = await showTimePicker(context: context, initialTime: value.isEmpty ? const TimeOfDay(hour: 8, minute: 0) : TimeOfDay(hour: int.parse(p[0]), minute: int.parse(p[1])));
          if (at != null && mounted) setState(() => set('${'${at.hour}'.padLeft(2, '0')}:${'${at.minute}'.padLeft(2, '0')}'));
        },
      );

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text('Opening hours: ${widget.name}'),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('The till shows when this branch is closed, and a reminder to count the cash comes 30 minutes before closing. Leave both empty to use the pharmacy’s closing time${widget.usual.isEmpty ? '' : ' (${widget.usual})'}.'),
            _time('Opens', _open, (v) => _open = v),
            _time('Closes', _close, (v) => _close = v),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(
            key: const Key('hours-save'),
            onPressed: () => _open.isNotEmpty && _open == _close ? say(context, 'Opening and closing times are the same', error: true) : Navigator.pop(context, (open: _open, close: _close)),
            child: const Text('Save hours'),
          ),
        ],
      );
}

/// A branch's own retail prices (when the setting is on) and alert levels, saved together and audited. An empty box means
/// the medicine's usual price or level.
class BranchRulesDialog extends ConsumerStatefulWidget {
  const BranchRulesDialog(this.b, {super.key});
  final Rec b;
  @override
  ConsumerState<BranchRulesDialog> createState() => _BranchRulesDialogState();
}

class _BranchRulesDialogState extends ConsumerState<BranchRulesDialog> {
  String _q = '';
  bool _busy = false;
  final _find = TextEditingController();
  final _price = <String, String>{}, _level = <String, String>{};
  final _added = <String>{};

  @override
  void dispose() {
    _find.dispose();
    super.dispose();
  }

  Future<void> _save(PharmacySettings st, bool mayPrice, bool mayLevel) async {
    final id = '${widget.b['id']}', name = '${widget.b['name']}', store = ref.read(recordStoreProvider), by = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
    setState(() => _busy = true);
    try {
      var n = 0;
      final wrong = await store.update<String?>((d) async {
        final out = <Rec>[], notes = <String>[];
        for (final pid in {..._price.keys, ..._level.keys}) {
          final cur = await store.get('products', pid);
          if (cur == null) continue;
          var next = cur;
          final price = _price[pid], level = _level[pid];
          if (mayPrice && price != null) {
            final t = price.replaceAll(',', '').trim(), v = t.isEmpty ? null : double.tryParse(t) ?? -1;
            if (v != null && v <= 0) return '${cur['name']}: a price is more than 0 (leave it empty for the usual price)';
            next = withBranchPrice(next, id, v ?? '');
            final was = branchPriceOf(cur, id), now = branchPriceOf(next, id);
            if (was != now) notes.add('${cur['name']}: price ${was == null ? 'usual' : st.money(was)} → ${now == null ? 'usual (${st.money(num0(cur['price']))})' : st.money(now)}');
          }
          if (mayLevel && level != null) {
            final t = level.replaceAll(',', '').trim(), v = t.isEmpty ? null : double.tryParse(t) ?? -1;
            if (v != null && v < 0) return '${cur['name']}: an alert level is 0 or more';
            next = withBranchReorder(next, id, v ?? '');
            final was = branchReorderOf(cur, id), now = branchReorderOf(next, id);
            if (was != now) notes.add('${cur['name']}: alert level ${was == null ? 'usual' : jsText(was)} → ${now == null ? 'usual (${jsText(num0(cur['reorder']))})' : jsText(now)}');
          }
          if (!identical(next, cur)) out.add(next);
        }
        n = notes.length;
        if (notes.isEmpty) return null;
        for (final p in out) {
          d.put('products', p);
        }
        d.audit(by, 'Branch prices and alert levels changed', '$name: ${notes.take(8).join('; ')}${notes.length > 8 ? '; and ${notes.length - 8} more' : ''}', id);
        return null;
      });
      if (!mounted) return;
      if (wrong != null) return say(context, wrong, error: true);
      if (n > 0) say(context, 'Saved for $name: $n change${n == 1 ? '' : 's'}');
      Navigator.pop(context);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final id = '${widget.b['id']}', name = '${widget.b['name']}', st = ref.watch(settingsProvider).value, meds = [...?ref.watch(tableProvider('products')).value?.where((p) => !isKitRecord(p))];
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (st == null) return const SizedBox();
    final on = branchPricesOn(st.raw), mayPrice = on && can.contains('prices.edit'), mayLevel = can.contains('inventory.edit'), quiet = Theme.of(context).textTheme.bodySmall;
    final own = meds.where((p) => branchPriceOf(p, id) != null || branchReorderOf(p, id) != null || _added.contains(p['id'])).toList(), mine = {for (final p in own) p['id']};
    final q = _q.trim().toLowerCase();
    final found = q.isEmpty ? const <Rec>[] : meds.where((p) => !mine.contains(p['id']) && '${p['name']} ${p['generic'] ?? ''} ${p['barcode'] ?? ''}'.toLowerCase().contains(q)).take(8);
    Widget box(Rec p, String kind, bool may, Map<String, String> edits, double? now) => TextFormField(
          key: Key('$kind-${p['id']}'),
          initialValue: edits[p['id']] ?? (now == null ? '' : jsText(now)),
          enabled: may,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(isDense: true, labelText: kind == 'price' ? 'Price here' : 'Alert here', hintText: 'Usual', floatingLabelBehavior: FloatingLabelBehavior.always),
          onChanged: (v) => edits['${p['id']}'] = v,
        );
    return AlertDialog(
      title: Text('Prices & alert levels: $name'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Leave a box empty to use the medicine’s usual price or alert level. ${on ? 'Own prices apply to retail sales at this branch only.' : 'Own prices are off: turn on “Own prices at each branch” on this page to set them.'}', style: quiet),
            const SizedBox(height: 8),
            TextField(key: const Key('rules-search'), controller: _find, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search a medicine to set for this branch…'), onChanged: (v) => setState(() => _q = v)),
            for (final p in found)
              ListTile(
                key: Key('rule-${p['id']}'), dense: true, title: Text('${p['name']}'), subtitle: Text('usual ${st.money(num0(p['price']))} · alert at ${jsText(num0(p['reorder']))}'), trailing: const Icon(Icons.add),
                onTap: () => setState(() {
                  _added.add('${p['id']}');
                  _find.clear();
                  _q = '';
                }),
              ),
            if (own.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 16), child: Text('No medicine has its own price or alert level at $name. Search above to set one.')),
            for (final p in own)
              Padding(
                key: ValueKey(p['id']),
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${p['name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text('Usual ${st.money(num0(p['price']))} · alert at ${jsText(num0(p['reorder']))}', style: quiet),
                  const SizedBox(height: 8),
                  Row(children: [
                    Expanded(child: box(p, 'price', mayPrice, _price, branchPriceOf(p, id))),
                    const SizedBox(width: 12),
                    Expanded(child: box(p, 'level', mayLevel, _level, branchReorderOf(p, id))),
                  ]),
                ]),
              ),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(key: const Key('rules-save'), onPressed: _busy ? null : () => _save(st, mayPrice, mayLevel), child: const Text('Save')),
      ],
    );
  }
}
