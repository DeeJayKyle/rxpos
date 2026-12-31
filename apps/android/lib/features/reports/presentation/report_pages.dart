// The reports themselves (src/pages/Reports.tsx): each gives what the page shows and the same figures as tables for the
// PDF. The figures come from domain/report_tabs.dart, statements.dart and staff_performance.dart.
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/charts.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_control.dart' show Shrinkage, reasonLabel, shrinkTarget;
import '../../../core/rules/tax.dart';
import '../../../core/rules/tenders.dart' show totalByMethod;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../domain/report_tabs.dart';
import '../domain/staff_performance.dart';
import '../domain/statements.dart';
import 'report_table.dart';

/// One report: what the page shows, and its tables for the PDF (made only when asked for).
typedef ReportPage = ({List<Widget> body, List<PdfTable> Function() pdf});

/// A headed card of figures
class ReportCard extends StatelessWidget {
  const ReportCard(this.title, this.children, {super.key, this.action});
  final String title;
  final List<Widget> children;
  final Widget? action;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium)), ?action]),
            const SizedBox(height: 6),
            ...children,
          ]),
        ),
      );
}

enum LineLook { plain, head, indent, sub, grand, quiet }

/// One line of a statement or a short list: a label and its amount
typedef StatementLine = (String label, String value, LineLook look);

class StatementLines extends StatelessWidget {
  const StatementLines(this.lines, {super.key, this.empty = ''});
  final List<StatementLine> lines;
  final String empty;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    if (lines.isEmpty) return Text(empty);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final (label, value, look) in lines) ...[
        if (look == LineLook.sub || look == LineLook.grand) const Divider(height: 8),
        MergeSemantics(
          child: Padding(
            padding: EdgeInsets.only(top: look == LineLook.head ? 10 : 3, bottom: 3, left: look == LineLook.indent ? 16 : 0),
            child: DefaultTextStyle.merge(
              style: switch (look) {
                LineLook.head || LineLook.sub => const TextStyle(fontWeight: FontWeight.w700),
                LineLook.grand => t.textTheme.titleSmall!.copyWith(fontWeight: FontWeight.w800),
                LineLook.quiet => TextStyle(color: t.colorScheme.onSurfaceVariant),
                _ => const TextStyle(),
              },
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Text(label)),
                if (value.isNotEmpty) ...[const SizedBox(width: 12), Text(value, textAlign: TextAlign.end, style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]))],
              ]),
            ),
          ),
        ),
      ],
    ]);
  }
}

/// The same lines on paper
PdfTable _paper(String heading, List<StatementLine> lines, {String amount = 'Amount'}) =>
    PdfTable(heading: heading, head: ['', amount], numeric: const [1], body: [for (final (l, v, look) in lines) [look == LineLook.indent ? '   $l' : l, v]]);

List<StatementLine> _pairs(List<Named> rows, PharmacySettings st) => [for (final (k, v) in rows) (k.isEmpty ? '—' : k, st.money(v), LineLook.plain)];

String _dates(Period p) => '${showDate(p.from)} to ${showDate(p.to)}';
String _whole(double v) => jsText(jsRound(v));

/// Two cards side by side where there is room
class _Beside extends StatelessWidget {
  const _Beside(this.a, this.b);
  final Widget a, b;
  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (_, box) => box.maxWidth < 840
            ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [a, b])
            : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 8), Expanded(child: b)]),
      );
}

/// For the VAT return: the taxable value and VAT of each category.
({Widget card, PdfTable pdf}) _vat(Period p, PharmacySettings st) {
  final data = ReportData<Rec>(name: 'vat-by-category', heading: 'VAT by category', rows: sumBreakdowns([for (final s in p.sales) (s, 1)]), empty: 'No sales in this period', cols: [
    ReportCol('category', 'VAT category', breakdownLabel),
    ReportCol('net', 'Sales before VAT', (r) => st.money(num0(r['net'])), csv: (r) => r['net'], numeric: true),
    ReportCol('tax', 'VAT', (r) => st.money(num0(r['tax'])), csv: (r) => r['tax'], numeric: true),
  ]);
  return (card: ReportTable(data, settings: st), pdf: data.pdf());
}

