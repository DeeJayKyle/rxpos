// Dashboard cards about today and the stock (src/components/ProDashCards.tsx and StockControls.tsx): what needs a look,
// sales by staff, who is in, Mobile Money to match, the stock controls and what to sell first.
import '../../../core/rules/pro_look.dart';
import '../../auth/presentation/account_menu.dart' show faceOf;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/rules/show_date.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/day_board.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/stock_control.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import 'stock_conflicts.dart';
import '../application/stock_watch.dart';
import '../../auth/application/session_controller.dart';

/// 2:05 PM
String clockTime(String iso) {
  final d = DateTime.tryParse(iso)?.toLocal();
  if (d == null) return '';
  return '${d.hour % 12 == 0 ? 12 : d.hour % 12}:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

/// A card with its heading, what stands beside it, and the rows under it.
class BoardCard extends StatelessWidget {
  const BoardCard({super.key, required this.title, required this.icon, this.trailing, required this.children});
  final String title;
  final IconData icon;
  final Widget? trailing;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: EdgeInsets.fromLTRB(14, trailing is TextButton ? 6 : 14, 14, 14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            Icon(icon, size: 18, color: t.colorScheme.tertiary),
            const SizedBox(width: 8),
            Expanded(child: Text(title, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
            ?trailing,
          ]),
          const SizedBox(height: 6),
          ...children,
        ]),
      ),
    );
  }
}

Widget _quiet(BuildContext c, String text) => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(text, style: Theme.of(c).textTheme.bodyMedium?.copyWith(color: Theme.of(c).colorScheme.onSurfaceVariant)));

typedef LookAt = ({String label, int count, String to, bool danger, bool info});

/// Everything that needs someone, the urgent first; only what has a count shows
class AlertCentreCard extends StatelessWidget {
  const AlertCentreCard({super.key, required this.items});
  final List<LookAt> items;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), shown = items.where((x) => x.count > 0).toList();
    return BoardCard(
      title: 'Needs a look',
      icon: Icons.notifications_active_outlined,
      trailing: shown.isEmpty ? null : Text('${shown.fold(0, (a, x) => a + x.count)}', style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: context.tones.warn)),
      children: [
        if (shown.isEmpty) _quiet(context, 'Nothing needs a look right now.'),
        for (final x in shown)
          InkWell(
            key: ValueKey('look-${x.label}'),
            onTap: () => context.go(x.to),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 48),
              child: Row(children: [
                ConstrainedBox(
                  constraints: const BoxConstraints(minWidth: 40),
                  child: Text('${x.count}', style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: x.danger ? t.colorScheme.error : x.info ? context.tones.info : context.tones.warn)),
                ),
                const SizedBox(width: 8),
                Expanded(child: Text(x.label)),
                Icon(Icons.chevron_right, size: 20, color: t.colorScheme.onSurfaceVariant),
              ]),
            ),
          ),
      ],
    );
  }
}

/// A person's own picture (Appearance → You), else their initials in their own colour
class StaffFace extends ConsumerWidget {
  const StaffFace(this.name, {super.key});
  final String name;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final words = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty);
    return ExcludeSemantics(
      child: switch (faceOf(ref, '${(ref.watch(tableProvider('users')).value ?? const []).where((u) => u['name'] == name).firstOrNull?['id']}')) {
        final ImageProvider photo => CircleAvatar(radius: 16, backgroundImage: photo),
        null => CircleAvatar(radius: 16, backgroundColor: HSLColor.fromAHSL(1, staffHue(name).toDouble(), .7, .92).toColor(),
            child: Text(words.take(2).map((w) => w.characters.first).join().toUpperCase(), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: HSLColor.fromAHSL(1, staffHue(name).toDouble(), .55, .28).toColor()))),
      },
    );
  }
}

String _targetTold = ''; // the day the target's message was shown

