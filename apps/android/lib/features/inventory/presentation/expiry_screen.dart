import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart' show BatchStock;
import '../../../core/rules/money.dart';
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/rules/pro_insight.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/stock_control.dart' show lossLimit;
import '../../../core/theme/line_colors.dart';
import '../../auth/application/manager_approval.dart';
import '../../auth/application/session_controller.dart';
import '../../auth/presentation/approval_fields.dart';
import '../../returns/presentation/returns_screen.dart';
import '../domain/medicines.dart';
import 'expiry_calendar.dart';

typedef _Row = (Product, BatchStock, int);
double _worth(_Row x) => x.$2.qty * (x.$2.cost != 0 ? x.$2.cost : x.$1.cost);
String _when(int days) => days < 0 ? '${-days} day${days == -1 ? '' : 's'} ago' : days == 0 ? 'today' : 'in $days day${days == 1 ? '' : 's'}';
String _batches(int n) => '$n batch${n == 1 ? '' : 'es'}';

/// Expiring / Expired (src/pages/Expiry.tsx), batch by batch: a list or a calendar, what expires each month at cost,
/// a return to the supplier, and the monthly check that writes off every expired batch in one step.
class ExpiryScreen extends ConsumerStatefulWidget {
  const ExpiryScreen({super.key, this.tab = 'soon'});
  /// 'soon' or 'expired'
  final String tab;
  @override
  ConsumerState<ExpiryScreen> createState() => _ExpiryScreenState();
}

class _ExpiryScreenState extends ConsumerState<ExpiryScreen> {
  late String _tab = widget.tab;
  DateTime? _month;