ReportPage salesPage(BuildContext context, Period p, PharmacySettings st) {
  final all = p.revenue + p.tax, pct = num0(st.raw['commissionPct']);
  // a split sale counts under each of its methods, the insurer's share under its name
  final byPay = sumBy([for (final s in p.sales) ...totalByMethod(s).entries], (e) => e.key, (e) => e.value);
  final kinds = _pairs([for (final (k, v) in sumBy(p.sales, (s) => truthy(s['type']) ? '${s['type']}' : 'retail', (s) => num0(s['total']))) (k == 'wholesale' ? 'Wholesale' : k == 'retail' ? 'Retail' : k, v)], st);
  final people = salesByStaff(p.sales, pct);
  final staff = ReportData<StaffSales>(name: 'sales-by-staff', heading: 'By staff', rows: people, empty: 'No sales in this period', cols: [
    ReportCol('staff', 'Staff', (r) => r.name.isEmpty ? '—' : r.name, sort: (r) => r.name.toLowerCase()),
    ReportCol('sales', 'Sales', (r) => '${r.count}', sort: (r) => r.count, numeric: true),
    ReportCol('amount', 'Amount', (r) => st.money(r.amount), sort: (r) => r.amount, csv: (r) => tidy(r.amount), numeric: true),
    if (pct > 0) ReportCol('commission', 'Commission ${jsText(pct)}%', (r) => st.money(r.commission), sort: (r) => r.commission, csv: (r) => tidy(r.commission), numeric: true),
  ]);
  final vat = _vat(p, st);
  final figures = [
    ('Sales', st.money(all), countOf(p.receipts, 'receipt')), ('Average sale', st.money(p.receipts == 0 ? 0 : all / p.receipts), ''),
    ('Discounts given', st.money(p.discounts), ''), ('Refunds', st.money(p.refunded), countOf(p.refunds.length + p.returns.length, 'receipt')),
  ];
  final looks = [(Icons.payments_outlined, null), (Icons.receipt_outlined, context.tones.info), (Icons.percent, context.tones.violet), (Icons.undo, Theme.of(context).colorScheme.error)];
  return (
    body: [
      StatGrid(children: [for (final (i, (l, v, s)) in figures.indexed) StatCard(label: l, value: v, sub: s, icon: looks[i].$1, color: looks[i].$2)]),
      const SizedBox(height: 12),
      ReportCard('Daily sales', [BarChart(key: ValueKey('${p.from}${p.to}${p.branch}'), data: p.daily(), money: st.money)]),
      _Beside(
        ReportCard('By payment method', byPay.isEmpty ? const [Text('No sales in this period')] : [Center(child: Donut(parts: byPay)), ShareTable(parts: byPay, money: st.money)]),
        Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          ReportTable(staff, key: const Key('by-staff'), settings: st),
          ReportCard('Retail vs wholesale', [StatementLines(kinds, empty: 'No sales in this period')]),
        ]),
      ),
      vat.card,
    ],
    pdf: () => [
      PdfTable(heading: 'Summary', head: const ['', 'Amount', ''], numeric: const [1], body: [for (final (l, v, s) in figures) [l, v, s]]),
      _paper('By payment method', _pairs(byPay, st)), staff.pdf(), _paper('Retail vs wholesale', kinds), _paper('Daily sales', [for (final (d, v) in p.daily()) (showDate(d), st.money(v), LineLook.plain)]), vat.pdf,
    ],
  );
}

ReportPage productsPage(Period p, PharmacyData d, PharmacySettings st) {
  final data = ReportData<ProductSales>(name: 'sales-by-product', heading: 'Sales by product', rows: salesByProduct(p.sales, d.byId), empty: 'No sales in this period', cols: [
    ReportCol('product', 'Product', (r) => r.product, sort: (r) => r.product.toLowerCase()),
    ReportCol('qty', 'Qty', (r) => formatQty(r.qty), sort: (r) => r.qty, csv: (r) => tidy(r.qty), numeric: true),
    ReportCol('revenue', 'Revenue', (r) => st.money(r.revenue), sort: (r) => r.revenue, csv: (r) => tidy(r.revenue), numeric: true),
    ReportCol('cost', 'Cost', (r) => st.money(r.cost), sort: (r) => r.cost, csv: (r) => tidy(r.cost), numeric: true),
    ReportCol('profit', 'Profit', (r) => st.money(r.profit), sort: (r) => r.profit, csv: (r) => tidy(r.profit), tone: (r) => r.profit < 0 ? ReportTone.bad : null, numeric: true),
  ]);
  return (body: [ReportTable(data, settings: st)], pdf: () => [data.pdf()]);
}

