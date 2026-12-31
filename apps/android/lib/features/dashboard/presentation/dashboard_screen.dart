import 'package:rxpos/core/theme/themes.dart' show TonesOfContext;
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/rules/kits.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/sale_list.dart';
import '../../../core/entities/sale.dart';
import '../../../core/rules/day_board.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/sync/older_history.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/stock.dart';
import '../../auth/application/session_controller.dart';
import '../../sales_history/presentation/held_sales.dart' show ageText, isOldDraft;
import '../../../core/presentation/charts.dart';
import '../domain/figures.dart';
import '../domain/insights.dart';
import 'bento_row.dart';
import 'dash_extras.dart';
import 'dashboard_panels.dart';
import 'sale_checks.dart';
import 'clean_parts.dart';
import 'day_cards.dart';
import '../application/stock_watch.dart';
import '../../madeup/madeup.dart';
import '../../purchases/application/levels_due.dart';
import '../domain/clean_dashboard.dart';
import '../domain/home_layout.dart';
import '../../../core/theme/behaviour.dart';
import 'home_screen.dart';
import '../../../core/data/device_settings.dart';
import '../../storage/presentation/storage_screen.dart';
import '../../../core/presentation/page_menu.dart' show registerPageMenu;

/// Home (src/pages/Dashboard.tsx): the figures of a period, the charts and lists this device chose, and what needs
/// someone. Its sales and money need "Sales and money on the Dashboard"; without "See the Dashboard" Home is a greeting
/// and shortcuts.
class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});
  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  String _topBy = 'amount';

  // the figures are worked out again only when their records change, not when a card is moved or a chip pressed
  List<Object?> _of = const [];
  late List<Sale> _long;
  late Figures _figures;
  Figures _figuresOf(List<Sale> sales, List<Map<String, Object?>> expenses, List<Map<String, Object?>> purchases, Map<String, List<Map<String, Object?>>> older, String branch) {
    final key = [sales, expenses, purchases, older, branch, today()];
    if (key.length != _of.length || [for (var i = 0; i < key.length; i++) i].any((i) => i < 4 ? !identical(key[i], _of[i]) : key[i] != _of[i])) {
      _of = key;
      _long = [...sales, ...?older['sales']?.map(Sale.fromRecord)];
      _figures = Figures.of(_long, [...expenses, ...?older['expenses']], branch: branch, purchases: [...purchases, ...?older['purchases']]);
    }
    return _figures;
  }

  @override
  Widget build(BuildContext context) {
    final data = ref.watch(pharmacyProvider).value;
    final session = ref.watch(sessionControllerProvider).value;
    final perms = ref.watch(permissionsProvider).value;
    final settings = data?.settings ?? ref.watch(settingsProvider).value;
    if (settings == null || perms == null) return const PageSkeleton();
    final can = perms, s = settings;
    final greeting = GreetingCard(pharmacy: s.name, name: session?.userName ?? '', canSell: can.contains('pos.sell'));
    // who it is and New sale at once; the figures follow when the sales have been read
    Widget first() => PageFrame(title: '', scroll: true, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          RiseIn(index: 0, child: SizedBox(width: double.infinity, child: greeting)),
          const SizedBox(height: 12),
          const SizedBox(key: Key('figures-coming'), height: 320, child: PageSkeleton()),
        ]));
    if (!can.contains('dashboard')) return data == null ? first() : PlainHome(can: can, greeting: greeting);
    final saleList = ref.watch(saleListProvider);
    final expenses = ref.watch(tableProvider('expenses')).value;
    final purchases = ref.watch(tableProvider('purchases')).value ?? const [];
    if (data == null || saleList == null || expenses == null) return first();
    final canMoney = can.contains('dashboard.sales');
    final layout = DashLayout.parse(ref.watch(deviceValueProvider('dash')).value, money: canMoney);
    // the dashboard as a home screen (This device → Extras): its own widgets, in its own order
    final atHome = ref.watch(behaviourProvider).home;
    final catalogue = homeCatalogue([for (final w in dashWidgets) (w.$1, w.$2)], money: canMoney, sales: salesCards), home = HomeLayout.of(catalogue, layout.home);
    bool shows(String id) => atHome ? home.order.contains(id) : layout.shown.contains(id);
    void save(String v) => ref.read(deviceValueProvider('dash').notifier).set(v);
    void choose() => showEditWidgets(context, layout, save, money: canMoney);
    // the figure cards: the whole amount, or short (UGX 152K) when This device → Amounts says so (1.14.1)
    final shortAmounts = ref.watch(deviceValueProvider(amountStyleKey)).value == 'short';
    String cardAmount(num v) => shortAmounts ? s.moneyShort(v) : s.money(v);
    final period = layout.period, isToday = period == 'today', day = today();
    // one period for the whole page: days up to a month, months for anything longer
    final monthly = const {'6m', '12m', 'ytd'}.contains(period), chartMonths = period == '12m' || period == 'ytd' ? 12 : 6;
    final yearMonths = DateTime.now().month < 6 ? 6 : DateTime.now().month; // January to now, at least six months
    // a period that starts before this device's history: the older part comes from the cloud, and the page says so
    // while it is missing
    final asked = !canMoney
        ? const <String>[]
        : ([
            if (!isToday) periodRange(period).prevFrom,
            if (shows('monthly')) '${day.substring(0, 4)}-01-01',
            if (shows('salesexp')) '${lastMonths(yearMonths).first}-01',
            if (shows('chart') && monthly) '${lastMonths(chartMonths).first}-01',
          ]..sort());
    final older = asked.isEmpty ? null : ref.watch(olderHistoryProvider((from: asked.first, tables: 'sales,expenses,purchases', has: '')));
    final f = _figuresOf(saleList, expenses, purchases, older?.records ?? const {}, data.branch);
    final pf = periodFigures(f.byDay, period);
    final c = pf.cur, pv = pf.prev, vs = vsWords[period]!.replaceFirst('vs ', '');
    final branchRows = ref.watch(tableProvider('branches')).value ?? const [];
    final multiBranch = branchRows.length > 1; // expenses are pharmacy-wide
    final branchName = multiBranch ? '${branchRows.where((b) => b['id'] == data.branch).firstOrNull?['name'] ?? 'Main branch'} · ' : '';
    final range = pf.range, words = periodWords[period]!, span = 'from=${range.from}&to=${range.to}';
    final drafts = data.drafts.where((x) => x.kind != 'desk' && (session?.role != 'cashier' || x.userId == session?.userId)).toList();
    final oldDrafts = drafts.where(isOldDraft).toList();
    final oldest = drafts.isEmpty ? null : drafts.reduce((a, b) => a.startedAt.compareTo(b.startedAt) <= 0 ? a : b);
    final stocked = data.products.where((p) => data.stockOf(p.id) > 0).toList();
    final low = stocked.where((p) => isLowStock(p, data.stockOf(p.id))).length;
    final warn = s.expiryWarnDays.round();
    final exp = expiryBatches(stocked, data.stock.batchesOf, data.stockOf, warn);
    final value = stockValue(stocked, data.stock.batchesOf);
    final soonN = exp.soon.map((x) => x.$1.id).toSet().length, expiredN = exp.expired.map((x) => x.$1.id).toSet().length;
    final draftsTo = drafts.any((x) => x.kind == 'delivery') && (oldDrafts.any((x) => x.kind == 'delivery') || !drafts.any((x) => x.kind == 'sale')) ? '/purchases?tab=drafts' : '/sales';
    final reports = can.contains('reports'), spends = can.contains('finance') || reports;
    final salesTo = reports || can.contains('reports.lines') ? '/reports?tab=lines&$span' : '/sales?$span';
    final lowKits = [for (final k in data.tillKits) if (k.canMake != null && k.canMake! <= 3) k];
    String? dayWords(num n, String Function(num) say) => n > 0 ? '${say(n)} $vs' : null;
    List<(String, Color, Map<String, double>)> series() => [
          ('Sales', moneyInOf(context), {for (final e in f.byMonth.entries) e.key: e.value.total}),
          if (reports) ('Purchases', purchasesColorOf(context), f.purchasesByMonth),
          if (spends) ('Expenses', expensesColorOf(context), {for (final e in f.byMonth.entries) e.key: e.value.expenses}),
          if (reports) ('Gross profit', profitColorOf(context), {for (final e in f.byMonth.entries) e.key: e.value.grossProfit}),
        ];
    final stockCard = reports || can.contains('stock.adjust');

    final cs = Theme.of(context).colorScheme;
    Widget? card(String id) => switch (id) {
          'figures' => StatGrid(ledger: true, children: [
              StatCard(slot: 0, label: isToday ? 'Today\'s sales' : 'Sales', value: cardAmount(c.total), full: s.money(c.total), sub: dayWords(pv.total, s.money), icon: Icons.payments_outlined, onTap: () => context.go(salesTo)),
              if (spends)
                StatCard(slot: 1, label: isToday ? 'Today\'s expenses' : 'Expenses', value: cardAmount(c.expenses), full: s.money(c.expenses), sub: multiBranch ? 'the whole pharmacy' : null, icon: Icons.account_balance_wallet_outlined,
                    color: context.tones.warn, onTap: () => context.go('/expenses')),
              StatCard(slot: 2, label: 'Soon expiring', value: '$soonN', sub: 'within $warn days${expiredN > 0 ? ', and $expiredN expired' : ''}', icon: Icons.event_outlined, color: soonN > 0 ? Theme.of(context).colorScheme.error : null, onTap: () => context.go('/expiry')),
              if (can.contains('users.manage'))
                StatCard(slot: 3, label: 'Staff accounts', value: '${(ref.watch(tableProvider('users')).value ?? const []).length}', sub: 'people who can sign in', icon: Icons.people_outline, onTap: () => context.go('/users')),
            ]),
          'totals' => StatGrid(children: [
              StatCard(label: 'Products', value: formatQty(data.products.length), icon: Icons.medication_outlined, onTap: () => context.go('/medicines')),
              if (canMoney) ...[
                StatCard(label: 'Inventory value', value: cardAmount(value.value), full: s.money(value.value), sub: value.expired > 0 ? 'at cost; ${s.money(value.expired)} expired is left out' : 'at cost', icon: Icons.paid_outlined, onTap: () => context.go('/inventory')),
                if (reports)
                  StatCard(label: isToday ? 'Gross profit today' : 'Gross profit', value: cardAmount(c.grossProfit), full: s.money(c.grossProfit), sub: c.total > 0 ? '${(c.grossProfit / c.total * 100).round()}% of sales' : null, icon: Icons.trending_up, color: context.tones.violet,
                      onTap: () => context.go('/reports?tab=profit&$span')),
                StatCard(label: 'Transactions', value: formatQty(c.count), sub: dayWords(pv.count, formatQty), icon: Icons.receipt_long_outlined, color: context.tones.info, onTap: () => context.go('/sales?$span')),
              ],
            ]),
          'monthly' => MonthlySalesCard(money: s.money, of: (m) => (f.month(m).count, f.month(m).total)),
          'salesexp' => Card(margin: EdgeInsets.zero, child: Padding(padding: const EdgeInsets.all(12), child: MonthLines(title: 'Sales vs expenses', months: yearMonths, money: s.money, monthKeys: lastMonths, series: series()))),
          'chart' => Card(margin: EdgeInsets.zero, child: Padding(padding: const EdgeInsets.all(12), child: monthly
              ? MonthLines(months: chartMonths, money: s.money, monthKeys: lastMonths, series: series())
              : DailyTrend(days: chartDays(period), byDay: {for (final e in f.byDay.entries) e.key: e.value.total}, counts: {for (final e in f.byDay.entries) e.key: e.value.count.toDouble()}, keysFor: lastDays, money: s.money,
                  onDay: (k) => context.go('/sales?from=$k&to=$k')))),
          'health' => HealthCard(health: stockHealth(data.products, data.stock.batchesOf, data.stockOf, warn: warn), rows: [
              if (canMoney) ('Stock value', s.money(value.value), 'at cost, expired not included', '/inventory'),
              ('Low stock', '$low', 'at or below the reorder level', '/inventory?filter=low'),
              ('Soon expiring', '$soonN', 'within $warn days', '/expiry'),
              ('Expired', '$expiredN', expiredN == 0 ? 'nothing expired in stock' : 'in stock: return or write off', '/expiry?tab=expired'),
              if (drafts.isNotEmpty) ('Open drafts', '${drafts.length}', oldDrafts.isNotEmpty ? '${oldDrafts.length} waiting too long · oldest ${ageText(oldest!.startedAt)}' : 'held sales and deliveries', draftsTo),
            ]),
          'top' => TopMedicinesCard(top: topMedicines(_long, range.from, range.to, branch: data.branch, by: _topBy, limit: 10), words: words, by: _topBy, onBy: (v) => setState(() => _topBy = v), money: s.money, canProfit: reports,
              onOne: reports ? (name) => context.go('/reports?tab=lines&$span&medicine=${Uri.encodeComponent(name)}') : null, onAll: reports ? () => context.go('/reports?tab=products&$span') : null),
          'recent' => RecentSalesCard(sales: (saleList.where((x) => x.branchId == data.branch && x.status != 'refunded').toList()..sort((a, b) => b.date.compareTo(a.date))).take(5).toList(), settings: s),
          'checks' => can.contains('audit') && (ref.watch(tableProvider('anomalies')).value ?? const []).any((a) => a['reviewed'] != true) ? SaleChecksCard(branch: data.branch, money: s.money) : null,
          'stockctl' => stockCard ? StockControlsCard(data: data, expired: expiredN, low: low) : null,
          'sellfirst' => SellFirstCard(soon: exp.soon, warn: warn, settings: s, money: canMoney),
          'alertcentre' => () {
              final logs = ref.watch(tableProvider('tempLogs')).value ?? const [], yesterday = localDate(DateTime.now().subtract(const Duration(days: 1)));
              final unpaid = can.contains('stock.receive') || can.contains('finance')
                  ? purchases.where((p) => ('${p['branchId'] ?? ''}'.isEmpty ? mainBranch : p['branchId']) == data.branch && num0(p['total']) - num0(p['paid'] ?? p['total']) > .5).length
                  : 0;
              final receive = can.contains('stock.receive');
              LookAt look(String label, int count, String to, {bool danger = false, bool info = false}) => (label: label, count: count, to: to, danger: danger, info: info);
              return AlertCentreCard(items: [
                look('Expired batches still in stock', expiredN, '/expiry', danger: true),
                if (receive) look('Out of stock (medicines you keep)', data.products.where((p) => p.reorder > 0 && data.stockOf(p.id) <= 0).length, '/reorder', danger: true),
                look('Fridge and room temperature not logged today', tempsMissing(logs, data.branch, day) ? 1 : 0, '/storage'),
                look('Yesterday is not closed', yesterdayOpen(ref.watch(tableProvider('dayCloses')).value ?? const [], ref.watch(tableProvider('sales')).value ?? const [], data.branch, yesterday) ? 1 : 0, '/shifts'),
                look('Expiring soon', soonN, '/expiry'),
                if (receive) look('At or below the reorder level', low, '/reorder'),
                look('Held sales and deliveries waiting too long', oldDrafts.length, draftsTo),
                look('To check in today’s mini stock count', ref.watch(miniLeftProvider), '/stock-count', info: true),
                look('Reorder levels to review', ref.watch(levelsDueProvider).length, '/reorder', info: true),
                look('Supplier invoices not fully paid', unpaid, '/purchases', info: true),
                look('Kits that can be made 3 times or fewer', lowKits.length, '/kits', info: true),
              ]);
            }(),
          'staffboard' => StaffBoardCard(branch: data.branch, settings: s),
          'whosin' => WhoIsInCard(branch: data.branch),
          'momo' => MomoMatchCard(settings: s),
          'busy' => () {
              final w7 = localDate(DateTime.now().subtract(const Duration(days: 6)));
              final from = range.from.compareTo(w7) < 0 ? range.from : w7;
              return BusyHoursCard(sales: saleList, branch: data.branch, from: from, words: from == range.from && !isToday ? (words.startsWith('last') ? 'in the $words' : words) : 'in the last 7 days');
            }(),
          'bento' => BentoRow(byDay: f.byDay, sales: saleList, branch: data.branch, money: s.money, moneyShort: cardAmount, expiring: soonN + expiredN, low: low, can: can),
          'alerts' => StatGrid(children: [
              StatCard(label: 'Low stock', value: '$low', sub: 'in stock, at or below reorder level', icon: Icons.inventory_2_outlined, color: low > 0 ? context.tones.warn : null, onTap: () => context.go('/inventory?filter=low')),
              StatCard(label: 'Soon expiring', value: '$soonN', sub: 'within $warn days', icon: Icons.event_outlined, color: soonN > 0 ? context.tones.warn : null, onTap: () => context.go('/expiry')),
              if (drafts.isNotEmpty)
                StatCard(label: 'Open drafts', value: '${drafts.length}', sub: oldDrafts.isNotEmpty ? '${oldDrafts.length} waiting too long' : 'oldest ${ageText(oldest!.startedAt)}', icon: Icons.pause_circle_outline,
                    color: oldDrafts.isNotEmpty ? Theme.of(context).colorScheme.error : context.tones.warn, onTap: () => context.go(draftsTo)),
              StatCard(label: 'Expired', value: '$expiredN', sub: expiredN == 0 ? 'nothing expired in stock' : 'in stock: return or write off', icon: Icons.gpp_maybe_outlined,
                  color: expiredN > 0 ? Theme.of(context).colorScheme.error : context.tones.ok, onTap: () => context.go('/expiry')),
            ]),
          'promote' => () {
              final promote = data.features['promos'] == false ? const <Insight>[] : promoteToday(insights(data.products, data.stockOf, data.stock.batchesOf, saleList, s));
              if (promote.isEmpty) return null;
              return BoardCard(title: 'Promote today', icon: Icons.campaign_outlined, children: [
                for (final x in promote)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(x.p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${x.staff} · ${x.note}'),
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      Text(s.money(x.p.price)),
                      IconButton(tooltip: 'Share ${x.p.name} on WhatsApp', icon: const Icon(Icons.share_outlined),
                          onPressed: () => launchUrl(Uri.parse('https://wa.me/?text=${Uri.encodeComponent(shareText(x.p, s))}'), mode: LaunchMode.externalApplication)),
                    ]),
                  ),
              ]);
            }(),
          'clock' => const ClockWidget(),
          'w-sales' => () {
              final n = f.byDay[day]?.count ?? 0, sold = f.byDay[day]?.total ?? 0;
              return FigureWidget(label: "Today's sales", value: cardAmount(sold), full: s.money(sold), sub: '${formatQty(n)} sale${n == 1 ? '' : 's'}', icon: Icons.payments_outlined, color: cs.tertiary, onTap: () => context.go('/sales?from=$day&to=$day'));
            }(),
          'w-low' => FigureWidget(label: 'Low stock', value: '$low', sub: 'at or below reorder level', icon: Icons.inventory_2_outlined, color: low > 0 ? context.tones.warn : context.tones.ok, onTap: () => context.go('/inventory?filter=low')),
          'w-expiry' => FigureWidget(label: 'Expiring', value: '${soonN + expiredN}', sub: '$expiredN already expired', icon: Icons.event_outlined, color: expiredN > 0 ? cs.error : soonN > 0 ? context.tones.warn : context.tones.ok, onTap: () => context.go('/expiry')),
          'weather' => data.features['weather'] != false ? const WeatherCard(compact: true) : null,
          _ => null,
        };
    final spans = {for (final w in dashWidgets) w.$1: w.$3};
    registerPageMenu('/', () => [
          if (!atHome) (label: 'Choose cards…', icon: Icons.tune, onTap: choose),
          if (!atHome && layout.sizes.isNotEmpty) (label: 'Cards back to their usual sizes', icon: Icons.restart_alt, onTap: () => save(layout.encode(sizes: const {}))),
          (label: 'New sale', icon: Icons.point_of_sale, onTap: () => context.go('/pos')),
        ]);

    // the dock of main pages: on wide screens, where a phone's bottom bar isn't there
    final dock = [
      for (final (to, label, icon, perm) in const [
        ('/pos', 'Sell', Icons.point_of_sale, 'pos.sell'), ('/inventory', 'Inventory', Icons.medication_outlined, 'inventory.view'), ('/sales', 'Sales', Icons.receipt_long_outlined, 'sales.view'),
        ('/customers', 'Customers', Icons.people_outline, 'customers'), ('/reports', 'Reports', Icons.trending_up, 'reports'),
      ])
        if (can.contains(perm)) (to, label, icon),
    ];
    final docked = atHome && dock.isNotEmpty && MediaQuery.sizeOf(context).width > 760;

    final page = PageFrame(
      title: '',
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        RiseIn(index: 0, child: SizedBox(width: double.infinity, child: greeting)),
        const SizedBox(height: 12),
        if (canMoney) SizedBox(
          width: double.infinity,
          child: SegmentedButton<String>(
            key: const Key('period-chips'),
            showSelectedIcon: false,
            segments: [for (final (k, l) in periods) ButtonSegment(value: k, label: FittedBox(fit: BoxFit.scaleDown, child: Text(l, maxLines: 1, softWrap: false)))],
            selected: {period},
            onSelectionChanged: (v) => save(layout.encode(period: v.first)),
          ),
        ),
        // what the figures cover, in words, and the cards to choose from
        Row(children: [
          Expanded(child: Text('$branchName${words[0].toUpperCase()}${words.substring(1)}${canMoney ? ' · sales incl. tax, refunds left out' : ''}', key: const Key('dash-scope'), style: Theme.of(context).textTheme.bodySmall)),
          if (!atHome) TextButton.icon(key: const Key('choose-cards'), onPressed: choose, icon: const Icon(Icons.tune, size: 18), label: const Text('Choose cards')),
        ]),
        if (older != null && (older.state == OlderState.loading || older.state == OlderState.offline))
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Text('${olderNote(older.state, older.window)}${older.state == OlderState.offline ? '.' : ''} Figures for longer periods are not complete yet.',
                key: const Key('dash-older'), style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: older.state == OlderState.offline ? context.tones.warn : null, fontWeight: FontWeight.w600)),
          ),
        // UI batch 3: What's new after an update (B8), the setup checklist of a new pharmacy (B7)
        if (!(session?.madeUp ?? false)) WhatsNewCard(usedBefore: saleList.any((x) => x.date.length >= 10 && localDate(DateTime.tryParse(x.date)?.toLocal() ?? DateTime.now()).compareTo(day) < 0)),
        if (can.contains('settings.manage') && saleList.length < 100)
          SetupChecklistCard(steps: setupSteps(products: data.products.length, stocked: stocked.isNotEmpty, users: (ref.watch(tableProvider('users')).value ?? const []).length,
              settings: s, tills: (ref.watch(tableProvider('counters')).value ?? const []).length)),
        // recommendation 6 (1.10, as src/pages/Dashboard.jsx): kits that can be made 3 times or fewer, with what holds them back
        if (lowKits.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Material(
              key: const Key('kit-low-alert'),
              color: Colors.orange.withValues(alpha: .12),
              borderRadius: BorderRadius.circular(10),
              child: InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => context.go('/kits'),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Icon(Icons.inventory_outlined, size: 18, color: context.tones.warn),
                    const SizedBox(width: 8),
                    Expanded(child: Text.rich(TextSpan(children: [
                      const TextSpan(text: 'Kits running low: ', style: TextStyle(fontWeight: FontWeight.w800)),
                      TextSpan(text: [
                        for (final k in lowKits.take(4))
                          '${k.name}: ${k.canMake == 0 ? 'none can be made' : 'only ${k.canMake} can be made'}${kitShortText(k).isEmpty ? '' : ', ${kitShortText(k)}'}',
                      ].join('; ') + (lowKits.length > 4 ? ' and ${lowKits.length - 4} more' : '')),
                      const TextSpan(text: '  Open kits', style: TextStyle(decoration: TextDecoration.underline)),
                    ]))),
                  ]),
                ),
              ),
            ),
          ),
        // the card itself is under Choose cards; what needs action always shows
        if (!layout.shown.contains('stockctl') && !layout.chosen && stockCard)
          Padding(padding: const EdgeInsets.only(top: 12), child: StockControlsCard(data: data, expired: expiredN, low: low, noticesOnly: true)),
        const SizedBox(height: 12),
        if (atHome) HomeScreen(catalogue: catalogue, layout: home, card: card, onSave: (h) => save(layout.encode(home: h)))
        else LayoutBuilder(builder: (context, box) {
          final cols = box.maxWidth >= 1100 ? 12 : box.maxWidth >= 760 ? 6 : 1;
          const gap = 14.0;
          double width(int span) {
            if (cols == 1) return box.maxWidth;
            final sp = cols == 6 ? (span >= 8 || span == 12 ? 6 : span == 4 ? 6 : 3) : span;
            final w = (box.maxWidth - gap * (cols / sp - 1)) * sp / cols;
            return w.floorToDouble();
          }
          var i = 0;
          final shownIds = [for (final id in layout.order) if (layout.shown.contains(id)) id];
          // cards moved by their grip, resized by their right edge (wide screens) and with a menu (the owner's request,
          // 2026-11-20); kept on this device
          return Wrap(spacing: gap, runSpacing: gap, children: [
            for (final id in shownIds)
              if (card(id) case final Widget w)
                DashCard(
                  key: ValueKey('widget-$id'),
                  id: id,
                  name: dashWidgets.firstWhere((x) => x.$1 == id).$2,
                  span: layout.sizes[id] ?? spans[id]!,
                  width: width,
                  colWidth: cols == 12 ? (box.maxWidth + gap) / 12 : 0,
                  first: shownIds.first == id,
                  last: shownIds.last == id,
                  onMove: (from, before) => save(layout.encode(order: layout.moved(from, before))),
                  onStep: (d) {
                    final k = shownIds.indexOf(id) + d;
                    if (k < 0 || k >= shownIds.length) return;
                    save(layout.encode(order: layout.moved(id, d < 0 ? shownIds[k] : (k + 1 < shownIds.length ? shownIds[k + 1] : null))));
                  },
                  onSize: (sp) => save(layout.encode(sizes: {...layout.sizes, id: sp})),
                  onHide: () => save(layout.encode(shown: {...layout.shown}..remove(id))),
                  onEdit: choose,
                  child: RiseIn(index: ++i, child: w),
                ),
          ]);
        }),
        if (docked) const SizedBox(height: 84),
      ]),
    );
    return docked ? Stack(children: [page, Positioned(left: 0, right: 0, bottom: 12, child: Center(child: HomeDock(pages: dock)))]) : page;
  }
}

/// The daily chart's days for the dashboard's period (1.16.0, src/pages/Dashboard.jsx chartDays)
int chartDays(String period, [DateTime? now]) {
  final n = now ?? DateTime.now();
  return switch (period) {
    '6m' => 182,
    '12m' => 365,
    'ytd' => n.difference(DateTime(n.year)).inDays + 1 < 7 ? 7 : n.difference(DateTime(n.year)).inDays + 1,
    _ => 30,
  };
}
