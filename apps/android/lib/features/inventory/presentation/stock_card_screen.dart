// Stock card (src/pages/StockCard.tsx): every movement of one medicine at this branch with the balance after it, and
// counting or adjusting a batch.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/database/app_database.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/table_kit.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/search.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_control.dart';
import '../../../core/rules/stock_ledger.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/sync/sync_config.dart';
import '../../../core/theme/line_colors.dart';
import '../../auth/application/session_controller.dart';
import 'stock_editors.dart';

/// One medicine's movements, followed as they change; nothing else is read.
final medicineMovesProvider = StreamProvider.autoDispose.family<List<Rec>, String>((ref, id) => ref.watch(recordStoreProvider).watchWhere('movements', 'productId', id));

/// What the cloud says was in stock when this device's history starts
final openingStockProvider = FutureProvider.autoDispose<List<Rec>>((ref) async {
  ref.watch(balanceWindowProvider);
  return recs((await SyncConfig.load(ref.watch(appDatabaseProvider))).balances?['stock']);
});

class StockCardScreen extends ConsumerStatefulWidget {
  const StockCardScreen({super.key, this.productId = ''});
  final String productId;
  @override
  ConsumerState<StockCardScreen> createState() => _StockCardScreenState();
}

class _StockCardScreenState extends ConsumerState<StockCardScreen> {
  late String _id = widget.productId;
  bool _whole = false;
  int _burst = 0;
  late final _more = LoadMore(() => setState(() {}));

  Future<void> _find(PharmacyData d, List<Product> options) async {
    final p = await showAppDialog<Product>(context: context, builder: (_) => _FindMedicine(options: options, data: d));
    if (p != null && mounted) {
      setState(() {
        _id = p.id;
        _whole = false;
      });
    }
  }