ReportPage staffPage(Period p, PharmacySettings st) {
  final rows = staffPerformance([...p.sales, ...p.refunds]), flagged = rows.where((r) => r.flags.isNotEmpty).length;
  final data = ReportData<StaffFigures>(name: 'sales-by-staff', table: 'report-staff', heading: 'Sales by staff', rows: rows, empty: 'No sales in these dates.', cols: [
    ReportCol('name', 'Staff', (r) => r.name, sort: (r) => r.name.toLowerCase()),
    ReportCol('n', 'Sales', (r) => '${r.n}', sort: (r) => r.n, numeric: true),
    ReportCol('total', 'Sold', (r) => st.money(r.total), sort: (r) => r.total, csv: (r) => tidy(r.total), numeric: true),
    ReportCol('discount', 'Discounts', (r) => st.money(r.discount), sub: (r) => '${_whole(r.discountRate * 100)}%', sort: (r) => r.discount, csv: (r) => tidy(r.discount), numeric: true),
    ReportCol('refunds', 'Refunds', (r) => r.refunds == 0 ? '—' : '${r.refunds} · ${st.money(r.refundValue)}', sort: (r) => r.refunds, csv: (r) => r.refunds, numeric: true),
    ReportCol('edited', 'Changed after', (r) => r.edited == 0 ? '—' : '${r.edited}', sort: (r) => r.edited, csv: (r) => r.edited, numeric: true),
    ReportCol('flags', 'Worth a look', (r) => r.flags.isEmpty ? '—' : r.flags.join(' · '), csv: (r) => r.flags.join('; '), tone: (r) => r.flags.isEmpty ? null : ReportTone.warn),
  ]);
  return (
    body: [
      Builder(builder: (context) => Text("Each person's sales from ${_dates(p)}. A figure well above the pharmacy's own rate is marked for a look; a manager may have asked for it. Refunded sales count where they were sold.",
          style: Theme.of(context).textTheme.bodySmall)),
      const SizedBox(height: 8),
      if (flagged > 0)
        Builder(builder: (context) => Card(
              color: context.tones.warnSoft,
              child: Padding(padding: const EdgeInsets.all(12), child: Text('$flagged ${flagged == 1 ? 'person has' : 'people have'} a figure worth a look.', key: const Key('staff-flagged'))),
            )),
      ReportTable(data, settings: st),
    ],
    pdf: () => [data.pdf()],
  );
}

