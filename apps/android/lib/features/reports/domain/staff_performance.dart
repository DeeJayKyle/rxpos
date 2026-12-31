// Reports → Sales → By staff (src/staffperf.ts): each person's sales, the discounts they gave, the sales refunded and the
// sales changed afterwards; a figure well above the pharmacy's own rate is marked for a look, not as an accusation.
import '../../../core/rules/day_board.dart' show soldBy;
import '../../../core/rules/js.dart';

class StaffFigures {
  StaffFigures(this.name);
  final String name;
  int n = 0, refunds = 0, edited = 0;
  double total = 0, discount = 0, discountRate = 0, refundValue = 0;
  final flags = <String>[];
}

/// Fewer sales than this are too few to compare
const _minSales = 5;

/// [sales]: every sale of the period and branch, refunded ones too; returns of part of a sale are left out of the counts.
List<StaffFigures> staffPerformance(Iterable<Rec> sales) {
  final by = <String, StaffFigures>{};
  for (final s in sales) {
    if (truthy(s['returnOf'])) continue;
    final who = soldBy(s).trim(), name = who.isEmpty ? 'Unknown' : who;
    final r = by[name] ??= StaffFigures(name);
    r.n++;
    if (s['status'] == 'refunded') {
      r.refunds++;
      r.refundValue += num0(s['total']);
    } else {
      r.total += num0(s['total']);
    }
    r.discount += num0(s['discount']);
    if (recs(s['edits']).isNotEmpty) r.edited++;
  }
  double rate(double part, double whole) => whole > 0 ? part / whole : 0;
  final rows = by.values.toList();
  for (final r in rows) {
    r.discountRate = rate(r.discount, r.total + r.discount);
  }
  final n = rows.fold<int>(0, (a, r) => a + r.n), total = rows.fold<double>(0, (a, r) => a + r.total), discount = rows.fold<double>(0, (a, r) => a + r.discount);
  final dRate = rate(discount, total + discount);
  final rRate = n == 0 ? 0 : rows.fold<int>(0, (a, r) => a + r.refunds) / n, eRate = n == 0 ? 0 : rows.fold<int>(0, (a, r) => a + r.edited) / n;
  String pct(double x) => '${jsText(jsRound(x * 100))}%';
  for (final r in rows) {
    if (r.n < _minSales || rows.length < 2) continue;
    if (r.discountRate >= 0.05 && r.discountRate >= dRate * 2) r.flags.add('discounts ${pct(r.discountRate)} of sales (pharmacy ${pct(dRate)})');
    if (r.refunds >= 2 && r.refunds / r.n >= rRate * 2) r.flags.add('${r.refunds} refunds in ${r.n} sales');
    if (r.edited >= 3 && r.edited / r.n >= eRate * 2) r.flags.add('${r.edited} sales changed afterwards');
  }
  return stableSort(rows, (a, b) => b.total.compareTo(a.total));
}
