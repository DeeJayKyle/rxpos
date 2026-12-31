import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/permissions.dart' show seesCosts;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../extras/domain/extras.dart' show whatsappLink;
import '../domain/weekly.dart';
import 'report_pages.dart' show ReportCard;
import 'report_table.dart' show countOf;

/// Weekly summary (src/pages/Weekly.tsx): a week against the week before; earlier and later weeks, those older than this
/// phone's history too; per branch; PDF and WhatsApp.
class WeeklyScreen extends ConsumerStatefulWidget {
  const WeeklyScreen({super.key});
  @override
  ConsumerState<WeeklyScreen> createState() => _WeeklyScreenState();
}

class _WeeklyScreenState extends ConsumerState<WeeklyScreen> {
  int _offset = -1;
  String? _branch;

  @override
  Widget build(BuildContext context) {
    final start = weekStart(DateTime.now(), _offset);
    final sales = ref.watch(tableProvider('sales')).value, d = ref.watch(pharmacyProvider).value;
    final older = ref.watch(olderHistoryProvider((from: weekNeeds(start), tables: 'sales', has: '')));
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final session = ref.watch(sessionControllerProvider).value;
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final device = ref.watch(deviceBranchProvider).value ?? mainBranch;
    if (sales == null || d == null) return const PageSkeleton();
    final st = d.settings, t = Theme.of(context);
    final branch = _branch ?? (session?.role == 'cashier' ? device : 'all');
    final w = weeklyStats([...sales, ...?older.records['sales']], start, branch: branch);
    final dates = '${showDate(w.start)} to ${showDate(w.end)}';
    String delta(double a, double b) {
      final p = pct(a, b);
      return '${p >= 0 ? '+' : '-'}${jsText(jsRound(p.abs()))}% vs week before';
    }

    ReportCard bars(String title, List<(String, double, String)> rows, {String empty = 'No sales', List<Widget> more = const []}) =>
        ReportCard(title, [if (rows.isEmpty) Text(empty) else NamedBars(rows, money: st.money), ...more]);

    Future<void> share() {
      final stock = seesCosts(can) ? stockValue(d.products.where((p) => d.stockOf(p.id) > 0), d.stock.batchesOf).value : null;
      final soon = {for (final x in expiryBatches(d.products, d.stock.batchesOf, d.stockOf, st.expiryWarnDays.round()).soon) x.$1.id}.length;
      final text = weeklyText(w, money: st.money, pharmacy: st.name, stock: stock, expiring: soon);
      return launchUrl(Uri.parse(whatsappLink('${st.raw['adminWhatsApp'] ?? ''}', text)), mode: LaunchMode.externalApplication);
    }

    final wide = MediaQuery.sizeOf(context).width >= 900;
    Widget pair(Widget a, Widget b) => wide
        ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 8), Expanded(child: b)])
        : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [a, b]);

    return PageFrame(
      title: 'Weekly summary',
      subtitle: '$dates · compared with the week before',
      actions: [
        if (branches.length > 1)
          DropdownButton<String>(
            value: branch,
            items: [const DropdownMenuItem(value: 'all', child: Text('All branches')), for (final b in branches) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}'))],
            onChanged: (v) => setState(() => _branch = v),
          ),
        OutlinedButton.icon(key: const Key('week-earlier'), onPressed: () => setState(() => _offset--), icon: const Icon(Icons.chevron_left), label: const Text('Earlier')),
        OutlinedButton.icon(key: const Key('week-later'), onPressed: _offset >= 0 ? null : () => setState(() => _offset++), icon: const Icon(Icons.chevron_right), label: const Text('Later')),
        OutlinedButton.icon(
          onPressed: () => Printing.layoutPdf(name: 'Weekly summary', onLayout: (_) => tablesPdf(st, title: 'Weekly summary', subtitle: dates, tables: [
            PdfTable(head: const ['', 'This week', 'Week before'], numeric: const [1, 2], body: [
              ['Sales', st.money(w.total), st.money(w.prevTotal)], ['Transactions', '${w.count}', '${w.prevCount}'], ['Gross profit', st.money(w.profit), st.money(w.prevProfit)],
              for (final (d, a, b) in w.byDay) [d, st.money(a), st.money(b)],
            ]),
            PdfTable(heading: 'Top sellers', head: const ['Medicine', 'Qty', 'Amount'], numeric: const [1, 2], body: [for (final r in w.top) [r.name, formatQty(r.qty), st.money(r.amount)]]),
            PdfTable(heading: 'Items that stood out', head: const ['Medicine', 'Change', 'Amount'], numeric: const [1, 2], body: [
              for (final r in w.risers) [r.name, r.before != 0 ? '+${jsText(jsRound(r.growth))}%' : 'new', st.money(r.amount)],
              for (final r in w.fallers) [r.name, '-${jsText(jsRound(r.growth.abs()))}%', st.money(r.amount)],
            ]),
            PdfTable(heading: 'Team', head: const ['Staff', 'Sales', 'Amount'], numeric: const [1, 2], body: [for (final (n, c, a) in w.staff) [n, '$c', st.money(a)]]),
            PdfTable(heading: 'Payment methods', head: const ['Method', 'Amount'], numeric: const [1], body: [for (final (n, a) in w.payments) [n, st.money(a)]]),
          ])),
          icon: const Icon(Icons.print_outlined),
          label: const Text('PDF'),
        ),
        if (can.contains('reports')) OutlinedButton.icon(key: const Key('week-whatsapp'), onPressed: share, icon: const Icon(Icons.chat_outlined), label: const Text('WhatsApp')),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (older.state != OlderState.local)
          Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(olderNote(older.state, showDate(older.window)), key: const Key('week-older'), style: t.textTheme.bodySmall)),
        StatGrid(children: [
          StatCard(label: 'Sales', value: st.money(w.total), sub: delta(w.total, w.prevTotal), icon: Icons.payments_outlined),
          StatCard(label: 'Transactions', value: formatMoney(w.count), sub: delta(w.count.toDouble(), w.prevCount.toDouble()), icon: Icons.receipt_long_outlined, color: context.tones.violet),
          StatCard(label: 'Average basket', value: st.money(w.basket), sub: 'per sale', icon: Icons.shopping_basket_outlined),
          StatCard(label: 'Gross profit', value: st.money(w.profit), sub: delta(w.profit, w.prevProfit), icon: Icons.trending_up, color: context.tones.warn),
        ]),
        const SizedBox(height: 12),
        pair(
          ReportCard('Sales by day', [WeekBars(w.byDay, money: st.money)]),
          bars('Top sellers', [for (final r in w.top) (r.name, r.amount, '· ${formatQty(r.qty)}')], empty: 'No sales this week'),
        ),
        pair(
          bars('Items that stood out', [for (final r in w.risers) (r.name, r.amount, r.before != 0 ? '+${jsText(jsRound(r.growth))}%' : '· new')], empty: 'Nothing stood out', more: [
            if (w.fallers.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text('Slowed down', style: t.textTheme.titleMedium),
              NamedBars([for (final r in w.fallers) (r.name, r.amount, '-${jsText(jsRound(r.growth.abs()))}%')], money: st.money),
            ],
          ]),
          bars('Team performance', [for (final (n, c, a) in w.staff) (n, a, '· ${countOf(c, 'sale')}')], more: [
            if (w.payments.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text('Payment methods', style: t.textTheme.titleMedium),
              NamedBars([for (final (n, a) in w.payments) (n, a, '')], money: st.money),
            ],
          ]),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(onPressed: () => context.go('/reports'), child: const Text('The summary pops up at the start of each week. More detail in Reports')),
        ),
      ]),
    );
  }
}