  Future<void> _adjust(Product p) async {
    if (!await adjustDialog(context, ref, p) || !mounted) return;
    // a stock take typed as many adjustments: a count sheet is safer
    final store = ref.read(recordStoreProvider), who = await whoIsHere(ref), now = DateTime.now().toUtc().toIso8601String();
    final n = adjustmentBurst(await store.movementsFrom(DateTime.now().toUtc().subtract(const Duration(hours: 1)).toIso8601String()), who, now);
    if (mounted) setState(() => _burst = n);
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value, can = ref.watch(permissionsProvider).value ?? const <String>{};
    if (d == null) return const PageSkeleton();
    final stocked = d.products.where((p) => d.stockOf(p.id) > 0 || d.stock.index.everywhere(p.id) > 0).toList();
    if (_id.isEmpty && stocked.isNotEmpty) _id = stocked.first.id;
    final p = d.byId[_id], window = ref.watch(balanceWindowProvider).value?.w ?? '';
    // only medicines in stock (and the one opened from elsewhere), never the whole built-in catalogue
    final options = [if (p != null && !stocked.any((x) => x.id == p.id)) p, ...stocked];
    final here = ref.watch(medicineMovesProvider(_id)).value;
    final older = _whole && window.isNotEmpty && _id.isNotEmpty ? ref.watch(olderHistoryProvider((from: '', tables: 'movements', has: _id))) : null;
    final all = older?.state == OlderState.cloud;
    final names = {for (final b in ref.watch(tableProvider('batches')).value ?? const <Rec>[]) if (b['productId'] == _id) b['id']: '${b['batch']}'};
    final lines = here == null
        ? null
        : stockLedger([...here, if (all) ...?older!.records['movements']], productId: _id, branchId: d.branch, window: all ? '' : window, stock: ref.watch(openingStockProvider).value ?? const [])
            .reversed.toList();
    final warn = d.settings.expiryWarnDays.round(), err = Theme.of(context).colorScheme.error, quiet = Theme.of(context).textTheme.bodySmall;
    final batches = p == null ? const <Never>[] : d.stock.batchesOf(p.id).where((b) => b.qty != 0).toList();
    final shown = _more.shown(lines?.length ?? 0, '$_id|${d.branch}'), table = MediaQuery.sizeOf(context).width >= 1100;
    String batch(Rec m) => m['opening'] == true ? '' : names[m['batchId']] ?? '—';
    String about(Rec m) => '${m['ref'] ?? ''}${'${m['note'] ?? ''}'.isEmpty ? '' : ' (${m['note']})'}'.trim();
    final cols = ColumnsChoice.of(ref, 't:stock-card', const [
      ColourCol('Date', key: 'date', flex: 3), ColourCol('Type', key: 'type', flex: 3), ColourCol('Batch', key: 'batch', flex: 2), ColourCol('Reference', key: 'ref', flex: 5), ColourCol('By', key: 'user', flex: 2),
      ColourCol('In', key: 'in', numeric: true, flex: 2), ColourCol('Out', key: 'out', numeric: true, flex: 2), ColourCol('Balance', key: 'bal', numeric: true, flex: 2),
    ]);
    return PageFrame(
      title: 'Stock Card',
      subtitle: '${stocked.length} medicine${stocked.length == 1 ? '' : 's'} in stock',
      actions: [
        if (options.isNotEmpty)
          OutlinedButton.icon(
            key: const Key('stock-card-medicine'),
            onPressed: () => _find(d, options),
            icon: const Icon(Icons.search, size: 18),
            label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 230), child: Text(p?.name ?? 'Find medicine…', overflow: TextOverflow.ellipsis)),
          ),
        if (p != null && d.stockOf(p.id) > 0 && can.contains('stock.adjust'))
          FilledButton.icon(onPressed: () => _adjust(p), icon: const Icon(Icons.tune), label: const Text('Count / adjust')),
        if (table && lines != null && lines.isNotEmpty) cols.button(context),
        if (p != null && lines != null && lines.isNotEmpty)
          ExportButtons(
            name: 'stock-card-${p.name.replaceAll(RegExp(r'\W+'), '-')}',
            settings: d.settings,
            csv: () => [
              for (final m in lines)
                {
                  'Date': m['date'], 'Type': m['type'], 'Batch': batch(m), 'Reference': about(m), 'By': m['user'], 'In': num0(m['qty']) > 0 ? m['qty'] : 0, 'Out': num0(m['qty']) < 0 ? -num0(m['qty']) : 0,
                  'Balance': m['bal'],
                },
            ],
          ),
      ],
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (_burst >= burstAdjustments)
          Container(
            key: const Key('count-instead'),
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
            decoration: BoxDecoration(color: context.tones.warnSoft, borderRadius: BorderRadius.circular(8)),
            child: Row(children: [
              Expanded(child: Text('You have made $_burst adjustments in the last hour. For a stock take, a Stock count is safer: it gives a count sheet and shows every difference for review before anything changes.')),
              TextButton(onPressed: () => context.go('/stock-count'), child: const Text('Stock count')),
              IconButton(tooltip: 'Hide', onPressed: () => setState(() => _burst = 0), icon: const Icon(Icons.close, size: 18)),
            ]),
          ),
        if (p != null)
          Wrap(spacing: 18, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('${formatQty(d.stockOf(p.id))} ${unitWord(p)}s in stock here', key: const Key('stock-here'), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
            for (final b in batches.take(3))
              Text('Batch ${b.batch}: ${formatQty(b.qty)}, expires ${b.expiry.isEmpty ? '—' : showDate(b.expiry)}',
                  style: quiet?.copyWith(color: b.expiry.isEmpty ? null : daysUntil(b.expiry) < 0 ? err : daysUntil(b.expiry) <= warn ? context.tones.warn : null)),
            if (batches.length > 3) Text('and ${batches.length - 3} more batches', style: quiet),
          ]),
        if (p != null && window.isNotEmpty)
          older != null
              ? Text(olderNote(older.state, showDate(window)), style: quiet)
              : Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text('Lines from ${showDate(window)}, starting from the balance brought forward.', style: quiet),
                  TextButton(key: const Key('every-line'), onPressed: () => setState(() => _whole = true), child: const Text('Show every line')),
                ]),
        const SizedBox(height: 8),
        if (table && lines != null && lines.isNotEmpty) TableHead(cols),
        Expanded(
          child: lines == null
              ? const PageSkeleton()
              : lines.isEmpty
                  ? const EmptyState('No stock movements at this branch')
                  : _more.listen(
                      total: lines.length,
                      child: ListView.separated(
                        itemCount: shown + 1,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: hued((_, i) {
                          if (i == shown) return _more.footer(context, lines.length);
                          final m = lines[i], n = num0(m['qty']).toDouble(), opening = m['opening'] == true;
                          final inn = n > 0 ? formatQty(n) : '', out = n < 0 ? formatQty(-n) : '', bal = formatQty(num0(m['bal']).toDouble());
                          final when = opening ? showDate(m['date']) : showDateTime('${m['date']}');
                          if (table) {
                            return ColourTableRow(columns: cols.shown, cells: cols.arrange([
                              Text(when), Text('${m['type']}'), Text(batch(m)), Text(about(m)), Text('${m['user'] ?? ''}'),
                              Text(inn, style: TextStyle(color: context.tones.ok)), Text(out, style: TextStyle(color: err)), Text(bal, style: const TextStyle(fontWeight: FontWeight.w800)),
                            ]));
                          }
                          return ListTile(
                            dense: true,
                            title: Text(['${m['type']}', about(m)].where((x) => x.isNotEmpty).join(' · ')),
                            subtitle: Text([when, if (!opening) 'batch ${batch(m)}', '${m['user'] ?? ''}'].where((x) => x.isNotEmpty).join(' · ')),
                            trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                              if (!opening) Text(n > 0 ? 'In $inn' : 'Out $out', style: TextStyle(color: n > 0 ? context.tones.ok : err)),
                              Text('Balance $bal', style: const TextStyle(fontWeight: FontWeight.w700)),
                            ]),
                          );
                        }),
                      ),
                    ),
        ),
      ]),
    );
  }
}

class _FindMedicine extends StatefulWidget {
  const _FindMedicine({required this.options, required this.data});
  final List<Product> options;
  final PharmacyData data;
  @override
  State<_FindMedicine> createState() => _FindMedicineState();
}

class _FindMedicineState extends State<_FindMedicine> {
  String _q = '';
  @override
  Widget build(BuildContext context) {
    final d = widget.data;
    final found = (_q.trim().isEmpty ? widget.options : searchProducts(widget.options, _q, stockOf: (p) => d.stockOf(p.id))).take(100).toList();
    return AlertDialog(
      title: TextField(key: const Key('find-medicine'), autofocus: true, onChanged: (v) => setState(() => _q = v), decoration: const InputDecoration(hintText: 'Find medicine…', prefixIcon: Icon(Icons.search))),
      content: SizedBox(
        width: dialogMd,
        height: 420,
        child: found.isEmpty
            ? const Text('Nothing in stock matches')
            : ListView(children: [
                for (final p in found) ListTile(title: Text(p.name), subtitle: p.generic.isEmpty ? null : Text(p.generic), trailing: Text(formatQty(d.stockOf(p.id))), onTap: () => Navigator.pop(context, p)),
              ]),
      ),
      actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel'))],
    );
  }
}
