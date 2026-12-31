// The figures of the Reports tabs, ported from src/pages/Reports.tsx (shared cases: cases/reports.json). A period
// (from to to, both days included) and a branch ('all' or one).
import '../../../core/entities/product.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/day_board.dart' show soldBy;
import '../../../core/rules/js.dart';
import '../../../core/rules/packs.dart' show unitScaleAt;
import '../../../core/rules/stock.dart';
import '../../../core/rules/stock_control.dart';

double _n(Object? v) => num0(v);
bool _kit(Rec i) => i['kit'] is Map;

/// Totals by a key, largest first (equal ones in the order they came).
List<(String, double)> sumBy<T>(Iterable<T> xs, String Function(T) key, double Function(T) value) {
  final m = <String, double>{};
  for (final x in xs) {
    m[key(x)] = (m[key(x)] ?? 0) + value(x);
  }
  return stableSort(m.entries.map((e) => (e.key, e.value)), (a, b) => b.$2.compareTo(a.$2));
}

/// The records of the period and branch. Returns of part of a sale are among [sales] with negative figures, so every
/// sum is net of them.
class Period {
  Period({required this.from, required this.to, this.branch = 'all', required Iterable<Rec> sales, Iterable<Rec> purchases = const [], Iterable<Rec> expenses = const [],
      Iterable<Rec> movements = const [], String Function(String?) day = dayOf}) {
    bool here(Rec r) {
      if (branch != 'all' && (truthy(r['branchId']) ? '${r['branchId']}' : mainBranch) != branch) return false;
      final d = day('${r['date'] ?? ''}');
      return d.compareTo(from) >= 0 && d.compareTo(to) <= 0;
    }

    for (final s in sales.where(here)) {
      (s['status'] == 'refunded' ? refunds : this.sales).add(s);
    }
    this.purchases.addAll(purchases.where(here));
    this.expenses.addAll(expenses.where(here));
    this.movements.addAll(movements.where(here));
    _day = day;
  }
  final String from, to, branch;
  late final String Function(String?) _day;
  final sales = <Rec>[], refunds = <Rec>[], purchases = <Rec>[], expenses = <Rec>[], movements = <Rec>[];

  late final int receipts = sales.where((s) => !truthy(s['returnOf'])).length;
  late final List<Rec> returns = [for (final s in sales) if (truthy(s['returnOf'])) s];
  double _sum(Iterable<Rec> l, double Function(Rec) of) => l.fold(0, (a, r) => a + of(r));

  /// Sales without their tax
  late final double revenue = _sum(sales, (s) => _n(s['total']) - _n(s['tax']));
  late final double tax = _sum(sales, (s) => _n(s['tax']));
  late final double cogs = _sum(sales, (s) => _sum(recs(s['items']), (i) => _n(i['cost']) * _n(i['qty'])));
  late final double expenseTotal = _sum(expenses, (e) => _n(e['amount']));
  late final double discounts = _sum(sales, (s) => _n(s['discount']));
  double get grossProfit => revenue - cogs;

  /// Refunded sales, and what part returns gave back
  double get refunded => _sum(refunds, (s) => _n(s['total'])) - _sum(returns, (s) => _n(s['total']));

  /// Expired stock written off, at today's cost and in today's unit
  double writeOffs(Map<String, Product> byId) => _sum(movements.where((m) => m['type'] == 'Expired write-off'),
      (m) => -_n(m['qty']) * unitScaleAt(byId['${m['productId']}']?.raw, m['date']) * (byId['${m['productId']}']?.cost ?? 0));

  /// Every day of the period (at most 366) with its sales.
  List<(String, double)> daily() {
    final out = <(String, double)>[], byDay = <String, double>{};
    for (final s in sales) {
      final k = _day('${s['date'] ?? ''}');
      byDay[k] = (byDay[k] ?? 0) + _n(s['total']);
    }
    var d = DateTime.parse(from);
    final end = DateTime.parse(to);
    while (!d.isAfter(end) && out.length < 366) {
      final k = localDate(d);
      out.add((k, byDay[k] ?? 0));
      d = DateTime(d.year, d.month, d.day + 1);
    }
    return out;
  }
}