ReportPage consumptionPage(BuildContext context, Period p, PharmacyData d, PharmacySettings st, {required bool showIdle, required VoidCallback onIdle}) {
  final c = consumption(p.sales, d.byId, d.stockOf, from: p.from, to: p.to);
  Iterable<AbcRow> of(String k) => c.rows.where((r) => r.cls == k);
  String share(AbcRow r) => (r.value / (c.total == 0 ? 1 : c.total) * 100).toStringAsFixed(1);
  final soon = stableSort(c.rows.where((r) => r.daysLeft != null && r.daysLeft! < 14), (a, b) => a.daysLeft!.compareTo(b.daysLeft!));
  final fast = ReportData<AbcRow>(name: 'running-out', heading: 'Fast movers about to run out', rows: soon.take(20).toList(), empty: '', cols: [
    ReportCol('name', 'Medicine', (r) => r.name, sub: (r) => r.cls == 'A' ? 'Class A' : null),
    ReportCol('perDay', 'Used/day', (r) => r.perDay.toStringAsFixed(1), numeric: true),
    ReportCol('stock', 'In stock', (r) => formatQty(r.stock ?? 0), csv: (r) => r.stock, numeric: true),
    ReportCol('daysLeft', 'Days left', (r) => _whole(r.daysLeft!), tone: (r) => r.daysLeft! < 7 ? ReportTone.bad : ReportTone.warn, numeric: true),
  ]);
  final data = ReportData<AbcRow>(name: 'consumption-abc-${p.from}-to-${p.to}', table: 'report-consumption', heading: 'Consumption by medicine (A/B/C by value)', rows: c.rows, empty: 'Nothing was sold in this period', cols: [
    ReportCol('name', 'Medicine', (r) => r.name, sub: (r) => r.form, sort: (r) => r.name.toLowerCase()),
    ReportCol('cls', 'Class', (r) => r.cls, sort: (r) => r.cls),
    ReportCol('qty', 'Used', (r) => formatQty(r.qty), sort: (r) => r.qty, numeric: true),
    ReportCol('perDay', 'Per day', (r) => r.perDay.toStringAsFixed(1), sort: (r) => r.perDay, numeric: true),
    ReportCol('value', 'Value (cost)', (r) => st.money(r.value), sort: (r) => r.value, numeric: true),
    ReportCol('share', 'Share', (r) => '${share(r)}%', sort: (r) => r.value, numeric: true),
    ReportCol('stock', 'In stock', (r) => r.stock == null ? '—' : formatQty(r.stock!), sort: (r) => r.stock ?? -1, numeric: true),
    ReportCol('daysLeft', 'Days left', (r) => r.daysLeft == null ? '—' : _whole(r.daysLeft!), sort: (r) => r.daysLeft ?? 1e12, tone: (r) => (r.daysLeft ?? 99) < 14 ? ReportTone.warn : null, numeric: true),
  ], sheet: () => [
    for (final r in c.rows)
      {'class': r.cls, 'medicine': r.name, 'form': r.form, 'usedInPeriod': tidy(r.qty), 'perDay': r.perDay.toStringAsFixed(2), 'costValue': tidy(jsRound(r.value)), 'revenue': tidy(jsRound(r.revenue)),
        'shareOfValuePct': share(r), 'inStock': r.stock == null ? '' : tidy(r.stock!), 'daysOfStockLeft': r.daysLeft == null ? '' : tidy(jsRound(r.daysLeft!))},
  ]);
  final idle = ReportData<IdleStock>(name: 'not-sold', table: 'report-idle', heading: 'In stock but not sold this period (${c.idle.length})', rows: c.idle, empty: '', cols: [
    ReportCol('name', 'Medicine', (r) => r.p.name, sub: (r) => r.p.form, sort: (r) => r.p.name.toLowerCase(), csv: (r) => r.p.name),
    ReportCol('stock', 'In stock', (r) => formatQty(r.stock), sort: (r) => r.stock, csv: (r) => tidy(r.stock), numeric: true),
    ReportCol('value', 'Tied up (cost)', (r) => st.money(r.value), sort: (r) => r.value, csv: (r) => tidy(r.value), numeric: true),
  ]);
  return (
    body: [
      StatGrid(children: [
        StatCard(label: 'Consumption (at cost)', value: st.money(c.total), sub: '${formatMoney(c.rows.fold<double>(0, (a, r) => a + r.qty))} units · ${countOf(c.days, 'day')}', icon: Icons.inventory_2_outlined),
        StatCard(label: 'Class A', value: '${of('A').length}', sub: '${st.money(of('A').fold<double>(0, (a, r) => a + r.value))} · the vital few', icon: Icons.workspace_premium_outlined, color: context.tones.violet),
        StatCard(label: 'Running out (<14 days)', value: '${soon.length}', sub: 'at this rate', icon: Icons.trending_down, color: soon.isNotEmpty ? context.tones.warn : null),
        StatCard(label: 'Not sold (in stock)', value: '${c.idle.length}', sub: '${st.money(c.idle.fold<double>(0, (a, r) => a + r.value))} tied up', icon: Icons.remove_shopping_cart_outlined, color: c.idle.isNotEmpty ? Theme.of(context).colorScheme.error : null),
      ]),
      const SizedBox(height: 12),
      if (soon.isNotEmpty) ReportTable(fast, settings: st, note: 'Based on how fast each item sold in this period. Reorder the class A items first.'),
      ReportTable(data, settings: st, note: 'Class A is the top 80% of consumption value: few items, most of the money, so watch them closely. B is the next 15%, C the last 5%. Value is units used × cost.'),
      if (c.idle.isNotEmpty)
        showIdle
            ? ReportTable(idle, settings: st, above: TextButton(key: const Key('idle'), onPressed: onIdle, child: const Text('Hide')))
            : ReportCard(idle.heading, const [], action: TextButton(key: const Key('idle'), onPressed: onIdle, child: const Text('Show'))),
    ],
    pdf: () => [if (soon.isNotEmpty) fast.pdf(), data.pdf(), if (showIdle && c.idle.isNotEmpty) idle.pdf()],
  );
}

