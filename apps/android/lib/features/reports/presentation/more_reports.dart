// Refunds & discounts by person, branches side by side, the supplier scorecard and price changes
// (src/components/MoreReports.tsx).
import 'package:material_ui/material_ui.dart';

import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/branch_compare.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/price_log.dart' show priceWords;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/staff_checks.dart';
import '../../../core/rules/stock_control.dart' show CostOf;
import '../../../core/rules/supplier_score.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import 'report_table.dart';

String _pct(double? v) => v == null ? '—' : '${jsText(jsRound(v * 1000) / 10)}%';

ReportData<StaffChecks> checksData(List<StaffChecks> people, PharmacySettings st) {
  String both(int n, double v) => n == 0 ? '—' : '$n · ${st.money(v)}';
  return ReportData(name: 'refunds-and-discounts-by-person', table: 'report-checks', heading: 'Refunds and discounts by person', rows: people, empty: 'No sales in these dates.', cols: [
    ReportCol('name', 'Staff', (r) => r.name, sort: (r) => r.name.toLowerCase()),
    ReportCol('refunds', 'Refunds', (r) => both(r.refunds, r.refundValue), sort: (r) => r.refundValue, csv: (r) => r.refundValue, numeric: true),
    ReportCol('discounts', 'Discounts', (r) => both(r.discounts, r.discountValue), sort: (r) => r.discountValue, csv: (r) => r.discountValue, numeric: true),
    ReportCol('removed', 'Removed from sales', (r) => both(r.removed, r.removedValue), sort: (r) => r.removedValue, csv: (r) => r.removedValue, numeric: true),
    ReportCol('given', 'Together', (r) => st.money(r.given), sort: (r) => r.given, csv: (r) => r.given, numeric: true),
    ReportCol('share', 'Against own sales', (r) => _pct(r.share), sort: (r) => r.share ?? -1, numeric: true),
  ]);
}

ReportData<StaffCheck> checksListData(List<StaffCheck> list, PharmacySettings st) =>
    ReportData(name: 'refunds-and-discounts', table: 'report-checks-list', heading: 'Each one', rows: list, empty: 'No refunds, discounts or removed items in these dates.', cols: [
      ReportCol('receipt', 'Receipt', (r) => r.receipt.isEmpty ? '—' : r.receipt, sort: (r) => r.receipt),
      ReportCol('date', 'When', (r) => showDateTime(r.date), sort: (r) => r.date, csv: (r) => r.date),
      ReportCol('who', 'Staff', (r) => r.who, sort: (r) => r.who.toLowerCase()),
      ReportCol('what', 'What', (r) => r.what, sort: (r) => r.what, tone: (r) => r.what == 'Discount' ? null : ReportTone.warn),
      ReportCol('amount', 'Amount', (r) => st.money(r.amount), sort: (r) => r.amount, csv: (r) => r.amount, numeric: true),
      ReportCol('why', 'Reason or items', (r) => r.why.isEmpty ? '—' : r.why, sub: (r) => r.ok.isEmpty ? null : 'approved by ${r.ok}', csv: (r) => r.why),
    ]);

