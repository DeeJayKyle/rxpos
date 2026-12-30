// Every branch on one phone screen (src/components/BranchesNow.tsx): sales, cash and who is working, for today, yesterday
// or the last 7 days, beside the same length of time before.
import '../../../core/rules/cash_moves.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/insurance.dart' show clientOwes;
import '../../../core/rules/js.dart';
import '../../../core/rules/tenders.dart';

final _phoneMoney = RegExp('momo|mobile|mtn|airtel', caseSensitive: false);

class BranchNow {
  BranchNow(this.id, this.name, {this.sales = 0, this.count = 0, this.before = 0, this.credit = 0, this.momo = 0, this.cash = 0, this.working = const []});
  final String id, name;
  double sales, before, credit, momo, cash;
  int count;
  final List<String> working;
}

String dayBefore(String day, int n) => localDate(DateTime.parse('${day}T12:00:00').subtract(Duration(days: n)));

/// The days of a period ('today', 'yesterday' or 'week'), the last first
List<String> spanDays(String span, String today) => switch (span) { 'today' => [today], 'yesterday' => [dayBefore(today, 1)], _ => [for (var i = 0; i < 7; i++) dayBefore(today, i)] };

List<BranchNow> branchesNow(Iterable<Rec> branches, Tables db, {required String span, required String today}) {
  final days = spanDays(span, today), before = {for (final d in days) dayBefore(d, days.length == 7 ? 7 : 1)};
  bool at(Rec r, Rec b) => (truthy(r['branchId']) ? r['branchId'] : 'main') == b['id'];
  return [
    for (final b in branches)
      () {
        final id = '${b['id']}';
        final r = BranchNow(id, '${b['name']}', cash: days.fold<double>(0, (a, d) => a + dayCash(db, id, d).net), working: [
          for (final s in {for (final s in db['shifts'] ?? const <Rec>[]) if (at(s, b) && !truthy(s['closedAt'])) '${s['user']}'}) s,
        ]);
        for (final s in db['sales'] ?? const <Rec>[]) {
          if (!at(s, b) || s['status'] == 'refunded') continue;
          final d = dayOf('${s['date']}');
          if (before.contains(d)) r.before += num0(s['total']);
          if (!days.contains(d)) continue;
          r.sales += num0(s['total']);
          if (!truthy(s['returnOf'])) r.count++;
          r.credit += clientOwes(s);
          for (final e in totalByMethod(s).entries) {
            if (_phoneMoney.hasMatch(e.key)) r.momo += e.value;
          }
        }
        return r;
      }(),
  ];
}

/// The branches together
BranchNow together(List<BranchNow> rows) {
  double sum(double Function(BranchNow) of) => rows.fold(0, (a, r) => a + of(r));
  return BranchNow('', 'Together', sales: sum((r) => r.sales), count: rows.fold(0, (a, r) => a + r.count), before: sum((r) => r.before), credit: sum((r) => r.credit), momo: sum((r) => r.momo), cash: sum((r) => r.cash));
}