ReportPage purchasesPage(Period p, PharmacySettings st) {
  double sum(Object? Function(Rec) of) => p.purchases.fold(0, (a, x) => a + num0(of(x)));
  final total = sum((x) => x['total']), paid = sum((x) => x['paid'] ?? x['total']);
  final rows = _pairs(sumBy(p.purchases, (x) => '${x['supplierName'] ?? ''}', (x) => num0(x['total'])), st);
  return (
    body: [
      StatGrid(children: [
        StatCard(label: 'Purchases', value: st.money(total), sub: countOf(p.purchases.length, 'delivery', 'deliveries')),
        StatCard(label: 'Paid', value: st.money(paid)),
        StatCard(label: 'On credit', value: st.money(total - paid)),
      ]),
      const SizedBox(height: 12),
      ReportCard('By supplier', [StatementLines(rows, empty: 'No purchases in this period')]),
    ],
    pdf: () => [_paper('Purchases', [('Purchases', st.money(total), LineLook.plain), ('Paid', st.money(paid), LineLook.plain), ('On credit', st.money(total - paid), LineLook.plain)]), _paper('By supplier', rows)],
  );
}

List<Named> _byCategory(Period p, String Function(Object?) cat) => sumBy(p.expenses, (e) => cat(e['categoryId']), (e) => num0(e['amount']));

ReportPage expensesPage(Period p, PharmacySettings st, String Function(Object?) cat) {
  final total = p.expenseTotal, title = 'Expenses by category – total ${st.money(total)}';
  final rows = [for (final (k, v) in _byCategory(p, cat)) ('$k · ${total == 0 ? 0 : _whole(v / total * 100)}%', st.money(v), LineLook.plain)];
  return (body: [ReportCard(title, [StatementLines(rows, empty: 'No expenses in this period')])], pdf: () => [_paper(title, rows)]);
}