/// Sales by staff today, with the day's target (Settings)
class StaffBoardCard extends ConsumerWidget {
  const StaffBoardCard({super.key, required this.branch, required this.settings});
  final String branch;
  final PharmacySettings settings;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context), day = today(), rows = staffBoard(ref.watch(recentSalesProvider(1)).value ?? const [], day, branch: branch);
    final target = num0(settings.raw['salesTarget']), total = rows.fold<double>(0, (a, r) => a + r.total), hit = target > 0 && total >= target;
    if (hit && _targetTold != day) {
      _targetTold = day;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (context.mounted) say(context, 'Today’s target of ${settings.money(target)} is reached.');
      });
    }
    return BoardCard(
      title: 'Sales by staff today',
      icon: Icons.emoji_events_outlined,
      children: [
        if (target > 0) ...[
          Text(hit ? 'Target reached' : '${(total / target * 100).round()}% of ${settings.moneyShort(target)}', style: t.textTheme.bodySmall?.copyWith(color: hit ? context.tones.ok : null, fontWeight: FontWeight.w600)),
          const SizedBox(height: 4),
          LinearProgressIndicator(value: (total / target).clamp(0, 1).toDouble(), minHeight: 8, borderRadius: BorderRadius.circular(4), semanticsLabel: 'Today’s target'),
          const SizedBox(height: 6),
        ],
        if (rows.isEmpty) _quiet(context, 'No sales yet today.'),
        for (final r in rows)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(children: [
              StaffFace(r.name),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text.rich(TextSpan(children: [TextSpan(text: r.name, style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: '  ${r.n} sale${r.n == 1 ? '' : 's'}', style: t.textTheme.bodySmall)])),
                  const SizedBox(height: 4),
                  LinearProgressIndicator(value: r.share.clamp(.04, 1).toDouble(), minHeight: 6, borderRadius: BorderRadius.circular(3), color: r.leader ? context.tones.warn : null),
                ]),
              ),
              const SizedBox(width: 10),
              Text(settings.money(r.total), style: const TextStyle(fontWeight: FontWeight.w700)),
            ]),
          ),
      ],
    );
  }
}

/// Who opened a shift today: still in, or gone home
class WhoIsInCard extends ConsumerWidget {
  const WhoIsInCard({super.key, required this.branch});
  final String branch;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final list = whoIsIn(ref.watch(tableProvider('shifts')).value ?? const [], today(), branch: branch);
    return BoardCard(
      title: 'Who is in today',
      icon: Icons.groups_outlined,
      trailing: TextButton(onPressed: () => context.go('/shifts'), child: const Text('Shifts')),
      children: [
        if (list.isEmpty) _quiet(context, 'Nobody has started a shift today.'),
        for (final w in list)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: Badge(smallSize: 10, backgroundColor: w.isIn ? context.tones.ok : Theme.of(context).disabledColor, child: StaffFace(w.name)),
            title: Text(w.name, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(w.isIn ? 'In since ${clockTime(w.since)}' : 'Left at ${clockTime(w.left ?? '')}'),
          ),
      ],
    );
  }
}

/// Today's Mobile Money, to match with the network's statement
class MomoMatchCard extends ConsumerWidget {
  const MomoMatchCard({super.key, required this.settings});
  final PharmacySettings settings;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context), m = momoCheck(ref.watch(recentSalesProvider(1)).value ?? const [], today());
    Widget part(Color c, String text) => Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.circle, size: 10, color: c), const SizedBox(width: 6), Flexible(child: Text(text))]);
    return BoardCard(
      title: 'Mobile Money today',
      icon: Icons.phone_android,
      trailing: Text(settings.money(m.total), style: const TextStyle(fontWeight: FontWeight.w800)),
      children: [
        if (m.n == 0)
          _quiet(context, 'No Mobile Money sales yet today.')
        else ...[
          Wrap(spacing: 14, runSpacing: 4, children: [
            part(context.tones.ok, '${m.confirmed} confirmed by the network'),
            part(context.tones.warn, '${m.typed} typed by staff'),
            part(t.colorScheme.error, '${m.noRef} with no reference'),
          ]),
          if (m.toCheck.isNotEmpty) _quiet(context, 'Match these against the Mobile Money statement:'),
          for (final s in m.toCheck.take(6))
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              onTap: () => context.go('/sales?q=${Uri.encodeComponent('${s['number'] ?? ''}')}'),
              title: Text('${s['number'] ?? 'Sale'} · ${clockTime('${s['date']}')} · ${s['cashier'] ?? ''}'),
              subtitle: '${(s['momo'] as Map?)?['txid'] ?? ''}'.isEmpty
                  ? Text('No reference', style: TextStyle(color: t.colorScheme.error))
                  : Text('Reference ${(s['momo']! as Map)['txid']}'),
              trailing: Text(settings.money(num0(s['total'])), style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
        ],
      ],
    );
  }
}

