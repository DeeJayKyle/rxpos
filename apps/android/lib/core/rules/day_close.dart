// Closing a day (workplan step 18), the same rules as src/dayclose.ts: after an admin or manager closes a day for a
// branch, its sales, expenses, payments, bank transactions and stock can't be changed or deleted from any device (the
// cloud refuses it); a refund of its sale, or something new recorded for it later, is kept and flagged for the owner.
// The close keeps the day's totals as they were. Reopening needs an administrator and a reason.
import 'cash_moves.dart' show DayOf, Tables, dayCash;
import 'dates.dart' as dates;
import 'js.dart';
import 'stock.dart';
import 'tenders.dart';

/// Records a closed day protects. A stock movement that belongs to a document (a sale, a delivery…) follows it.
const lockedTables = {'sales', 'expenses', 'payments', 'bankTx', 'purchases', 'supplierReturns', 'movements', 'cashMoves'};

/// Movements with their own document: flagged through that document, not one by one.
const documentMoves = {'Sale', 'Sale edit', 'Refund', 'Purchase', 'Purchase edit', 'Supplier return', 'Transfer in', 'Transfer out'};

/// A whole month locked at once: a close whose `day` is the month ('2026-11').
bool isMonth(Object? day) => RegExp(r'^\d{4}-\d{2}$').hasMatch('${day ?? ''}');

String closeId(String? branchId, String day) => '${(branchId == null || branchId.isEmpty) ? mainBranch : branchId}:$day';

/// The closed `branch:day` keys (a reopened day is open again).
Set<String> closedSet(Iterable<Map<String, Object?>> closes) => {
      for (final c in closes)
        if ('${c['day'] ?? ''}'.isNotEmpty && c['open'] != true) closeId(c['branchId'] as String?, '${c['day']}'),
    };

/// The local day a record belongs to (its date), or null.
String? recordDay(Rec rec, {DayOf dayOf = dates.dayOf}) {
  if (!truthy(rec['date'])) return null;
  final d = dayOf('${rec['date']}');
  return d.isEmpty ? null : d;
}

/// Is this record in a closed day or a locked month?
bool inClosedDay(Rec rec, Set<String> closed, {DayOf dayOf = dates.dayOf}) {
  final day = recordDay(rec, dayOf: dayOf), branch = rec['branchId'] as String?;
  return day != null && (closed.contains(closeId(branch, day)) || closed.contains(closeId(branch, day.length > 7 ? day.substring(0, 7) : day)));
}

/// The day's totals at closing, kept on the close record: sales, by payment method (a split sale under each part), refunds,
/// returns of part of a sale (negative, on their own day), expenses, and the day's cash in and out of the drawers.
Rec daySnapshot(Tables db, String? branchId, String day, {DayOf dayOf = dates.dayOf}) {
  bool at(Rec r) => closeId(r['branchId'] as String?, '') == closeId(branchId, '') && recordDay(r, dayOf: dayOf) == day;
  final all = [...(db['sales'] ?? const <Rec>[]).where(at)];
  final sales = all.where((s) => !isReturn(s)).toList(), returns = all.where(isReturn).toList(), refunded = sales.where((s) => s['status'] == 'refunded').length;
  final done = [...sales.where((s) => s['status'] != 'refunded'), ...returns], byPayment = <String, double>{};
  for (final s in done) {
    for (final e in totalByMethod(s).entries) {
      final k = e.key.isEmpty ? 'Other' : e.key;
      byPayment[k] = (byPayment[k] ?? 0) + e.value;
    }
  }
  return tidyRec({
    'sales': sales.length - refunded,
    'total': done.fold(0.0, (a, s) => a + num0(s['total'])),
    'byPayment': byPayment,
    'refunded': refunded,
    if (returns.isNotEmpty) 'returns': returns.length,
    'expenses': (db['expenses'] ?? const <Rec>[]).where(at).fold(0.0, (a, e) => a + num0(e['amount'])),
    'cash': dayCash(db, branchId, day, dayOf: dayOf).toRecord(),
  })! as Rec;
}
