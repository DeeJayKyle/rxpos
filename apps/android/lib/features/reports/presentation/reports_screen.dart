import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/purchase.dart';
import '../../../core/entities/sale.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/balances.dart' show BalanceWindow;
import '../../../core/rules/dates.dart';
import '../../../core/rules/insurance.dart' show insurerBalance;
import '../../../core/rules/js.dart' show Rec, num0, stableSort, truthy;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/staff_checks.dart';
import '../../../core/rules/stock.dart' show mainBranch, stockValue;
import '../../../core/rules/stock_control.dart' show costLookup;
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../finance/domain/ledger.dart';
import '../../people/domain/balances.dart';
import '../../sales_history/presentation/sales_lines.dart';
import '../domain/report_summary.dart';
import '../domain/report_tabs.dart';
import '../domain/statements.dart';
import 'more_reports.dart';
import 'report_pages.dart';
import 'report_table.dart';

/// Every report: its group, its name on the button and its full name (src/pages/Reports.tsx).
const reportGroups = [
  ('sales', 'Sales', [
    ('sales', 'Sales Report', 'Sales Report'), ('lines', 'Sales lines', 'Sales lines'), ('products', 'Sales by Product', 'Sales by Product'), ('staff', 'By staff', 'By staff'), ('checks', 'Refunds & discounts', 'Refunds & discounts'),
    ('compare', 'Compare branches', 'Compare branches'), ('consumption', 'Consumption (ABC)', 'Consumption (ABC)'),
  ]),
  ('money', 'Money', [
    ('purchases', 'Purchase Report', 'Purchase Report'), ('suppliers', 'Suppliers', 'Suppliers'), ('prices', 'Price changes', 'Price changes'), ('expenses', 'Expenses Report', 'Expenses Report'),
    ('profit', 'Profit & margins', 'Profit & Margins'), ('income', 'Income Statement', 'Income Statement'), ('balance', 'Balance sheet', 'Balance sheet'), ('cashflow', 'Cash flow', 'Cash flow'),
  ]),
  ('stock', 'Stock', [('stock', 'Stock Valuation', 'Stock Valuation'), ('losses', 'Stock losses', 'Stock losses')]),
];

/// The records a report needs besides the sales, purchases and expenses every one of them reads.
const _alsoNeeds = {
  'income': ['movements'], 'losses': ['movements', 'batches'], 'compare': ['movements', 'batches'], 'prices': ['priceChanges'], 'suppliers': ['purchaseOrders'],
  'balance': ['banks', 'supplierReturns', 'payments', 'loans', 'bankTx', 'cashMoves', 'customers', 'insurers', 'suppliers'],
  'cashflow': ['banks', 'supplierReturns', 'payments', 'loans', 'bankTx', 'cashMoves', 'customers', 'insurers', 'suppliers'],
};

/// Of those, the ones the cloud also keeps when they are older than this phone's history.
const _inCloud = {'movements', 'priceChanges', 'supplierReturns', 'payments'};

/// The reports as they stand today, whatever the dates
const _now = {'stock', 'balance'};

