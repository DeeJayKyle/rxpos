// Putting right a batch sold below zero, ported from src/reassign.ts (the rule that finds them is in stock_control.dart):
// two movements say which batch the extra units really came from. Sales and earlier movements are never changed.
import 'fefo.dart' show BatchStock;

/// The batches the units may have come from: in stock and not expired, the soonest expiry first
List<BatchStock> reassignTargets(List<BatchStock> batches, String? fromId, String today) {
  final list = [for (final b in batches) if (b.qty > 1e-9 && b.id != fromId && !(b.id.startsWith('lb-') && fromId == null) && (b.expiry.isEmpty || b.expiry.compareTo(today) >= 0)) b].indexed.toList();
  String by(BatchStock b) => b.expiry.isEmpty ? '9999' : b.expiry;
  list.sort((a, b) {
    final c = by(a.$2).compareTo(by(b.$2));
    return c != 0 ? c : a.$1.compareTo(b.$1);
  });
  return [for (final (_, b) in list) b];
}

typedef ReassignPlan = ({String? error, double qty, double left});

/// How many units the chosen batch gives back to the one below zero ([short] units, > 0), or why it can't
ReassignPlan reassignPlan({required String? fromId, required double short, required String? targetId, required double targetQty}) {
  ReassignPlan no(String why) => (error: why, qty: 0, left: short);
  if (!(short > 1e-9)) return no('This batch is no longer below zero.');
  if (targetId == null || !(targetQty > 1e-9)) return no('That batch has no stock left.');
  if (targetId == fromId) return no('Choose another batch.');
  final qty = short < targetQty ? short : targetQty;
  return (error: null, qty: qty, left: short - qty);
}