typedef StaffSales = ({String name, int count, double amount, double commission});

/// Sales, number of sales and commission of each person who sold, most first.
List<StaffSales> salesByStaff(List<Rec> sales, double commissionPct) {
  final count = <String, int>{};
  for (final s in sales) {
    count[soldBy(s)] = (count[soldBy(s)] ?? 0) + 1;
  }
  return [for (final (k, v) in sumBy(sales, soldBy, (s) => _n(s['total']))) (name: k, count: count[k] ?? 0, amount: v, commission: jsRound(v * commissionPct) / 100)];
}

typedef ProductSales = ({String product, double qty, double revenue, double cost, double profit});

/// Sales by product (name): quantity, revenue, cost, profit, largest revenue first. Quantities from before a
/// medicine's unit of issue changed are counted in its unit of today.
List<ProductSales> salesByProduct(List<Rec> sales, Map<String, Product> byId) {
  final m = <String, ({double qty, double revenue, double cost})>{};
  for (final s in sales) {
    for (final i in recs(s['items'])) {
      final name = '${i['name'] ?? ''}', q = _n(i['qty']), r = m[name] ?? (qty: 0.0, revenue: 0.0, cost: 0.0);
      m[name] = (qty: r.qty + q * (_kit(i) ? 1 : unitScaleAt(byId['${i['id']}']?.raw, s['date'])), revenue: r.revenue + q * _n(i['price']), cost: r.cost + q * _n(i['cost']));
    }
  }
  return stableSort([for (final e in m.entries) (product: e.key, qty: e.value.qty, revenue: e.value.revenue, cost: e.value.cost, profit: e.value.revenue - e.value.cost)],
      (a, b) => b.revenue.compareTo(a.revenue));
}

class ProfitRow {
  ProfitRow(this.key, this.name);
  final String key, name;
  double qty = 0, revenue = 0, cost = 0;
  double get profit => revenue - cost;
  double get margin => revenue > 0 ? (revenue - cost) / revenue * 100 : 0;
}

/// Profit per medicine or per category (the line's share of a sale discount comes off its revenue).
List<ProfitRow> profitRows(List<Rec> sales, Map<String, Product> byId, {bool byCategory = false}) {
  final m = <String, ProfitRow>{};
  for (final s in sales) {
    for (final i in recs(s['items'])) {
      final p = byId['${i['id']}'], q = _n(i['qty']), amount = q * _n(i['price']), name = '${i['name'] ?? ''}';
      // a kit's profit is from its medicines' costs; by category, kits are one group
      final key = !byCategory ? (truthy(i['id']) ? '${i['id']}' : name) : _kit(i) ? 'Kits' : [p?.category ?? '', p?.form ?? '', 'Other'].firstWhere((x) => x.isNotEmpty);
      final r = m.putIfAbsent(key, () => ProfitRow(key, byCategory ? key : name));
      final share = _n(s['subtotal']) > 0 ? amount / _n(s['subtotal']) : 0;
      r.qty += _kit(i) ? q : q * unitScaleAt(p?.raw, s['date']);
      r.revenue += amount - _n(s['discount']) * share;
      r.cost += q * _n(i['cost']);
    }
  }
  return stableSort(m.values, (a, b) => b.profit.compareTo(a.profit));
}

typedef PriceCheck = ({Product p, double margin, double stock});

/// In-stock medicines whose price today is below cost or below the target margin, worst first.
List<PriceCheck> priceCheck(Iterable<Product> products, double Function(String) stockOf, double target) => stableSort([
      for (final p in products)
        if (stockOf(p.id) > 0 && p.price > 0 && p.cost > 0 && (p.price - p.cost) / p.price * 100 < target) (p: p, margin: (p.price - p.cost) / p.price * 100, stock: stockOf(p.id)),
    ], (a, b) => a.margin.compareTo(b.margin));

/// The price that gives the target margin.
double priceForMargin(double cost, double target) => (cost / (1 - target / 100)).ceilToDouble();

typedef IdleStock = ({Product p, double stock, double value});