ReportData<BranchFigures> compareData({required List<Rec> branches, required List<Rec> sales, required List<Rec> expenses, required List<Rec> movements, required CostOf costOf,
    required String from, required String to, required PharmacySettings st}) {
  final end = DateTime.parse(to), day = RegExp(r'^\d{4}-\d{2}-\d{2}$');
  final rows = compareBranches(branches: branches, sales: sales, expenses: expenses, movements: movements, costOf: costOf, inPeriod: (d) {
    final x = day.hasMatch('$d') ? '$d' : dayOf('$d');
    return x.compareTo(from) >= 0 && x.compareTo(to) <= 0;
  }, from: DateTime.parse(from).toUtc().toIso8601String(), to: DateTime(end.year, end.month, end.day + 1).toUtc().toIso8601String())
    ..sort((a, b) => b.revenue.compareTo(a.revenue));
  ReportCol<BranchFigures> money(String key, String label, double Function(BranchFigures r) of, {bool bad = false}) {
    final best = rows.fold<double>(double.negativeInfinity, (a, r) => of(r) > a ? of(r) : a);
    return ReportCol(key, label, (r) => st.money(of(r)), sort: (r) => of(r), csv: (r) => jsRound(of(r)), numeric: true,
        tone: (r) => of(r) < 0 || (bad && of(r) > 0) ? ReportTone.bad : !bad && rows.length > 1 && of(r) > 0 && of(r) == best ? ReportTone.good : null);
  }

  return ReportData(name: 'branches-compared-$from-to-$to', table: 'report-compare', heading: 'Branches compared', rows: rows, empty: 'No branches.', cols: [
    ReportCol('name', 'Branch', (r) => r.name, sub: (r) => '${countOf(r.count, 'sale')} · ${st.money(r.average)} each', sort: (r) => r.name.toLowerCase(), csv: (r) => r.name),
    money('revenue', 'Sales', (r) => r.revenue),
    money('profit', 'Gross profit', (r) => r.profit),
    ReportCol('margin', 'Margin', (r) => _pct(r.margin), sort: (r) => r.margin ?? -1, numeric: true),
    ReportCol('expenses', 'Expenses', (r) => st.money(r.expenses), sort: (r) => r.expenses, csv: (r) => r.expenses, numeric: true),
    money('losses', 'Stock losses', (r) => r.losses, bad: true),
    money('left', 'Left', (r) => r.left),
  ]);
}

ReportData<SupplierScore> suppliersData(List<Rec> purchases, List<Rec> orders, PharmacySettings st) =>
    ReportData(name: 'suppliers', table: 'report-suppliers', heading: 'Suppliers', rows: supplierScores(purchases, orders), empty: 'No deliveries in these dates.', cols: [
      ReportCol('name', 'Supplier', (r) => r.name, sub: (r) => countOf(r.deliveries, 'delivery', 'deliveries'), sort: (r) => r.name.toLowerCase(), csv: (r) => r.name),
      ReportCol('total', 'Bought', (r) => st.money(r.total), sort: (r) => r.total, csv: (r) => r.total, numeric: true),
      ReportCol('days', 'Days to arrive', (r) => r.days == null ? 'No order' : jsText(r.days!), sub: (r) => r.days == null ? null : countOf(r.timed, 'order'), sort: (r) => r.days ?? 1e9, csv: (r) => r.days ?? '', numeric: true),
      ReportCol('short', 'Came short', (r) => r.shortPct == null ? 'No order' : '${jsText(r.shortPct!)}%', sub: (r) => r.shortLines.firstOrNull, sort: (r) => r.shortPct ?? -1,
          csv: (r) => r.shortPct == null ? '' : '${jsText(r.shortPct!)}%', tone: (r) => (r.shortPct ?? 0) >= 10 ? ReportTone.warn : null, numeric: true),
      ReportCol('move', 'Prices', (r) => r.move == null ? 'Bought once' : '${r.move! > 0 ? '+' : ''}${jsText(r.move!)}%',
          sub: (r) => r.rises.isEmpty ? null : '${r.rises.first.name}: ${st.money(r.rises.first.from)} to ${st.money(r.rises.first.to)}', sort: (r) => r.move ?? -1e9,
          csv: (r) => r.move == null ? '' : '${jsText(r.move!)}%', tone: (r) => r.move == null || r.move == 0 ? null : r.move! > 0 ? ReportTone.bad : ReportTone.good, numeric: true),
    ]);

/// Retail, Wholesale or Cost, in words
String priceWord(Object? k) => priceWords['$k'] ?? '$k';
int _change(Rec c) => num0(c['from']) == 0 ? 0 : jsRound((num0(c['to']) - num0(c['from'])) / num0(c['from']) * 100).toInt();