ReportPage profitPage(BuildContext context, Period p, PharmacyData d, PharmacySettings st, {required bool byCategory, required ValueChanged<bool> onBy}) {
  final target = num0(st.raw['minMargin'] ?? 20), goal = jsText(target);
  final rows = profitRows(p.sales, d.byId, byCategory: byCategory), check = priceCheck(d.products, d.stockOf, target);
  final revenue = rows.fold<double>(0, (a, r) => a + r.revenue), cost = rows.fold<double>(0, (a, r) => a + r.cost);
  final below = check.where((r) => r.margin < 0).length;
  ReportTone? low(double m) => m < 0 ? ReportTone.bad : m < target ? ReportTone.warn : null;
  final prices = ReportData<PriceCheck>(name: 'price-check', table: 'report-price-check', heading: 'Price check: ${countOf(check.length, 'medicine')} below the $goal% margin', rows: check, empty: '', cols: [
    ReportCol('name', 'Medicine', (r) => r.p.name, sort: (r) => r.p.name.toLowerCase()),
    ReportCol('cost', 'Cost', (r) => st.money(r.p.cost), sort: (r) => r.p.cost, csv: (r) => tidy(r.p.cost), numeric: true),
    ReportCol('price', 'Retail', (r) => st.money(r.p.price), sort: (r) => r.p.price, csv: (r) => tidy(r.p.price), numeric: true),
    ReportCol('margin', 'Margin', (r) => r.margin < 0 ? 'below cost' : '${_whole(r.margin)}%', sort: (r) => r.margin, tone: (r) => low(r.margin), numeric: true),
    if (target < 100)
      ReportCol('target', 'Price for $goal%', (r) => st.money(priceForMargin(r.p.cost, target)), sort: (r) => priceForMargin(r.p.cost, target), csv: (r) => tidy(priceForMargin(r.p.cost, target)), numeric: true),
    ReportCol('stock', 'In stock', (r) => formatQty(r.stock), sort: (r) => r.stock, csv: (r) => tidy(r.stock), numeric: true),
  ]);
  final by = byCategory ? 'category' : 'product';
  final data = ReportData<ProfitRow>(name: 'profit-by-$by', table: 'report-profit-$by', heading: 'Profit by ${byCategory ? 'category' : 'medicine'}', rows: rows,
      empty: 'No sales in this period. Choose other dates, or sell at the till and they show here.', cols: [
        ReportCol('name', byCategory ? 'Category' : 'Medicine', (r) => r.name, sort: (r) => r.name.toLowerCase()),
        ReportCol('qty', 'Qty', (r) => formatQty(r.qty), sort: (r) => r.qty, numeric: true),
        ReportCol('revenue', 'Sales', (r) => st.money(r.revenue), sort: (r) => r.revenue, numeric: true),
        ReportCol('cost', 'Cost', (r) => st.money(r.cost), sort: (r) => r.cost, numeric: true),
        ReportCol('profit', 'Profit', (r) => st.money(r.profit), sort: (r) => r.profit, tone: (r) => r.profit < 0 ? ReportTone.bad : null, numeric: true),
        ReportCol('margin', 'Margin', (r) => '${_whole(r.margin)}%', sort: (r) => r.margin, tone: (r) => low(r.margin), numeric: true),
      ], sheet: () => [
        for (final r in rows)
          {by: r.name, 'qty': tidy(r.qty), 'revenue': tidy(jsRound(r.revenue)), 'cost': tidy(jsRound(r.cost)), 'profit': tidy(jsRound(r.profit)), 'marginPct': r.margin.toStringAsFixed(1)},
      ]);
  return (
    body: [
      StatGrid(children: [
        StatCard(label: 'Gross profit', value: st.money(revenue - cost), sub: 'on ${st.money(revenue)} sales'),
        StatCard(label: 'Gross margin', value: '${revenue == 0 ? 0 : _whole((revenue - cost) / revenue * 100)}%', sub: 'target $goal% (Settings)'),
        StatCard(label: 'Priced below cost', value: '$below', sub: 'in stock now', color: below > 0 ? Theme.of(context).colorScheme.error : null),
        StatCard(label: 'Below $goal% margin', value: '${check.length - below}', sub: 'in stock now', color: context.tones.warn),
      ]),
      const SizedBox(height: 12),
      if (check.isNotEmpty) ReportTable(prices, settings: st, note: 'Change prices in Quick Edit. The margin here is profit as a share of the selling price.'),
      ReportTable(data, key: ValueKey('profit-$by'), settings: st,
          above: SegmentedButton<bool>(showSelectedIcon: false, segments: const [ButtonSegment(value: false, label: Text('Medicine')), ButtonSegment(value: true, label: Text('Category'))],
              selected: {byCategory}, onSelectionChanged: (v) => onBy(v.first))),
    ],
    pdf: () => [if (check.isNotEmpty) prices.pdf(), data.pdf()],
  );
}