class AbcRow {
  AbcRow(this.id, this.name, this.form, this.cost, this.stock);
  final String id, name, form;
  double qty = 0, revenue = 0, cost;
  final double? stock;
  double value = 0, perDay = 0, cumPct = 0;
  double? daysLeft;
  String cls = 'C';
}

/// Consumption & ABC: units used × cost per medicine, ranked; class by where an item starts (A below 80% of the value
/// so far, B below 95%, C the rest); fast movers about to run out; medicines in stock that did not sell.
({List<AbcRow> rows, double total, int days, List<IdleStock> idle}) consumption(List<Rec> sales, Map<String, Product> byId,
    double Function(String) stockOf, {required String from, required String to}) {
  // whole days, so that a change of the clocks can't take one away
  final days = DateTime.parse('${to}T00:00:00Z').difference(DateTime.parse('${from}T00:00:00Z')).inDays + 1;
  final periodDays = days < 1 ? 1 : days;
  final m = <String, AbcRow>{};
  for (final s in sales) {
    for (final line in recs(s['items'])) {
      // a kit's medicines are consumed one by one: they count here, with no takings of their own
      for (final i in _kit(line) ? [for (final c in recs((line['kit'] as Map)['components'])) {...c, 'price': 0}] : [line]) {
        final id = '${i['id'] ?? ''}', name = '${i['name'] ?? ''}', p = byId[id], q = _n(i['qty']);
        final r = m.putIfAbsent(id.isEmpty ? name : id, () => AbcRow(id, name, p?.form ?? '', (p?.cost ?? 0) != 0 ? p!.cost : _n(i['cost']), p == null ? null : stockOf(p.id)));
        r.qty += q * unitScaleAt(p?.raw, s['date']); // in today's unit, valued at today's cost
        r.revenue += q * _n(i['price']);
        if ((p?.cost ?? 0) != 0) r.cost = p!.cost;
      }
    }
  }
  var list = m.values.toList();
  for (final r in list) {
    r.value = r.qty * r.cost;
    r.perDay = r.qty / periodDays;
    r.daysLeft = r.perDay > 0 && r.stock != null ? r.stock! / r.perDay : null;
  }
  list = stableSort(list, (a, b) => b.value.compareTo(a.value));
  final total = list.fold<double>(0, (a, r) => a + r.value);
  final denom = total == 0 ? 1 : total;
  var cum = 0.0;
  for (final r in list) {
    final before = cum / denom * 100;
    cum += r.value;
    r.cumPct = cum / denom * 100;
    r.cls = before < 80 ? 'A' : before < 95 ? 'B' : 'C';
  }
  final sold = {for (final r in list) r.id};
  final idle = stableSort([for (final p in byId.values) if (stockOf(p.id) > 0 && !sold.contains(p.id)) (p: p, stock: stockOf(p.id), value: stockOf(p.id) * p.cost)],
    (a, b) => b.value.compareTo(a.value));
  return (rows: list, total: total, days: periodDays, idle: idle);
}

/// Stock valuation now: at cost (each batch, expired apart), at retail (unexpired stock at today's prices), by formulation.
({double cost, double retail, double expired, int items, List<(String, double)> byForm}) stockValuation(Iterable<Product> products, StockView stock, {DateTime? now}) {
  final inStock = products.where((p) => stock.stockOf(p.id) > 0).toList();
  final sv = stockValue(inStock, stock.batchesOf, now: now);
  double sellable(Product p) => stock.batchesOf(p.id).fold<double>(0, (a, b) => a + (b.qty > 0 && !(b.expiry.isNotEmpty && daysUntil(b.expiry, now: now) < 0) ? b.qty : 0));
  final retail = inStock.fold<double>(0, (a, p) => a + sellable(p) * p.price);
  return (
    cost: sv.value, retail: retail, expired: sv.expired, items: inStock.length,
    byForm: sumBy(inStock, (p) => p.form.isEmpty ? '—' : p.form, (p) => batchValue(p, stock.batchesOf(p.id), now: now).value),
  );
}

/// Stock changed by hand in the period, one row a movement: what it was worth and why.
typedef LossRow = ({Rec move, String medicine, double qty, double value, String why, String note});