/// Reports (src/pages/Reports.tsx): a period and branch, and seventeen reports in three groups; every one prints or
/// exports. Staff with only "reports.lines" see the Sales lines, without profit.
class ReportsScreen extends ConsumerStatefulWidget {
  const ReportsScreen({super.key, this.tab = '', this.from = '', this.to = '', this.medicine = ''});
  final String tab, from, to, medicine;
  @override
  ConsumerState<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends ConsumerState<ReportsScreen> {
  late String _from = widget.from.isEmpty ? '${today().substring(0, 7)}-01' : widget.from, _to = widget.to.isEmpty ? today() : widget.to;
  String _branch = 'all';
  late String _tab = widget.tab.isEmpty ? 'sales' : widget.tab;
  bool _byCategory = false, _showIdle = false;

  @override
  Widget build(BuildContext context) {
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final full = can.contains('reports');
    final group = reportGroups.firstWhere((g) => g.$3.any((r) => r.$1 == _tab), orElse: () => reportGroups.first);
    final (tab, _, title) = !full ? reportGroups.first.$3[1] : group.$3.firstWhere((r) => r.$1 == _tab, orElse: () => group.$3.first);
    final also = _alsoNeeds[tab] ?? const <String>[];
    // dates before what this phone keeps come from the cloud
    final older = ref.watch(olderHistoryProvider((from: _from, tables: ['sales', 'purchases', 'expenses', ...also.where(_inCloud.contains)].join(','), has: '')));
    final here = {for (final t in ['sales', 'purchases', 'expenses', 'expenseCategories', 'branches', ...also]) t: ref.watch(tableProvider(t)).value};
    final d = ref.watch(pharmacyProvider).value;
    final win = tab == 'balance' || tab == 'cashflow' ? ref.watch(balanceWindowProvider) : null;
    if (d == null || here.values.any((v) => v == null) || (win != null && win.isLoading && !win.hasValue)) return const PageSkeleton();
    final own = {for (final e in here.entries) e.key: e.value!};
    final all = {for (final e in own.entries) e.key: (older.records[e.key] ?? const []).isEmpty ? e.value : [...e.value, ...older.records[e.key]!]};
    final st = d.settings, branches = own['branches']!;
    final per = Period(from: _from, to: _to, branch: _branch, sales: all['sales']!, purchases: all['purchases']!, expenses: all['expenses']!, movements: all['movements'] ?? const []);
    String catName(Object? id) {
      final name = '${own['expenseCategories']!.where((c) => c['id'] == id).firstOrNull?['name'] ?? ''}';
      return name.isEmpty ? 'Other' : name;
    }

    // what the figures cover, on the page and the PDF (the figures themselves are unchanged)
    final branchName = branches.length < 2 ? '' : _branch == 'all' ? 'All branches' : '${branches.where((b) => b['id'] == _branch).firstOrNull?['name'] ?? 'Main branch'}';
    final scope = reportScope(tab: tab, from: showDate(_from), to: showDate(_to), branchName: branchName, today: showDate(today()));
    final expenseNote = expenseScopeNote(tab: tab, branch: _branch, branches: branches.length);
    final summary = reportLine(tab, per, sales: all['sales']!, products: salesByProduct(per.sales, d.byId), categoryOf: catName, money: st.money,
        stock: tab == 'stock' ? stockValue(d.products.where((p) => d.stockOf(p.id) > 0), d.stock.batchesOf) : (value: 0, expired: 0));
    bool inBranch(Rec r) => _branch == 'all' || (truthy(r['branchId']) ? r['branchId'] : mainBranch) == _branch;
    bool inDates(Object? x) => dayOf('$x').compareTo(_from) >= 0 && dayOf('$x').compareTo(_to) <= 0;
    double Function(Rec) costOf() => costLookup({for (final p in d.products) p.id: p.cost}, {for (final b in own['batches']!) '${b['id']}': num0(b['cost'])});
    ReportPage one<T>(ReportData<T> data, {String? note}) => (body: [ReportTable(data, settings: st, note: note)], pdf: () => [data.pdf()]);

    final ReportPage page = switch (tab) {
      'lines' => (body: [SalesLinesView(key: ValueKey('$_from|$_to|$_branch'), sales: per.sales, from: _from, to: _to, money: full, medicine: widget.medicine)], pdf: () => const []),
      'products' => productsPage(per, d, st),
      'staff' => staffPage(per, st),
      'consumption' => consumptionPage(context, per, d, st, showIdle: _showIdle, onIdle: () => setState(() => _showIdle = !_showIdle)),
      'purchases' => purchasesPage(per, st),
      'expenses' => expensesPage(per, st, catName),
      'profit' => profitPage(context, per, d, st, byCategory: _byCategory, onBy: (v) => setState(() => _byCategory = v)),
      'stock' => stockPage(context, d, st),
      'losses' => lossesPage(context, lossReport(all['movements']!, from: _from, to: _to, costOf: costOf(), branch: _branch == 'all' ? null : _branch, nameOf: (id) => d.byId[id]?.name ?? id), st),
      'income' => incomePage(per, d, st, catName),
      'balance' => balancePage(_balance(own, d, win?.value), st, showDate(today())),
      'cashflow' => cashFlowPage(cashFlow(ledger(all), from: _from, to: _to, closingNow: accountBalances(own, win: win?.value).values.fold(0, (a, v) => a + v)), st, '${showDate(_from)} to ${showDate(_to)}'),
      'checks' => _checks(staffChecks(all['sales']!, inDates, inBranch), d),
      'compare' => one(compareData(branches: branches, sales: all['sales']!, expenses: all['expenses']!, movements: all['movements']!, from: _from, to: _to, st: st, costOf: costOf()),
          note: 'Left is gross profit less expenses and stock losses. Rent, salaries and other expenses recorded without a branch are all under the main branch, so compare Left with care.'),
      'suppliers' => one(suppliersData(per.purchases, own['purchaseOrders']!, st)),
      'prices' => _prices(stableSort([for (final c in all['priceChanges']!) if (inDates(c['date']) && inBranch(c)) c], (a, b) => '${b['date']}'.compareTo('${a['date']}')), d),
      _ => salesPage(context, per, st),
    };

    final t = Theme.of(context);
    final views = full ? [for (final r in group.$3) if (r.$1 != 'compare' || branches.length > 1) r] : [reportGroups.first.$3[1]];
    return PageFrame(
      title: 'Reports',
      subtitle: scope,
      actions: [
        if (!_now.contains(tab)) ...[
          if (branches.length > 1)
            DropdownButton<String>(
              value: _branch,
              items: [const DropdownMenuItem(value: 'all', child: Text('All branches')), for (final b in branches) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}'))],
              onChanged: (v) => setState(() => _branch = v ?? 'all'),
            ),
          DateRangeBox(from: _from, to: _to, allowAll: false, onChanged: (f, t) => setState(() {
            if (f.isNotEmpty) _from = f;
            if (t.isNotEmpty) _to = t;
          })),
        ],
        if (tab != 'lines')
          OutlinedButton.icon(
            onPressed: () => Printing.layoutPdf(name: title, onLayout: (_) => tablesPdf(st, title: title, subtitle: scope, tables: page.pdf())),
            icon: const Icon(Icons.print_outlined),
            label: const Text('Print / PDF'),
          ),
      ],
      scroll: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (older.state != OlderState.local)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text('${olderNote(older.state, showDate(older.window))}${older.state == OlderState.offline ? '. Until then these figures leave them out' : ''}', key: const Key('report-older'),
                style: t.textTheme.bodySmall?.copyWith(color: older.state == OlderState.offline ? context.tones.warn : null)),
          ),
        if (full)
          const ExpansionTile(
            title: Text('Reading your figures'),
            children: [
              Padding(
                padding: EdgeInsets.all(8),
                child: Text('Pick the dates at the top. Profit & margins shows what each medicine earns and lists prices below your target margin; every table exports to PDF or CSV.'),
              ),
            ],
          ),
        // the reports in three groups (the owner's choice, 2026-11-15): Sales, Money and Stock
        if (full)
          Align(
            alignment: Alignment.centerLeft,
            child: SegmentedButton<String>(
              key: const Key('report-groups'),
              showSelectedIcon: false,
              segments: [for (final (k, l, _) in reportGroups) ButtonSegment(value: k, label: Text(l))],
              selected: {group.$1},
              onSelectionChanged: (v) => setState(() => _tab = reportGroups.firstWhere((g) => g.$1 == v.first).$3.first.$1),
            ),
          ),
        const SizedBox(height: 8),
        Wrap(spacing: 6, children: [
          for (final (k, l, _) in views) ChoiceChip(key: Key('report-$k'), label: Text(l), selected: tab == k, onSelected: (_) => setState(() => _tab = k)),
        ]),
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Semantics(
            container: true,
            child: Column(key: const Key('report-scope'), crossAxisAlignment: CrossAxisAlignment.start, children: [
              // F9 (UI batch 3): one plain line from the report's own figures
              if (summary.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 4), child: Text(summary, key: const Key('report-summary'), style: t.textTheme.titleSmall)),
              Text.rich(TextSpan(children: [TextSpan(text: title, style: const TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: ' · $scope${reportDefinitions[tab] == null ? '' : ' · ${reportDefinitions[tab]}'}')]),
                  style: t.textTheme.bodySmall),
              if (expenseNote.isNotEmpty)
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Icon(Icons.warning_amber_rounded, size: 16, color: context.tones.warn, semanticLabel: 'Note'),
                  const SizedBox(width: 4),
                  Expanded(child: Text(expenseNote, style: t.textTheme.bodySmall?.copyWith(color: context.tones.warn))),
                ]),
            ]),
          ),
        ),
        const SizedBox(height: 12),
        ...page.body,
      ]),
    );
  }

  ReportPage _checks(({List<StaffCheck> list, List<StaffChecks> people}) c, PharmacyData d) =>
      (body: [ChecksReport(checks: c, settings: d.settings)], pdf: () => [checksData(c.people, d.settings).pdf(), checksListData(c.list, d.settings).pdf()]);

  ReportPage _prices(List<Rec> changes, PharmacyData d) => (body: [PricesReport(changes: changes, settings: d.settings)], pdf: () => [pricesData(changes, d.settings).pdf()]);

  ({List<SheetGroup> assets, List<SheetGroup> liabilities, double totalAssets, double totalLiabilities, double equity, double expiredStock}) _balance(Map<String, List<Rec>> t, PharmacyData d, BalanceWindow? win) {
    final payments = t['payments']!, purchases = t['purchases']!.map(Purchase.fromRecord).toList(), returns = t['supplierReturns']!;
    final client = clientBalances(t['sales']!.map(Sale.fromRecord).toList(), payments, win: win);
    List<Named> named(String table, double Function(Rec) amount) =>
        [for (final x in t[table]!) ([x['name'], x['lender']].where(truthy).map((v) => '$v').firstOrNull ?? 'Unnamed', amount(x))];
    return balanceSheet(
      banks: t['banks']!, balances: accountBalances(t, win: win), stock: stockValue(d.products.where((p) => d.stockOf(p.id) > 0), d.stock.batchesOf),
      debtors: named('customers', (c) => client('${c['id']}')), insurers: named('insurers', (i) => insurerBalance(t['sales']!, payments, '${i['id']}', win: win)),
      creditors: named('suppliers', (x) => supplierBalance('${x['id']}', purchases, payments, returns, win: win)), loans: named('loans', (l) => loanBalance(l, payments, win: win).balance),
    );
  }
}