/// Hand losses against the cost of sales, deliveries against sales, and what needs someone. [noticesOnly]: just what
/// needs action, or nothing, for a dashboard without this card, so a warning is never hidden with it.
class StockControlsCard extends ConsumerWidget {
  const StockControlsCard({super.key, required this.data, required this.expired, required this.low, this.noticesOnly = false});
  final PharmacyData data;
  final int expired, low;
  final bool noticesOnly;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final w = ref.watch(stockWatchProvider).value;
    if (w == null) return const SizedBox.shrink();
    final t = Theme.of(context), money = data.settings.money, can = ref.watch(permissionsProvider).value ?? const <String>{};
    final orders = [for (final o in ref.watch(tableProvider('purchaseOrders')).value ?? const <Map<String, Object?>>[]) if (('${o['branchId'] ?? ''}'.isEmpty ? 'main' : o['branchId']) == data.branch) o];
    final requests = can.contains('approve') ? orders.where((o) => o['status'] == 'Requested').toList() : const <Map<String, Object?>>[];
    final by = {for (final r in requests) if ('${r['requestedBy'] ?? ''}'.isNotEmpty) '${r['requestedBy']}'}.join(', ');
    final orderDay = low > 0 && orderDue(data.settings.raw, today(), orders) != null, expiryDue = expired > 0 && !w.expiryActed, gap = w.gap;
    final lots = {for (final o in w.short) o.batchId ?? '': data.stock.batchesOf(o.productId).where((b) => b.id == o.batchId).firstOrNull?.batch ?? ''};
    Widget notice(String id, IconData icon, String text, String action, String to, {bool info = false, Widget? extra}) => Container(
          key: ValueKey('stock-$id'),
          margin: const EdgeInsets.only(top: 6),
          padding: const EdgeInsets.fromLTRB(12, 8, 4, 4),
          decoration: BoxDecoration(color: (info ? context.tones.info : context.tones.warn).withValues(alpha: .1), borderRadius: BorderRadius.circular(8)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, size: 18, color: info ? context.tones.info : context.tones.warn),
            const SizedBox(width: 8),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(text), ?extra, TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => context.go(to), child: Text(action))])),
          ]),
        );
    final notices = [
      if (w.short.isNotEmpty)
        notice('oversold', Icons.inventory_2_outlined,
            'Sold more than was in stock (${w.short.length} batch${w.short.length == 1 ? '' : 'es'}). This happens when two devices sell the last packs while one of them is offline. Count ${w.short.length == 1 ? 'it' : 'them'} to put the stock right.\n'
            '${w.short.take(5).map((o) => '${data.byId[o.productId]?.name ?? 'A medicine'}${(lots[o.batchId ?? ''] ?? '').isEmpty ? '' : ' batch ${lots[o.batchId ?? '']}'} is at ${formatQty(o.balance)}: ${soldByText(o.sales)}').join('\n')}',
            'Count stock', '/stock-count', extra: TextButton(key: const Key('conflicts'), onPressed: () => showAppDialog<void>(context: context, builder: (_) => const StockConflictsDialog()), child: const Text('Review and put right'))),
      if (requests.isNotEmpty)
        notice('requests', Icons.assignment_outlined, '${requests.length} stock request${requests.length == 1 ? '' : 's'} waiting for your approval (${by.isEmpty ? 'staff' : by}).', 'Review', '/reorder?tab=orders', info: true),
      if (gap != null)
        notice('gap', Icons.local_shipping_outlined, '${gap.never ? 'No delivery has been recorded' : 'No delivery recorded since ${showDate(gap.since)}'} (${gap.days} days, ${gap.sales} items sold since). Have all deliveries been entered?', 'Add Stock', '/add-stock'),
      if (orderDay)
        notice('order', Icons.assignment_outlined, 'This week’s order is due: $low medicine${low == 1 ? ' is' : 's are'} at or below the reorder level. Nothing is sent until you send it.', 'Review and draft the orders', '/reorder', info: true),
      if (expiryDue)
        notice('expiry', Icons.event_busy_outlined, 'Monthly expiry check: $expired medicine${expired == 1 ? ' has' : 's have'} expired stock on the shelf, and nothing was written off or returned in the last $expiryCheckDays days.', 'Write off or return it', '/expiry'),
    ];
    if (noticesOnly && notices.isEmpty) return const SizedBox.shrink();
    final sh = w.shrink, pct = sh.pct, high = pct != null && pct > shrinkTarget;
    String worst(Map<String, double> m, String Function(String) say) => ((m.entries.where((e) => e.value < 0).toList()..sort((a, b) => a.value.compareTo(b.value))).take(3)).map((e) => '${say(e.key)} ${money(-e.value)}').join(' · ');
    final why = worst(sh.byReason, (k) => reasonLabel(k == 'none' ? '' : k)), people = worst(sh.byPerson, (k) => k);
    final bought = w.weeks.fold<double>(0, (a, x) => a + x.bought), sold = w.weeks.fold<double>(0, (a, x) => a + x.sold);
    final top = w.weeks.fold<double>(1, (a, x) => [a, x.bought, x.sold].reduce((p, q) => p > q ? p : q));
    return BoardCard(
      title: noticesOnly ? 'Stock needs a look' : 'Stock controls',
      icon: Icons.shield_outlined,
      trailing: TextButton(onPressed: () => context.go('/stock-card'), child: const Text('Stock card')),
      children: [
        ...notices,
        if (!noticesOnly) ...[
          const SizedBox(height: 10),
          Text('Shrinkage this month', style: t.textTheme.bodySmall),
          Text(pct == null ? '—' : '${tidy(pct)}%', key: const Key('shrinkage'), style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800, color: high ? t.colorScheme.error : context.tones.ok)),
          Text('of the cost of sales; aim for $shrinkTarget% or less', style: t.textTheme.bodySmall),
          Text('${money(sh.lost)} taken off by counts, adjustments, edits and write-offs${sh.found > 0 ? ', ${money(sh.found)} found' : ''}; ${money(sh.sold)} sold at cost'),
          if (why.isNotEmpty) Text('Why: $why', style: t.textTheme.bodySmall),
          if (people.isNotEmpty) Text('By: $people', style: t.textTheme.bodySmall),
          const SizedBox(height: 12),
          Text('Deliveries against the cost of sales, last $weeksShown weeks: ${money(bought)} received, ${money(sold)} sold${sold > 0 && bought < sold * .6 ? '. Much less is coming in than going out: is every delivery entered?' : ''}'),
          const SizedBox(height: 8),
          Semantics(
            label: 'Weekly deliveries and cost of sales',
            child: SizedBox(
              height: 90,
              child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                for (final x in w.weeks)
                  Expanded(
                    child: Tooltip(
                      message: 'Week of ${x.week}: received ${money(x.bought)}, sold ${money(x.sold)} at cost',
                      child: Row(crossAxisAlignment: CrossAxisAlignment.end, mainAxisAlignment: MainAxisAlignment.center, children: [
                        for (final (v, c) in [(x.bought, context.tones.ok), (x.sold, context.tones.warn)])
                          Flexible(child: Container(margin: const EdgeInsets.symmetric(horizontal: 1), constraints: const BoxConstraints(maxWidth: 14), height: 2 + 86 * (v < 0 ? 0 : v / top), color: c)),
                      ]),
                    ),
                  ),
              ]),
            ),
          ),
          const SizedBox(height: 6),
          Wrap(spacing: 14, children: [
            for (final (label, c) in [('Received', context.tones.ok), ('Sold (at cost)', context.tones.warn)])
              Row(mainAxisSize: MainAxisSize.min, children: [Container(width: 12, height: 12, color: c), const SizedBox(width: 6), Text(label, style: t.textTheme.bodySmall)]),
          ]),
        ],
      ],
    );
  }
}

