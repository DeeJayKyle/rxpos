import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../branches/presentation/working_branch.dart';
import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/entities/shift.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/cash_moves.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/momo_cashup.dart';
import '../../../core/rules/shift_report.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart';
import '../../auth/application/session_controller.dart';
import '../domain/shifts.dart';
import 'day_close_card.dart';
import 'shift_dialogs.dart';
import 'shift_prompts.dart' show PastSalesShifts, openShiftOf, startShiftHere;
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

/// Shifts & Cash-up (src/pages/Shifts.tsx): start with a float, pay cash in and out, count and close; each closed shift
/// keeps its report. What the drawer should hold shows only to whoever may see it.
class ShiftsScreen extends ConsumerStatefulWidget {
  const ShiftsScreen({super.key});
  @override
  ConsumerState<ShiftsScreen> createState() => _ShiftsScreenState();
}

class _ShiftsScreenState extends ConsumerState<ShiftsScreen> {
  bool _everyone = false;
  String? _branch;
  int _shown = 40;

  @override
  Widget build(BuildContext context) {
    final rows = ref.watch(tableProvider('shifts')).value, session = ref.watch(sessionControllerProvider).value;
    final sales = (ref.watch(tableProvider('sales')).value ?? const []).map(Sale.fromRecord).toList();
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, branch = ref.watch(deviceBranchProvider).value;
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    if (rows == null || session == null || branch == null) return const PageSkeleton();
    final view = cashView(st, can), hideMoney = view.blind && !can.contains('shifts.all');
    final seeAll = can.contains('shifts.all') || can.contains('shifts.edit'); // whoever may edit closed shifts finds everyone's
    final shown = listBranch(ref, _branch);
    final list = [for (final s in rows) if (_everyone && seeAll ? inList(s, shown) : s['userId'] == session.userId) s]..sort((a, b) => '${b['openedAt']}'.compareTo('${a['openedAt']}'));
    final open = openShiftOf(rows, session.userId, branch);
    final live = open == null ? null : shiftSummary(open, sales, other: {for (final t in drawerTables) t: ref.watch(tableProvider(t)).value ?? const []});
    final t = Theme.of(context), limit = drawerLimit(st.raw);
    String branchName(Object? id) => '${branches.where((b) => b['id'] == (truthy(id) ? id : 'main')).firstOrNull?['name'] ?? id ?? ''}';

    Widget money(String title, List<(String, double)> lines, {(String, double)? total, String none = '', Key? key}) => Card(
          key: key,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(title, style: t.textTheme.titleMedium),
              const SizedBox(height: 6),
              if (lines.isEmpty) Text(none, style: t.textTheme.bodySmall),
              for (final (k, v) in [...lines, ?total])
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 3),
                  child: Row(children: [
                    Expanded(child: Text(k, style: TextStyle(fontWeight: k == total?.$1 ? FontWeight.w800 : null))),
                    Text(st.money(v), style: TextStyle(fontWeight: k == total?.$1 ? FontWeight.w800 : FontWeight.w600)),
                  ]),
                ),
            ]),
          ),
        );

    return PageFrame(
      title: 'Shifts & Cash-up',
      subtitle: 'Start with your float, then count the cash at the end',
      actions: [
        if (open == null)
          FilledButton.icon(onPressed: () => startShiftHere(context, ref), icon: const Icon(Icons.play_circle_outline), label: const Text('Start my shift'))
        else
          FilledButton.icon(onPressed: () => closeShiftFlow(context, ref, open), icon: const Icon(Icons.stop_circle_outlined), label: const Text('Close shift & count cash')),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (open != null && live != null) ...[
          Text('Shift open since ${showDateTime(open.openedAt)} · float ${st.money(open.float)}'),
          if (limit > 0 && live.expectedCash > limit)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text('The drawer holds more cash than the ${st.money(limit)} your pharmacy keeps in it. Move some to the safe.',
                  key: const Key('drawer-full'), style: TextStyle(color: context.tones.warn, fontWeight: FontWeight.w700)),
            ),
          const SizedBox(height: 12),
          if (hideMoney)
            Text('Blind cash-up: count the cash when you close the shift; ${view.seeCash ? 'what the drawer should hold is shown after you count' : 'a manager sees whether the drawer balances'}. ${live.count} sale${live.count == 1 ? '' : 's'} so far.')
          else ...[
            StatGrid(children: [
              StatCard(label: 'Sales this shift', value: st.money(live.total), sub: '${live.count} sale${live.count == 1 ? '' : 's'}'),
              StatCard(label: 'Cash expected in drawer', value: st.money(live.expectedCash), sub: 'float + cash in − cash out'),
              StatCard(label: 'Refunds', value: st.money(live.refundTotal), sub: '${live.refunds} receipt${live.refunds == 1 ? '' : 's'}'),
              StatCard(label: 'Discounts given', value: st.money(live.discounts)),
              if (live.insured > 0) StatCard(label: 'Billed to insurers', value: st.money(live.insured)),
            ]),
            const SizedBox(height: 12),
            LayoutBuilder(builder: (_, box) {
              final a = money('By payment method', [for (final e in live.byMethod.entries) (e.key, num0(e.value))], none: 'No sales yet this shift');
              final b = money('Cash in the drawer', cashRows(cashRecord(live.cash, live.float)), total: ('Expected in the drawer', live.expectedCash), key: const Key('drawer-cash'));
              return box.maxWidth < 720
                  ? Column(children: [a, const SizedBox(height: 8), b])
                  : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 12), Expanded(child: b)]);
            }),
          ],
          const SizedBox(height: 12),
          Wrap(spacing: 8, runSpacing: 8, children: [
            OutlinedButton.icon(onPressed: () => cashMoveFlow(context, ref, open, out: false), icon: const Icon(Icons.add, size: 18), label: const Text('Pay cash in')),
            OutlinedButton.icon(onPressed: () => cashMoveFlow(context, ref, open, out: true), icon: const Icon(Icons.remove, size: 18), label: const Text('Pay cash out')),
            OutlinedButton.icon(
                onPressed: () => cashMoveFlow(context, ref, open, out: true, safe: true, expected: hideMoney ? null : live.expectedCash),
                icon: const Icon(Icons.savings_outlined, size: 18),
                label: const Text('Move cash to the safe')),
            OutlinedButton.icon(
                onPressed: () => handoverFlow(context, ref, open),
                icon: const Icon(Icons.sticky_note_2_outlined, size: 18),
                label: Text(truthy(open.raw['handover']) ? 'Change the note for the next shift' : 'Note for the next shift')),
          ]),
          const SizedBox(height: 16),
        ],
        if (can.contains('day.close') || session.role == 'admin') ...[const DayCloseCard(), const SizedBox(height: 16)],
        if (session.role == 'admin') PastSalesShifts(sales: sales, shifts: rows.map(Shift.fromRecord).toList(), approvedBy: session.userName),
        const SizedBox(height: 8),
        Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (seeAll)
            SegmentedButton<bool>(
              segments: const [ButtonSegment(value: false, label: Text('My shifts')), ButtonSegment(value: true, label: Text('All staff'))],
              selected: {_everyone},
              onSelectionChanged: (v) => setState(() => _everyone = v.first),
            )
          else
            Text('My shifts', style: t.textTheme.titleMedium),
          if (list.isNotEmpty)
            ExportButtons(name: 'shifts', settings: st, csv: () => [
                  for (final x in list)
                    {
                      'cashier': x['user'], 'opened': x['openedAt'], 'closed': x['closedAt'] ?? '', if (branches.length > 1) 'branch': branchName(x['branchId']),
                      if (view.seeCash) ...{
                        'sales': rec(x['summary'])['total'] ?? '', 'expected': x['closedAt'] == null ? '' : x['expected'],
                        'counted': x['closedAt'] == null || truthy(x['rebuilt']) ? '' : x['counted'], 'overOrShort': x['closedAt'] == null || truthy(x['rebuilt']) ? '' : x['variance'],
                      },
                    },
                ]),
        ]),
        const SizedBox(height: 8),
        if (list.isEmpty) const Text('No shifts yet. Start one at the beginning of the day; closing it counts the cash against the sales.'),
        if (list.isNotEmpty)
          TableOrList(
            table: (_) => _table(list, st, see: view.seeCash, can: can, branch: branches.length > 1 ? branchName : null),
            list: (_) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              for (final x in list.take(_shown)) _ShiftCard(x, st, see: view.seeCash, can: can, branch: branches.length > 1 ? branchName(x['branchId']) : ''),
              if (list.length > _shown) TextButton(onPressed: () => setState(() => _shown += 40), child: Text('Show more (${list.length - _shown} left)')),
            ]),
          ),
      ]),
    );
  }

  Widget _table(List<Rec> list, PharmacySettings st, {required bool see, required Set<String> can, String Function(Object?)? branch}) {
    final t = Theme.of(context), tones = context.tones;
    bool counted(Rec x) => truthy(x['closedAt']) && !truthy(x['rebuilt']);
    Color? tone(num v) => v < 0 ? t.colorScheme.error : v > 0 ? tones.warn : tones.ok;
    String off(num v) => v == 0 ? 'Balanced' : '${v > 0 ? '+' : ''}${st.money(v)}';
    Rec momo(Rec x, String k) => rec(rec(x['momo'])[k]);
    return RecordTable<Rec>(
      id: 'shifts', rows: list, currency: st.currency, sortBy: 'opened', sortDown: true, rowKey: (x) => Key('shift-${x['id']}'), actionsWidth: 190,
      actions: (x) => [
        if (truthy(x['closedAt'])) TextButton(onPressed: () => showShiftReport(context, ref, '${x['id']}'), child: const Text('Report')),
        if (truthy(x['closedAt']) && canEditShift(can, x)) TextButton(onPressed: () => editShiftFlow(context, ref, x), child: const Text('Edit')),
        if (recs(x['edits']).isNotEmpty) Text('edited', style: t.textTheme.bodySmall),
      ],
      cols: [
        RecordCol('user', 'Cashier', (x) => '${x['user']}', flex: 2),
        RecordCol('opened', 'Opened', (x) => showDateTime(x['openedAt']), sort: (x) => '${x['openedAt']}', flex: 2),
        RecordCol('closed', 'Closed', (x) => truthy(x['closedAt']) ? showDateTime(x['closedAt']) : 'Open', sort: (x) => '${x['closedAt'] ?? ''}', tone: (x) => truthy(x['closedAt']) ? null : tones.warn, flex: 2),
        if (branch != null) RecordCol('branch', 'Branch', (x) => branch(x['branchId'])),
        if (see) ...[
          RecordCol('sales', 'Sales', (x) => rec(x['summary']).isEmpty ? '—' : st.money(num0(rec(x['summary'])['total'])), sort: (x) => num0(rec(x['summary'])['total']), numeric: true, flex: 2),
          RecordCol('expected', 'Expected cash', (x) => truthy(x['closedAt']) ? st.money(num0(x['expected'])) : '—', sort: (x) => truthy(x['closedAt']) ? num0(x['expected']) : 0, numeric: true, flex: 2),
          RecordCol('counted', 'Counted', (x) => counted(x) ? st.money(num0(x['counted'])) : '—', sort: (x) => counted(x) ? num0(x['counted']) : 0, numeric: true, flex: 2),
          RecordCol('variance', 'Over / short', (x) => truthy(x['rebuilt']) ? 'rebuilt from sales' : counted(x) ? off(num0(x['variance'])) : '—', sort: (x) => counted(x) ? num0(x['variance']) : 0,
              tone: (x) => counted(x) ? tone(num0(x['variance'])) : null, numeric: true, flex: 2),
          for (final (k, label) in momoNetworks)
            if (list.any((x) => momo(x, k)['counted'] != null))
              RecordCol('momo-$k', '$label over / short', (x) => momo(x, k)['counted'] == null ? '—' : off(num0(momo(x, k)['variance'])), sort: (x) => num0(momo(x, k)['variance']),
                  tone: (x) => momo(x, k)['counted'] == null ? null : tone(num0(momo(x, k)['variance'])), numeric: true, flex: 2),
        ],
      ],
    );
  }
}

