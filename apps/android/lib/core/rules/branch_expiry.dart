// What sells at each branch (src/branchexpiry.ts soldByBranch).
import 'js.dart';
import 'kits.dart';

/// 'branch|medicine' → units sold there in the last [days]; a kit counts as the medicines in it
Map<String, double> soldByBranch(Iterable<Rec> sales, {int days = 60, required DateTime now}) {
  final since = now.toUtc().subtract(Duration(days: days)).toIso8601String(), m = <String, double>{};
  for (final s in sales) {
    if (s['status'] == 'refunded' || '${s['date']}'.compareTo(since) < 0) continue;
    for (final (id, qty) in rawSaleItems(s).expand(unitsUsed)) {
      final k = '${truthy(s['branchId']) ? s['branchId'] : 'main'}|$id';
      m[k] = (m[k] ?? 0) + qty;
    }
  }
  return m;
}
