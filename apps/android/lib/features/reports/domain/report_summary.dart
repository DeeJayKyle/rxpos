// The one plain line each report opens with (UI batch 3, F9): the same wording as src/reportSummary.js.

import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import 'report_tabs.dart';

int? _pct(double cur, double prev) => prev > 0 ? jsRound((cur - prev) / prev * 100).toInt() : null;
String _change(int? p) => p == null ? '' : p == 0 ? 'level on the period before' : '${p > 0 ? 'up' : 'down'} ${p.abs()}% on the period before';

String reportSummary(String tab, {
  required String Function(num) money,
  double sales = 0, double prevSales = 0, int receipts = 0, String? topProduct, int? topProductShare, int lines = 0,
  double purchases = 0, String? topSupplier, double expenses = 0, String? topCategory,
  double profit = 0, int? margin, double? prevProfit, double stockValue = 0, double expiredValue = 0,
}) {
  switch (tab) {
    case 'sales':
      if (receipts == 0) return 'No sales in these dates.';
      final c = _change(_pct(sales, prevSales));
      return '${money(sales)} from $receipts sale${receipts == 1 ? '' : 's'}${c.isEmpty ? '' : ', $c'}${topProduct == null ? '' : '; $topProduct sold most'}.';
    case 'products':
      return topProduct == null ? 'Nothing sold in these dates.' : '$topProduct sold most${(topProductShare ?? 0) == 0 ? '' : ': $topProductShare% of the sales'}.';
    case 'lines':
      return lines == 0 ? 'Nothing sold in these dates.' : '$lines medicine line${lines == 1 ? '' : 's'} sold in these dates.';
    case 'purchases':
      return purchases > 0 ? '${money(purchases)} bought${topSupplier == null ? '' : ', most from $topSupplier'}.' : 'No deliveries received in these dates.';
    case 'expenses':
      return expenses > 0 ? '${money(expenses)} spent${topCategory == null ? '' : '; $topCategory the largest'}.' : 'No expenses in these dates.';
    case 'profit' || 'income':
      if (sales <= 0) return 'No sales in these dates, so no profit yet.';
      final c = prevProfit == null ? '' : ', ${_change(_pct(profit, prevProfit)).isEmpty ? 'the first period with figures' : _change(_pct(profit, prevProfit))}';
      return '${profit >= 0 ? 'A profit of' : 'A loss of'} ${money(profit.abs())}${margin == null ? '' : ' ($margin% of sales)'}$c.';
    case 'stock':
      return stockValue > 0 ? '${money(stockValue)} of stock at cost${expiredValue > 0 ? '; ${money(expiredValue)} has expired' : ''}.' : 'No stock in hand.';
    default:
      return '';
  }
}

/// That line for the period [p], from its own records. [sales]: every sale at hand, for the period before.
String reportLine(String tab, Period p, {required Iterable<Rec> sales, required List<ProductSales> products,
    required String Function(Object? id) categoryOf, ({double value, double expired}) stock = (value: 0, expired: 0), required String Function(num) money, String Function(String?) day = dayOf}) {
  final from = DateTime.parse('${p.from}T00:00:00Z'), span = DateTime.parse('${p.to}T00:00:00Z').difference(from).inDays + 1;
  String utc(int back) => from.subtract(Duration(days: back)).toIso8601String().substring(0, 10);
  final prev = Period(from: utc(span), to: utc(1), branch: p.branch, sales: sales, day: day);
  final share = products.isEmpty || p.revenue == 0 ? null : jsRound(products.first.revenue / p.revenue * 100).toInt();
  return reportSummary(tab, money: money, sales: p.revenue + p.tax, prevSales: prev.revenue + prev.tax, receipts: p.receipts,
      topProduct: products.firstOrNull?.product, topProductShare: share, lines: p.sales.fold(0, (a, x) => a + recs(x['items']).length),
      purchases: p.purchases.fold(0, (a, x) => a + num0(x['total'])), topSupplier: sumBy(p.purchases, (x) => '${x['supplierName'] ?? ''}', (x) => num0(x['total'])).firstOrNull?.$1,
      expenses: p.expenseTotal, topCategory: sumBy(p.expenses, (e) => categoryOf(e['categoryId']), (e) => num0(e['amount'])).firstOrNull?.$1,
      profit: p.grossProfit, margin: p.revenue == 0 ? null : jsRound(p.grossProfit / p.revenue * 100).toInt(), prevProfit: prev.sales.isEmpty ? null : prev.grossProfit,
      stockValue: stock.value, expiredValue: stock.expired);
}