class _ShiftCard extends ConsumerWidget {
  const _ShiftCard(this.x, this.st, {required this.see, required this.can, required this.branch});
  final Rec x;
  final PharmacySettings st;
  final bool see;
  final Set<String> can;
  final String branch;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final closed = truthy(x['closedAt']), rebuilt = truthy(x['rebuilt']), t = Theme.of(context), tones = context.tones;
    Color tone(double v) => v < 0 ? t.colorScheme.error : v > 0 ? tones.warn : tones.ok;
    String off(double v) => v == 0 ? 'Balanced' : '${v > 0 ? '+' : ''}${st.money(v)}';
    final diff = num0(x['variance']);
    return SwipeOpen(left: closed ? ('Report', () => showShiftReport(context, ref, '${x['id']}')) : null, right: closed && canEditShift(can, x) ? ('Edit', () => editShiftFlow(context, ref, x)) : null, child: Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 8),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text('${x['user']}${branch.isEmpty ? '' : ' · $branch'}', style: const TextStyle(fontWeight: FontWeight.w700))),
            if (!closed)
              Text('Open', style: TextStyle(color: tones.warn, fontWeight: FontWeight.w700))
            else if (rebuilt)
              Text('Rebuilt from sales', style: t.textTheme.bodySmall)
            else if (see)
              Text(off(diff), style: TextStyle(color: tone(diff), fontWeight: FontWeight.w800)),
          ]),
          Text('${showDateTime(x['openedAt'])}${closed ? ' – ${showDateTime(x['closedAt'])}' : ''}', style: t.textTheme.bodySmall),
          const SizedBox(height: 4),
          Text([
            if (!closed) 'Float ${st.money(num0(x['float']))}',
            if (closed && see) ...['Sales ${st.money(num0(rec(x['summary'])['total']))}', 'Expected ${st.money(num0(x['expected']))}', if (!rebuilt) 'Counted ${st.money(num0(x['counted']))}'],
            if (closed && see)
              for (final (k, label) in momoNetworks)
                if (rec(rec(x['momo'])[k])['counted'] != null) '$label ${off(num0(rec(rec(x['momo'])[k])['variance'])).toLowerCase()}',
            if (closed && !see) '${rec(x['summary'])['count'] ?? 0} sales',
            if (recs(x['edits']).isNotEmpty) 'edited',
          ].join(' · ')),
          if (closed)
            Wrap(children: [
              TextButton.icon(onPressed: () => showShiftReport(context, ref, '${x['id']}'), icon: const Icon(Icons.receipt_long_outlined, size: 18), label: const Text('Report')),
              if (canEditShift(can, x)) TextButton.icon(onPressed: () => editShiftFlow(context, ref, x), icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Edit')),
            ]),
        ]),
      ),
    ));
  }
}