ReportPage stockPage(BuildContext context, PharmacyData d, PharmacySettings st) {
  final v = stockValuation(d.products, d.stock), forms = _pairs(v.byForm, st);
  final figures = [
    ('Stock at cost', st.money(v.cost), '${countOf(v.items, 'item')} · each batch at its cost · expired not included'), ('Stock at retail', st.money(v.retail), "unexpired stock at today's prices"),
    ('Potential profit', st.money(v.retail - v.cost), 'retail less cost, unexpired stock'), ('Expired stock (cost)', st.money(v.expired), 'expired batches still in stock'),
  ];
  return (
    body: [
      StatGrid(children: [for (final (i, (l, x, s)) in figures.indexed) StatCard(label: l, value: x, sub: s, color: i == 3 ? Theme.of(context).colorScheme.error : null)]),
      const SizedBox(height: 12),
      ReportCard('By formulation (at cost, expired not included)', [StatementLines(forms, empty: 'No stock in hand.')]),
    ],
    pdf: () => [PdfTable(heading: 'Stock value', head: const ['', 'Amount', ''], numeric: const [1], body: [for (final (l, x, s) in figures) [l, x, s]]), _paper('By formulation (at cost, expired not included)', forms)],
  );
}

ReportPage lossesPage(BuildContext context, ({Shrinkage sum, List<LossRow> rows}) r, PharmacySettings st) {
  final sh = r.sum, bad = Theme.of(context).colorScheme.error;
  List<StatementLine> list(Map<String, double> m, String Function(String) name) =>
      [for (final e in stableSort(m.entries, (a, b) => a.value.compareTo(b.value))) (name(e.key), st.money(e.value), LineLook.plain)];
  final reasons = list(sh.byReason, (k) => reasonLabel(k == 'none' ? '' : k)), people = list(sh.byPerson, (k) => k);
  final figures = [
    ('Taken off by hand', st.money(sh.lost), 'counts, adjustments, edits, write-offs'), ('Found', st.money(sh.found), 'counted more than the system had'), ('Cost of sales', st.money(sh.sold), 'stock sold, at cost'),
    ('Shrinkage', sh.pct == null ? '—' : '${jsText(sh.pct!)}%', 'net loss ÷ cost of sales · aim for $shrinkTarget% or less'),
  ];
  final data = ReportData<LossRow>(name: 'stock-losses', table: 'report-losses', heading: 'Each change', rows: r.rows, empty: 'No stock changed by hand in this period', cols: [
    ReportCol('medicine', 'Medicine', (m) => m.medicine, sort: (m) => m.medicine.toLowerCase()),
    ReportCol('date', 'Date', (m) => showDate('${m.move['date']}'), sort: (m) => '${m.move['date']}', csv: (m) => m.move['date']),
    ReportCol('type', 'Type', (m) => '${m.move['type']}', sort: (m) => '${m.move['type']}'),
    ReportCol('qty', 'Qty', (m) => formatQty(m.qty), sort: (m) => m.qty, csv: (m) => tidy(m.qty), numeric: true),
    ReportCol('value', 'Value', (m) => st.money(m.value), sort: (m) => m.value, csv: (m) => tidy(jsRound(m.value)), tone: (m) => m.value < 0 ? ReportTone.bad : null, numeric: true),
    ReportCol('why', 'Why', (m) => m.why, sub: (m) => m.note == m.why ? null : m.note, sort: (m) => m.why, csv: (m) => [m.why, m.note].where((x) => x.isNotEmpty).join(': ')),
    ReportCol('user', 'By', (m) => '${m.move['user'] ?? ''}', sort: (m) => '${m.move['user']}'.toLowerCase()),
    ReportCol('approvedBy', 'Approved by', (m) => '${m.move['approvedBy'] ?? ''}', sort: (m) => '${m.move['approvedBy'] ?? ''}'),
  ]);
  return (
    body: [
      StatGrid(children: [
        for (final (i, (l, v, s)) in figures.indexed) StatCard(label: l, value: v, sub: s, color: i == 0 || (i == 3 && (sh.pct ?? 0) > shrinkTarget) ? bad : null),
      ]),
      const SizedBox(height: 12),
      _Beside(ReportCard('By reason', [StatementLines(reasons, empty: 'No stock changed by hand in this period.')]), ReportCard('By person', [StatementLines(people, empty: 'Nobody in this period.')])),
      ReportTable(data, settings: st),
    ],
    pdf: () => [
      PdfTable(heading: 'Stock losses', head: const ['', 'Amount', ''], numeric: const [1], body: [for (final (l, v, s) in figures) [l, v, s]]),
      _paper('By reason', reasons), _paper('By person', people), data.pdf(),
    ],
  );
}