/// The batches in stock that expire soonest, with their shelf
class SellFirstCard extends StatelessWidget {
  const SellFirstCard({super.key, required this.soon, required this.warn, required this.settings, required this.money});
  final List<(Product, BatchStock, int)> soon;
  final int warn;
  final PharmacySettings settings;
  final bool money;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return BoardCard(
      title: 'Sell these first',
      icon: Icons.event_outlined,
      trailing: TextButton(onPressed: () => context.go('/expiry'), child: const Text('All')),
      children: [
        Text(soon.isEmpty ? 'Nothing expires within $warn days.' : 'Expiring within $warn days: put them at the front of the shelf and offer them first.', style: t.textTheme.bodySmall),
        for (final (p, b, days) in soon.take(8))
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                  Text('batch ${b.batch.isEmpty ? '—' : b.batch}${'${p.raw['shelf'] ?? ''}'.isEmpty ? '' : ' · shelf ${p.raw['shelf']}'}', style: t.textTheme.bodySmall),
                ]),
              ),
              const SizedBox(width: 8),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text(days == 0 ? 'today' : '$days day${days == 1 ? '' : 's'}', style: TextStyle(fontWeight: FontWeight.w700, color: days <= 30 ? t.colorScheme.error : context.tones.warn)),
                Text('${formatQty(b.qty)} left${money ? ' · ${settings.money(b.qty * (b.cost != 0 ? b.cost : p.cost))}' : ''}', style: t.textTheme.bodySmall),
              ]),
            ]),
          ),
      ],
    );
  }
}