  Future<void> _writeOff(List<_Row> rows, PharmacySettings st) async {
    final approval = await managerApproval(ref, lossLimit(st.raw));
    if (!mounted) return;
    final said = await showAppDialog<String>(context: context, builder: (_) => _WriteOff(rows: rows, approval: approval));
    if (said != null && mounted) say(context, said);
  }

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, costs = seesCosts(can);
    if (d == null) return const PageSkeleton();
    final st = d.settings, warn = st.expiryWarnDays.round(), small = Theme.of(context).textTheme.bodySmall;
    final calendar = ref.watch(deviceValueProvider('expiryView')).value == 'calendar';
    final e = expiryBatches(d.products.where((p) => d.stockOf(p.id) > 0), d.stock.batchesOf, d.stockOf, warn);
    final all = <_Row>[
      for (final p in d.products.where((p) => d.stockOf(p.id) > 0))
        for (final b in d.stock.batchesOf(p.id))
          if (b.qty > 0 && b.expiry.isNotEmpty) (p, b, daysUntil(b.expiry)),
    ];
    final rows = _tab == 'expired' ? e.expired : e.soon, value = rows.fold(0.0, (a, x) => a + _worth(x));
    final title = _tab == 'expired' ? 'Expired stock' : 'Expiring within $warn days', sub = '${_batches(rows.length)}${costs ? ' · ${st.money(value)} at cost' : ''}';
    final adjusts = can.contains('stock.adjust'), returns = adjusts || can.contains('stock.receive');
    void view(bool cal) => ref.read(deviceValueProvider('expiryView').notifier).set(cal ? 'calendar' : 'list');
    Color tone(_Row x) => x.$3 < 0 ? Theme.of(context).colorScheme.error : context.tones.warn;
    List<Widget> acts(_Row x) => [
                  if (returns) TextButton(onPressed: () => returnDialog(context, ref, x.$1, x.$2, x.$3 < 0 ? 'Expired' : 'Short expiry'), child: const Text('Return')),
                  if (x.$3 < 0 && adjusts)
                    TextButton(style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error), onPressed: () => _writeOff([x], st), child: const Text('Write off')),
    ];
    return PageFrame(
      title: 'Expiring / Expired',
      subtitle: sub,
      actions: [
        ExportButtons(
          name: _tab == 'expired' ? 'expired-stock' : 'expiring-stock',
          settings: st,
          title: title,
          subtitle: sub,
          csv: () => [
            for (final x in rows) {'medicine': x.$1.name, 'batch': x.$2.batch, 'expiry': x.$2.expiry, 'daysLeft': x.$3, 'qty': x.$2.qty, if (costs) 'value': _worth(x)},
          ],
          pdf: () => [
            PdfTable(head: ['Medicine', 'Batch', 'Expiry', 'When', 'Qty', if (costs) 'Value'], numeric: [4, if (costs) 5], body: [
              for (final x in rows) [x.$1.name, x.$2.batch, showDate(x.$2.expiry), _when(x.$3), formatQty(x.$2.qty), if (costs) st.money(_worth(x))],
            ]),
          ],
        ),
        if (adjusts && e.expired.isNotEmpty)
          FilledButton.icon(
            key: const Key('write-off-all'),
            style: FilledButton.styleFrom(backgroundColor: Theme.of(context).colorScheme.error, foregroundColor: Theme.of(context).colorScheme.onError),
            onPressed: () => _writeOff(e.expired, st),
            icon: const Icon(Icons.delete_sweep_outlined),
            label: Text('Write off all expired (${e.expired.length})'),
          ),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (costs) _Months(batches: all, money: st.moneyShort, full: st.money, onPick: (m) {
          setState(() => _month = m);
          view(true);
        }),
        Wrap(spacing: 8, runSpacing: 8, children: [
          if (!calendar)
            SegmentedButton<String>(
              showSelectedIcon: false,
              segments: [ButtonSegment(value: 'soon', tooltip: 'Expiring within $warn days', label: Text('Expiring (${e.soon.length})')), ButtonSegment(value: 'expired', label: Text('Expired (${e.expired.length})'))],
              selected: {_tab},
              onSelectionChanged: (v) => setState(() => _tab = v.first),
            ),
          SegmentedButton<bool>(
            key: const Key('expiry-view'),
            showSelectedIcon: false,
            segments: const [ButtonSegment(value: false, label: Text('List')), ButtonSegment(value: true, label: Text('Calendar'))],
            selected: {calendar},
            onSelectionChanged: (v) => view(v.first),
          ),
        ]),
        const SizedBox(height: 8),
        if (calendar)
          ExpiryCalendar(key: ValueKey(_month), start: _month, warn: warn, batches: all)
        else if (rows.isEmpty)
          EmptyState(_tab == 'expired' ? 'No expired stock 🎉' : 'Nothing expiring soon 🎉')
        else
          TableOrList(
            table: (_) => RecordTable<_Row>(
              id: 'expiry', rows: rows, currency: st.currency, sortBy: 'expiry', rowKey: (x) => Key('expiry-${x.$1.id}-${x.$2.id}'), onTap: (x) => context.go('/stock-card?id=${Uri.encodeComponent(x.$1.id)}'),
              actions: acts, actionsWidth: returns || adjusts ? 190 : 0,
              cols: [
                RecordCol('name', 'Medicine', (x) => x.$1.name, flex: 3),
                RecordCol('batch', 'Batch', (x) => x.$2.batch),
                RecordCol('expiry', 'Expiry', (x) => showDate(x.$2.expiry), sort: (x) => x.$2.expiry, tone: tone),
                RecordCol('when', 'When', (x) => _when(x.$3), sort: (x) => x.$3, tone: tone),
                RecordCol('qty', 'Qty', (x) => formatQty(x.$2.qty), sort: (x) => x.$2.qty, numeric: true),
                if (costs) RecordCol('value', 'Value', (x) => st.money(_worth(x)), sort: _worth, numeric: true),
              ],
            ),
            list: (context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (final (i, x) in rows.indexed) ...[
            if (i > 0) const Divider(height: 1),
            hued((_, _) => ListTile(
              leading: Icon(x.$3 < 0 ? Icons.error_outline : Icons.schedule, color: x.$3 < 0 ? Theme.of(context).colorScheme.error : context.tones.warn),
              title: Text(x.$1.name),
              subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Batch ${x.$2.batch} · ${formatQty(x.$2.qty)} in stock${costs ? ' · ${st.money(_worth(x))}' : ''}', style: small),
                Text('${x.$3 < 0 ? 'Expired' : 'Expires'} ${showDate(x.$2.expiry)}, ${_when(x.$3)}', style: TextStyle(color: x.$3 < 0 ? Theme.of(context).colorScheme.error : context.tones.warn)),
                Wrap(spacing: 4, children: acts(x)),
              ]),
              onTap: () => context.go('/stock-card?id=${Uri.encodeComponent(x.$1.id)}'),
            ))(context, i),
          ],
            ]),
          ),
      ]),
    );
  }
}

