// What a count changes, worked out from the ledger (src/stockcount.ts): a sale made on another till before the count but
// synced after it is never taken off twice, and a batch corrected twice is corrected once.
import '../entities/product.dart';
import 'js.dart';
import 'packs.dart';

/// Movements that set stock to what someone counted (not real stock coming or going)
const corrections = {'Stock count', 'Inventory edit'};

/// The ledger key of a batch; stock from before batches is kept under 'lb-' + medicine
String lotKey(Object? branchId, String productId, Object? batchId) => '${truthy(branchId) ? branchId : 'main'}|${truthy(batchId) ? batchId : 'lb-$productId'}';

String _lot(Rec m) => lotKey(m['branchId'], '${m['productId']}', m['batchId']);

/// Real changes (sales, deliveries, refunds, transfers…) on one batch dated after [at]
double movedAfter(Iterable<Rec> movements, String key, String at) => movements.fold(0, (sum, m) =>
    '${m['date'] ?? ''}'.compareTo(at) <= 0 || corrections.contains(m['type']) || _lot(m) != key ? sum : sum + num0(m['qty']));

/// The change a counted batch books. Counted at [at], the shelf now holds [counted] and what really moved since
/// ([after]), so the change is that minus the stock now ([current]). A line without a time keeps the old rule.
double countDiff({required double counted, required double sys, String? at, double current = 0, double after = 0}) =>
    at == null || at.isEmpty ? counted - sys : jsRound((counted + after - current) * 1e6) / 1e6;

/// Units one scan counts: the medicine's largest pack (the barcode is on the box), else one unit
double scanStep(Product? p) => p == null ? 1 : mainPack(p)?.size ?? 1;

/// A delivery line's pack after its quantity (in units) was edited: the pack count follows, and a quantity that is no
/// longer whole packs keeps no pack.
Rec repack(Rec item, Object? qty) {
  final k = item['pack'] is Map ? rec(item['pack']) : null, size = k == null ? 0.0 : num0(k['size']);
  if (k == null || !(size > 1)) return item;
  final n = num0(qty) / size;
  if (n > 0 && n == n.roundToDouble()) return {...item, 'pack': {...k, 'count': n.toInt()}};
  return {...item}..remove('pack');
}

/// How much a batch changed between two copies of the movements: what the screen showed, and what is saved to
double lotChange(Iterable<Rec> now, Iterable<Rec> then, String key) {
  double sum(Iterable<Rec> l) => l.fold(0, (t, m) => _lot(m) == key ? t + num0(m['qty']) : t);
  return sum(now) - sum(then);
}