ReportPage incomePage(Period p, PharmacyData d, PharmacySettings st, String Function(Object?) cat) {
  final off = p.writeOffs(d.byId), vat = _vat(p, st), title = 'Income statement · ${_dates(p)}';
  final lines = <StatementLine>[
    ('Sales (excluding tax)', st.money(p.revenue), LineLook.plain), ('Less: cost of goods sold', '(${st.money(p.cogs)})', LineLook.plain), ('Gross profit', st.money(p.grossProfit), LineLook.sub),
    for (final (k, v) in _byCategory(p, cat)) (k, '(${st.money(v)})', LineLook.indent),
    if (off > 0) ('Expired stock written off', '(${st.money(off)})', LineLook.indent),
    ('Total operating expenses', '(${st.money(p.expenseTotal + off)})', LineLook.sub), ('Net profit', st.money(p.grossProfit - p.expenseTotal - off), LineLook.grand),
    ('Tax collected (not income)', st.money(p.tax), LineLook.quiet),
  ];
  return (body: [ReportCard(title, [StatementLines(lines)]), vat.card], pdf: () => [_paper(title, lines), vat.pdf]);
}

ReportPage balancePage(({List<SheetGroup> assets, List<SheetGroup> liabilities, double totalAssets, double totalLiabilities, double equity, double expiredStock}) b, PharmacySettings st, String day) {
  List<StatementLine> group(SheetGroup g) => [
        (g.label, st.money(g.total), LineLook.sub),
        for (final (k, v) in g.rows.take(12)) (k, st.money(v), LineLook.indent),
        if (g.rows.length > 12) ('…and ${g.rows.length - 12} more', '', LineLook.indent),
      ];
  final title = 'Balance sheet · as at $day';
  final lines = <StatementLine>[
    ('What the pharmacy owns', '', LineLook.head), for (final g in b.assets) ...group(g), ('Total assets', st.money(b.totalAssets), LineLook.grand),
    ('What the pharmacy owes', '', LineLook.head), for (final g in b.liabilities) ...group(g), ('Total liabilities', st.money(b.totalLiabilities), LineLook.grand),
    ("Owner's equity (assets less liabilities)", st.money(b.equity), LineLook.grand),
    if (b.expiredStock > 0) ('Expired stock still on the shelves, not counted above', st.money(b.expiredStock), LineLook.quiet),
  ];
  return (
    body: [
      ReportCard(title, [
        StatementLines(lines),
        const SizedBox(height: 8),
        Builder(builder: (c) => Text('Worked out from your records: banks and the cash drawer (Finance), stock at cost, debtors, insurers, creditors and loans. Tax collected that is still to be paid to URA is not shown.', style: Theme.of(c).textTheme.bodySmall)),
      ]),
    ],
    pdf: () => [_paper(title, lines)],
  );
}

ReportPage cashFlowPage(CashFlow f, PharmacySettings st, String dates) {
  String money(double v) => v < 0 ? '(${st.money(-v)})' : st.money(v);
  final title = 'Cash flow statement · $dates';
  final lines = <StatementLine>[
    ('Cash and bank at the start', money(f.opening), LineLook.plain),
    ('Running the pharmacy', '', LineLook.head), for (final (k, v) in f.operating) (k, money(v), LineLook.indent), ('Net cash from running the pharmacy', money(f.operatingTotal), LineLook.sub),
    ('Borrowing and repaying', '', LineLook.head), for (final (k, v) in f.financing) (k, money(v), LineLook.indent), ('Net cash from loans', money(f.financingTotal), LineLook.sub),
    ('Change in cash and bank', money(f.net), LineLook.sub), ('Cash and bank at the end', money(f.closing), LineLook.grand),
  ];
  return (
    body: [
      ReportCard(title, [
        StatementLines(lines),
        const SizedBox(height: 8),
        Builder(builder: (c) => Text('Figures in brackets went out. Deposits, withdrawals and transfers between your own accounts are left out, because the money stays in the pharmacy.', style: Theme.of(c).textTheme.bodySmall)),
      ]),
    ],
    pdf: () => [_paper(title, lines)],
  );
}