/// The next 12 months: what expires in each, at cost; the darker, the more money at risk. A month opens the calendar.
class _Months extends StatelessWidget {
  const _Months({required this.batches, required this.money, required this.full, required this.onPick});
  final List<_Row> batches;
  final String Function(num v) money, full;
  final ValueChanged<DateTime> onPick;
  static const _names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  @override
  Widget build(BuildContext context) {
    final months = expiryByMonth([for (final (p, b, _) in batches) (expiry: b.expiry, qty: b.qty, cost: b.cost != 0 ? b.cost : p.cost)]);
    if (!months.any((x) => x.batches > 0)) return const SizedBox.shrink();
    final top = months.fold<double>(1, (a, x) => x.value > a ? x.value : a), cs = Theme.of(context).colorScheme, small = Theme.of(context).textTheme.bodySmall?.copyWith(color: cs.onSurface);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: SingleChildScrollView(
        key: const Key('expiry-months'),
        scrollDirection: Axis.horizontal,
        child: IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (final (i, x) in months.indexed)
              Padding(
                padding: EdgeInsets.only(left: i == 0 ? 0 : 6),
                child: Tooltip(
                  message: x.batches == 0 ? 'Nothing expires' : '${_batches(x.batches)}, ${full(x.value)} at cost: open the calendar',
                  child: Material(
                    color: x.batches == 0 ? cs.surface : Color.alphaBlend(context.tones.warn.withValues(alpha: .08 + .24 * x.value / top), cs.surface),
                    borderRadius: BorderRadius.circular(10),
                    child: InkWell(
                      key: Key('month-${x.y}-${x.m}'),
                      borderRadius: BorderRadius.circular(10),
                      onTap: x.batches == 0 ? null : () => onPick(DateTime(x.y, x.m)),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minWidth: 78, minHeight: 64),
                        child: Padding(
                          padding: const EdgeInsets.all(8),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                            Text('${_names[x.m - 1]}${i == 0 || x.m == 1 ? ' ${'${x.y}'.substring(2)}' : ''}', style: small),
                            Text(x.batches == 0 ? '—' : money(x.value), style: const TextStyle(fontWeight: FontWeight.w800)),
                            if (x.batches > 0) Text(_batches(x.batches), style: small),
                          ]),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

/// Writing off one expired batch or all of them; over the pharmacy's limit a manager approves it.
class _WriteOff extends ConsumerStatefulWidget {
  const _WriteOff({required this.rows, this.approval});
  final List<_Row> rows;
  final ManagerApproval? approval;
  @override
  ConsumerState<_WriteOff> createState() => _WriteOffState();
}

class _WriteOffState extends ConsumerState<_WriteOff> {
  late final _value = widget.rows.fold(0.0, (a, x) => a + _worth(x));
  late final _box = widget.approval != null && _value > widget.approval!.limit ? ApprovalBox(widget.approval!) : null;
  bool _busy = false;
  String? _wrong;

  @override
  void dispose() {
    _box?.dispose();
    super.dispose();
  }

  Future<void> _go() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final by = await _box?.check();
      if (_box != null && by == null) return;
      final d = await ref.read(pharmacyProvider.future), user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      final r = await writeOffBatches(ref.read(recordStoreProvider), [for (final (p, b, _) in widget.rows) (p, b)], settings: d.settings, user: user, approvedBy: by, branchId: d.branch);
      if (!mounted) return;
      final costs = seesCosts(ref.read(permissionsProvider).value ?? const <String>{});
      Navigator.pop(context, r.done == 0
          ? 'Already written off; nothing was changed'
          : '${_batches(r.done)} written off${costs ? ' (${d.settings.money(r.value)} at cost)' : ''}${r.gone > 0 ? '; ${r.gone} already empty' : ''}');
    } catch (e) {
      _wrong = 'Nothing was written off: $e';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = widget.rows, one = rows.length == 1, st = ref.watch(settingsProvider).value ?? const PharmacySettings(), small = Theme.of(context).textTheme.bodySmall;
    final costs = seesCosts(ref.watch(permissionsProvider).value ?? const <String>{});
    return AlertDialog(
      title: Text(one ? 'Write off ${rows.single.$1.name}?' : 'Write off ${rows.length} expired batches?'),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('${one ? '${formatQty(rows.single.$2.qty)} of batch ${rows.single.$2.batch} will be taken off stock.' : 'Every batch below will be taken off stock. A batch can also be sent back to its supplier instead (Return), for a credit note.'}'
              '${costs ? ' The write-off is ${st.money(_value)} at cost.' : ''} It is kept in the stock card and the audit log.'),
          if (_box != null) ...[
            const SizedBox(height: 12),
            ApprovalFields(box: _box, name: 'writeoff', legend: costs ? 'A manager must approve a write-off over ${st.money(widget.approval!.limit)}' : 'A manager must approve this write-off', onChanged: () => setState(() {})),
          ],
          if (_wrong != null) Text(_wrong!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          if (!one)
            for (final x in rows)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(x.$1.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text('Batch ${x.$2.batch} · expired ${showDate(x.$2.expiry)}', style: small),
                  ])),
                  const SizedBox(width: 8),
                  Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Text(formatQty(x.$2.qty)), if (costs) Text(st.money(_worth(x)), style: small)]),
                ]),
              ),
        ])),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          key: const Key('write-off'),
          style: FilledButton.styleFrom(backgroundColor: Theme.of(context).colorScheme.error, foregroundColor: Theme.of(context).colorScheme.onError),
          onPressed: _busy || (_box?.nobody ?? false) ? null : _go,
          child: Text(_busy ? 'Writing off…' : 'Write off'),
        ),
      ],
    );
  }
}