ReportData<Rec> pricesData(List<Rec> rows, PharmacySettings st) => ReportData(name: 'price-changes', table: 'report-prices', heading: 'Price changes', rows: rows, empty: 'No price was changed in these dates.', cols: [
      ReportCol('name', 'Medicine', (c) => '${c['name'] ?? ''}', sort: (c) => '${c['name']}'.toLowerCase()),
      ReportCol('date', 'When', (c) => showDateTime('${c['date']}'), sort: (c) => '${c['date']}', csv: (c) => c['date']),
      ReportCol('k', 'Price', (c) => priceWord(c['k']), sort: (c) => '${c['k']}'),
      ReportCol('from', 'From', (c) => st.money(num0(c['from'])), sort: (c) => num0(c['from']), csv: (c) => c['from'], numeric: true),
      ReportCol('to', 'To', (c) => st.money(num0(c['to'])), sort: (c) => num0(c['to']), csv: (c) => c['to'], numeric: true),
      ReportCol('change', 'Change', (c) => '${_change(c) > 0 ? '+' : ''}${_change(c)}%', sort: (c) => _change(c), tone: (c) => _change(c) < 0 ? ReportTone.bad : null, numeric: true),
      ReportCol('by', 'Changed by', (c) => '${c['by'] ?? ''}', sub: (c) => '${c['how'] ?? ''}', sort: (c) => '${c['by']}'.toLowerCase(), csv: (c) => c['by']),
    ]);

/// Who refunded, discounted or took items off a saved sale
class ChecksReport extends StatefulWidget {
  const ChecksReport({super.key, required this.checks, required this.settings});
  final ({List<StaffCheck> list, List<StaffChecks> people}) checks;
  final PharmacySettings settings;
  @override
  State<ChecksReport> createState() => _ChecksReportState();
}

class _ChecksReportState extends State<ChecksReport> {
  String _who = '';
  @override
  Widget build(BuildContext context) {
    final (:list, :people) = widget.checks;
    final who = people.any((p) => p.name == _who) ? _who : '';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Under the person who did it, whoever made the sale. A high figure is a reason to ask, not proof of anything.', style: Theme.of(context).textTheme.bodySmall),
      const SizedBox(height: 8),
      ReportTable(checksData(people, widget.settings), settings: widget.settings),
      const SizedBox(height: 8),
      Align(
        alignment: Alignment.centerLeft,
        child: SizedBox(width: 260, child: DropdownButtonFormField<String>(
          key: const Key('checks-who'),
          initialValue: who,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Staff', isDense: true),
          items: [const DropdownMenuItem(value: '', child: Text('Everyone')), for (final p in people) DropdownMenuItem(value: p.name, child: Text(p.name))],
          onChanged: (v) => setState(() => _who = v ?? ''),
        )),
      ),
      const SizedBox(height: 8),
      ReportTable(checksListData([for (final c in list) if (who.isEmpty || c.who == who) c], widget.settings), key: ValueKey('checks-$who'), settings: widget.settings),
    ]);
  }
}

/// Every selling price and cost changed in the dates
class PricesReport extends StatefulWidget {
  const PricesReport({super.key, required this.changes, required this.settings});
  final List<Rec> changes;
  final PharmacySettings settings;
  @override
  State<PricesReport> createState() => _PricesReportState();
}

class _PricesReportState extends State<PricesReport> {
  String _k = 'all';
  @override
  Widget build(BuildContext context) {
    final all = widget.changes, selling = all.where((c) => c['k'] != 'cost');
    final up = selling.where((c) => num0(c['to']) > num0(c['from'])).length, down = selling.where((c) => num0(c['to']) < num0(c['from'])).length;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      StatGrid(children: [
        StatCard(label: 'Selling prices raised', value: '$up'),
        StatCard(label: 'Selling prices lowered', value: '$down', color: down > 0 ? context.tones.warn : null),
        StatCard(label: 'Costs changed', value: '${all.length - selling.length}'),
      ]),
      const SizedBox(height: 8),
      Wrap(spacing: 6, children: [
        for (final (k, l) in const [('all', 'All'), ('price', 'Retail'), ('wholesale', 'Wholesale'), ('cost', 'Cost')])
          ChoiceChip(label: Text(l), selected: _k == k, onSelected: (_) => setState(() => _k = k)),
      ]),
      const SizedBox(height: 8),
      ReportTable(pricesData(_k == 'all' ? all : [for (final c in all) if (c['k'] == _k) c], widget.settings), key: ValueKey('prices-$_k'), settings: widget.settings),
    ]);
  }
}