/// Names with their amounts and a bar for each, the longest for the largest
class NamedBars extends StatelessWidget {
  const NamedBars(this.rows, {super.key, required this.money});
  final List<(String, double, String)> rows;
  final String Function(num) money;
  @override
  Widget build(BuildContext context) {
    final most = rows.fold<double>(1, (a, r) => math.max(a, r.$2));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final (name, v, note) in rows)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Expanded(child: Text(name, maxLines: 2, overflow: TextOverflow.ellipsis)),
              const SizedBox(width: 8),
              Text('${money(v)}${note.isEmpty ? '' : ' $note'}', style: const TextStyle(fontWeight: FontWeight.w600)),
            ]),
            const SizedBox(height: 3),
            ExcludeSemantics(child: LinearProgressIndicator(value: (v / most).clamp(0, 1).toDouble(), minHeight: 6)),
          ]),
        ),
    ]);
  }
}

/// Seven days side by side: this week's bar beside the week before's
class WeekBars extends StatelessWidget {
  const WeekBars(this.days, {super.key, required this.money, this.height = 150});
  final List<(String, double, double)> days;
  final String Function(num) money;
  final double height;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), now = t.colorScheme.primary, then = t.colorScheme.outlineVariant;
    final most = days.fold<double>(1, (a, x) => math.max(a, math.max(x.$2, x.$3)));
    Widget bar(double v, Color c) => Flexible(
          child: Container(
            constraints: const BoxConstraints(maxWidth: 18),
            height: v <= 0 ? 1 : math.max(3, height * v / most),
            decoration: BoxDecoration(color: c, borderRadius: const BorderRadius.vertical(top: Radius.circular(3))),
          ),
        );
    Widget key(Color c, String l) => Row(mainAxisSize: MainAxisSize.min, children: [Container(width: 10, height: 10, color: c), const SizedBox(width: 6), Text(l, style: t.textTheme.bodySmall)]);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Wrap(spacing: 16, children: [key(now, 'This week'), key(then, 'Week before')]),
      const SizedBox(height: 8),
      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        for (final (d, a, b) in days)
          Expanded(
            child: Tooltip(
              triggerMode: TooltipTriggerMode.tap,
              message: '$d: ${money(a)}\nWeek before: ${money(b)}',
              child: Column(children: [
                SizedBox(
                  height: height,
                  child: Row(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [bar(a, now), const SizedBox(width: 2), bar(b, then)]),
                ),
                const SizedBox(height: 4),
                Text(d, style: t.textTheme.bodySmall),
              ]),
            ),
          ),
      ]),
    ]);
  }
}