const _monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/// This year's sales month by month, the newest first
class MonthlySalesCard extends StatelessWidget {
  const MonthlySalesCard({super.key, required this.of, required this.money});

  /// (sales, total) of a month (YYYY-MM)
  final (int, double) Function(String month) of;
  final String Function(num) money;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), now = DateTime.now();
    final rows = [for (var m = now.month; m >= 1; m--) (_monthNames[m - 1], of('${now.year}-${m.toString().padLeft(2, '0')}'))];
    final top = rows.fold<double>(1, (a, r) => r.$2.$2 > a ? r.$2.$2 : a);
    return BoardCard(title: 'Total monthly sales · ${now.year}', icon: Icons.calendar_month_outlined, children: [
      for (final (name, (n, total)) in rows)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Expanded(child: Text.rich(TextSpan(children: [TextSpan(text: name, style: const TextStyle(fontWeight: FontWeight.w600)), TextSpan(text: '  ${formatQty(n)} sale${n == 1 ? '' : 's'}', style: t.textTheme.bodySmall)]))),
              Text(money(total), style: const TextStyle(fontWeight: FontWeight.w700)),
            ]),
            const SizedBox(height: 4),
            LinearProgressIndicator(value: (total / top).clamp(0, 1).toDouble(), minHeight: 5, borderRadius: BorderRadius.circular(3)),
          ]),
        ),
    ]);
  }
}

/// Home for someone without "See the Dashboard": the pages they may open
class PlainHome extends StatelessWidget {
  const PlainHome({super.key, required this.can, required this.greeting});
  final Set<String> can;
  final Widget greeting;
  static const _links = [
    ('/pos', 'Sell', Icons.point_of_sale, ['pos.sell']), ('/sales', 'My receipts today', Icons.receipt_long_outlined, ['pos.sell', 'sales.view']), ('/inventory', 'Stock', Icons.medication_outlined, ['inventory.view']),
    ('/customers', 'Customers', Icons.people_outline, ['customers']), ('/prescriptions', 'Prescriptions', Icons.assignment_outlined, ['prescriptions']), ('/shifts', 'My shift', Icons.schedule, ['shifts']),
  ];
  @override
  Widget build(BuildContext context) => PageFrame(
        title: '',
        scroll: true,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          greeting,
          const SizedBox(height: 12),
          BoardCard(title: 'Shortcuts', icon: Icons.apps, children: [
            for (final (to, label, icon, perms) in _links)
              if (perms.any(can.contains))
                ListTile(key: ValueKey('home-$to'), contentPadding: EdgeInsets.zero, leading: Icon(icon), title: Text(label), trailing: const Icon(Icons.chevron_right), onTap: () => context.go(to)),
          ]),
        ]),
      );
}
