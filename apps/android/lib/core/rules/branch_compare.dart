// Branches side by side for a period, ported from src/branchcompare.ts: sales, profit, expenses and stock losses.
import 'js.dart';
import 'kits.dart' show rawSaleItems;
import 'stock_control.dart';

typedef BranchFigures = ({String id, String name, int count, double revenue, double average, double profit, double? margin, double expenses, double losses, double? lossPct, double left});

/// [inPeriod] takes a record's date; [from] and [to] are the ISO start and end for the stock lines. Expenses with no
/// branch are the main branch's.
List<BranchFigures> compareBranches({required Iterable<Rec> branches, required List<Rec> sales, required List<Rec> expenses, required List<Rec> movements, required CostOf costOf,
    required bool Function(Object? date) inPeriod, required String from, required String to}) => [
      for (final b in branches)
        () {
          bool at(Rec r) => (truthy(r['branchId']) ? r['branchId'] : 'main') == b['id'];
          final here = [for (final s in sales) if (s['status'] != 'refunded' && at(s) && inPeriod(s['date'])) s];
          final revenue = here.fold<double>(0, (a, s) => a + num0(s['total']) - num0(s['tax']));
          final cost = here.fold<double>(0, (a, s) => a + rawSaleItems(s).fold<double>(0, (x, i) => x + num0(i['cost']) * num0(i['qty'])));
          final spent = expenses.where((e) => at(e) && inPeriod(e['date'])).fold<double>(0, (a, e) => a + num0(e['amount']));
          final lost = shrinkage(movements, from: from, to: to, costOf: costOf, branch: '${b['id']}');
          final count = here.where((s) => !truthy(s['returnOf'])).length, profit = revenue - cost;
          return (id: '${b['id']}', name: '${b['name']}', count: count, revenue: revenue, average: count == 0 ? 0.0 : revenue / count, profit: profit, margin: revenue == 0 ? null : profit / revenue,
            expenses: spent, losses: lost.net, lossPct: lost.pct, left: profit - spent - lost.net);
        }(),
    ];