({Shrinkage sum, List<LossRow> rows}) lossReport(Iterable<Rec> movements, {required String from, required String to, required CostOf costOf, String? branch, required String Function(String id) nameOf}) {
  final last = DateTime.parse(to), a = DateTime.parse(from).toUtc().toIso8601String(), b = DateTime(last.year, last.month, last.day + 1).toUtc().toIso8601String();
  final rows = [
    for (final m in movements)
      if (correctionTypes.contains('${m['type']}') && '${m['date'] ?? ''}'.compareTo(a) >= 0 && '${m['date'] ?? ''}'.compareTo(b) < 0 && (branch == null || (truthy(m['branchId']) ? m['branchId'] : mainBranch) == branch))
        (
          move: m, medicine: nameOf('${m['productId']}'), qty: _n(m['qty']), value: _n(m['qty']) * costOf(m), note: truthy(m['note']) ? '${m['note']}' : '',
          why: m['type'] == 'Expired write-off' ? 'Expired' : m['type'] == 'Stock count' ? 'Count correction' : truthy(m['reason']) ? reasonLabel('${m['reason']}') : 'No reason given',
        ),
  ];
  return (sum: shrinkage(movements, from: a, to: b, costOf: costOf, branch: branch), rows: stableSort(rows, (x, y) => x.value.compareTo(y.value)));
}

/// What each report counts, said on the page (src/pages/Reports.jsx DEFS).
const reportDefinitions = <String, String>{
  'checks': 'Refunds and returns, discounts and items taken off a saved sale, under the person who did it.',
  'compare': 'Sales less tax; expenses with no branch count under the main branch; losses are counts, adjustments and write-offs at cost. The highest sales and profit are in green. The Branch choice above is not used here.',
  'suppliers': 'Days run from marking an order as sent to receiving it; short is what was ordered and did not come; prices compare the first and last delivery of each medicine in these dates. Days and shortages need an order: make it on the Reorder page, mark it as sent, then receive the delivery from it.',
  'prices': 'Every selling price and cost changed since version 1.57; earlier changes are in the Audit Log.',
  'sales': 'Sales include tax and exclude refunded receipts.',
  'lines': 'Every medicine sold; refunded receipts left out.',
  'products': 'Revenue is quantity × price per line, before receipt discounts.',
  'profit': 'Gross profit = sales less tax, less the cost recorded on each line.',
  'purchases': 'Deliveries received in the period, at invoice cost.',
  'expenses': 'Expenses recorded in Finance in the period.',
  'income': 'Sales less tax, cost of goods, expenses and expired write-offs.',
  'balance': "What the pharmacy owns and owes today, for the whole pharmacy; stock is this device's branch, at cost.",
  'cashflow': 'Money that came in and went out of the cash drawer and banks, for the whole pharmacy; moves between your own accounts are left out.',
  'losses': 'Counts, adjustments, inventory edits and expired write-offs, at cost; shrinkage is the net loss as a share of the cost of sales.',
  'consumption': 'Medicines ranked by sales value (A = top 80%).',
  'stock': 'Each batch at its cost; expired batches shown apart.',
};

/// The branch and dates a report covers, for the page and its PDF. [branchName] is empty with one branch.
String reportScope({required String tab, required String from, required String to, required String branchName, required String today}) =>
    [if (branchName.isNotEmpty) branchName, tab == 'stock' || tab == 'balance' ? "As at $today (this device's branch stock)" : '$from to $to'].join(' · ');

/// Expenses have no branch (they are for the whole pharmacy); a report for one branch counts them under the main branch.
/// Returns the warning to show, or '' when there is nothing to say.
String expenseScopeNote({required String tab, required String branch, required int branches}) {
  if (branches < 2 || branch == 'all' || !const {'expenses', 'income'}.contains(tab)) return '';
  return branch == mainBranch
      ? 'Expenses are recorded for the whole pharmacy, not per branch; all of them are counted under the main branch.'
      : 'Expenses are recorded for the whole pharmacy, not per branch, so none are counted for this branch. Choose All branches or the main branch to see them.';
}
