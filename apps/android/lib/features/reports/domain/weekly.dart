// The weekly summary (src/pages/Weekly.tsx weeklyStats, src/weeklytext.ts): a week (Monday to Sunday) against the week
// before: totals, sales by day, top sellers, items that stood out or slowed down, the team, payment methods. Proved with
// the shared cases (cases/reports.json).
import '../../../core/rules/cashier_desk.dart' show soldBy;
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/tenders.dart';

const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/// Monday of the week containing [date], shifted by [weeks].
DateTime weekStart(DateTime date, [int weeks = 0]) => DateTime(date.year, date.month, date.day - (date.weekday - 1) + weeks * 7);

double pct(double a, double b) => b != 0 ? (a - b) / b * 100 : (a != 0 ? 100 : 0);

typedef WeekItem = ({String id, String name, double qty, double amount, double before, double growth});

class WeekStats {
  WeekStats({required this.start, required this.end, required this.total, required this.prevTotal, required this.count, required this.prevCount, required this.profit,
      required this.prevProfit, required this.byDay, required this.top, required this.risers, required this.fallers, required this.staff, required this.payments});
  final String start, end;
  final double total, prevTotal, profit, prevProfit;
  final int count, prevCount;
  final List<(String, double, double)> byDay;
  final List<WeekItem> top, risers, fallers;
  final List<(String, int, double)> staff;
  final List<(String, double)> payments;
  double get basket => count == 0 ? 0 : total / count;
  (String, double, double) get best => byDay.reduce((a, d) => d.$2 > a.$2 ? d : a);
}

/// The first day whose sales the week starting [start] needs, from the start of that month: a week further back then
/// doesn't ask the cloud again each time.
String weekNeeds(DateTime start) => '${localDate(DateTime(start.year, start.month, start.day - 7)).substring(0, 8)}01';

WeekStats weeklyStats(Iterable<Rec> all, DateTime start, {String branch = 'all'}) {
  String day(int n) => localDate(DateTime(start.year, start.month, start.day + n));
  final s = day(0), e = day(7), ps = day(-7);
  final cur = <Rec>[], prev = <Rec>[];
  final now = List.filled(7, 0.0), then = List.filled(7, 0.0);
  final days = {for (var i = -7; i < 7; i++) day(i): i};
  for (final x in all) {
    if (x['status'] == 'refunded' || (branch != 'all' && (truthy(x['branchId']) ? x['branchId'] : mainBranch) != branch)) continue;
    // by the sale's local day, not its UTC time
    final d = dayOf('${x['date'] ?? ''}');
    if (d.compareTo(ps) < 0 || d.compareTo(e) >= 0) continue;
    (d.compareTo(s) >= 0 ? cur : prev).add(x);
    final i = days[d];
    if (i != null) (i >= 0 ? now : then)[i % 7] += num0(x['total']);
  }
  double sum(List<Rec> l) => l.fold(0, (a, x) => a + num0(x['total']));
  // a return of part of a sale is not a sale (src/returns.ts)
  int n(List<Rec> l) => l.where((x) => !truthy(x['returnOf'])).length;
  double profit(List<Rec> l) =>
      l.fold(0, (a, x) => a + recs(x['items']).fold<double>(0, (b, i) => b + num0(i['qty']) * (num0(i['price']) - num0(i['cost']))) - num0(x['discount']));
  Map<String, ({String name, double qty, double amount})> items(List<Rec> l) {
    final m = <String, ({String name, double qty, double amount})>{};
    for (final x in l) {
      for (final i in recs(x['items'])) {
        final id = '${i['id'] ?? ''}', q = num0(i['qty']), r = m[id];
        m[id] = (name: r?.name ?? '${i['name'] ?? ''}', qty: (r?.qty ?? 0) + q, amount: (r?.amount ?? 0) + q * num0(i['price']));
      }
    }
    return m;
  }

  final ci = items(cur), pi = items(prev);
  final each = [
    for (final MapEntry(:key, value: r) in ci.entries)
      (id: key, name: r.name, qty: r.qty, amount: r.amount, before: pi[key]?.amount ?? 0.0, growth: pct(r.amount, pi[key]?.amount ?? 0)),
  ];
  final slower = [
    for (final MapEntry(:key, value: r) in pi.entries)
      (id: key, name: r.name, qty: r.qty, amount: ci[key]?.amount ?? 0.0, before: r.amount, growth: pct(ci[key]?.amount ?? 0, r.amount)),
  ];
  final staff = <String, (int, double)>{}, pay = <String, double>{};
  for (final x in cur) {
    final by = soldBy(x), k = by.isNotEmpty ? by : (truthy(x['createdBy']) ? '${x['createdBy']}' : '—'), r = staff[k] ?? (0, 0.0);
    staff[k] = (r.$1 + (truthy(x['returnOf']) ? 0 : 1), r.$2 + num0(x['total']));
    // a split sale counts under each method
    for (final MapEntry(key: m, value: v) in totalByMethod(x).entries) {
      final name = m.isEmpty ? 'Cash' : m;
      pay[name] = (pay[name] ?? 0) + v;
    }
  }
  return WeekStats(
    start: s, end: day(6), total: sum(cur), prevTotal: sum(prev), count: n(cur), prevCount: n(prev), profit: profit(cur), prevProfit: profit(prev),
    byDay: [for (var i = 0; i < 7; i++) (weekDays[i], now[i], then[i])],
    top: stableSort(each, (a, b) => b.amount.compareTo(a.amount)).take(8).toList(),
    risers: stableSort(each.where((r) => r.amount >= 1000).toList(), (a, b) => b.growth.compareTo(a.growth)).take(4).toList(),
    fallers: stableSort(slower.where((r) => r.growth < -30).toList(), (a, b) => a.growth.compareTo(b.growth)).take(4).toList(),
    staff: stableSort([for (final e in staff.entries) (e.key, e.value.$1, e.value.$2)], (a, b) => b.$3.compareTo(a.$3)),
    payments: stableSort([for (final e in pay.entries) (e.key, e.value)], (a, b) => b.$2.compareTo(a.$2)),
  );
}

/// The week in a few lines, for WhatsApp. [stock]: null for someone who doesn't see costs.
String weeklyText(WeekStats w, {required String Function(num) money, String pharmacy = '', num? stock, int expiring = 0}) {
  String ch(double a, double b) => b == 0 ? '' : ' (${a >= b ? '+' : ''}${jsText(jsRound(pct(a, b)))}% on the week before)';
  return [
    '${pharmacy.isEmpty ? 'RxPOS' : pharmacy} · week ${showDate(w.start)} to ${showDate(w.end)}',
    'Sales: ${money(w.total)}${ch(w.total, w.prevTotal)}, ${w.count} transaction${w.count == 1 ? '' : 's'}',
    'Profit: ${money(w.profit)}${ch(w.profit, w.prevProfit)}',
    if (w.top.isNotEmpty) 'Top medicines: ${w.top.take(3).map((x) => x.name).join(', ')}',
    if (stock != null) 'Stock value at cost: ${money(stock)}',
    if (expiring != 0) 'Expiring within the warning period: $expiring batch${expiring == 1 ? '' : 'es'}',
  ].join('\n');
}
