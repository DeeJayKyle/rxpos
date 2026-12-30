// Packs (strip, box, bottle…), ported from src/packs.ts. Stock is always counted in the medicine's smallest unit.
import '../entities/product.dart';
import '../entities/settings.dart';
import 'js.dart';

/// A medicine's real packs (named, more than one unit).
List<Pack> packsOf(Product p) => p.packs.where((k) => k.name.isNotEmpty && k.size > 1).toList();

/// "The pack": the medicine's largest pack (a box of 100 rather than a strip of 10).
Pack? mainPack(Product p) {
  Pack? best;
  for (final k in packsOf(p)) {
    if (best == null || k.size > best.size) best = k;
  }
  return best;
}

bool receiveInPacks(PharmacySettings s) => s.receiveUnit == 'pack';

bool sellInPacks(PharmacySettings s, {required bool wholesale}) =>
    (wholesale ? s.sellUnitWholesale : s.sellUnitRetail) == 'pack';

/// Price of one pack: its own retail or wholesale price if set, else the unit price × units in the pack.
double packPrice(Pack k, double unitPrice, {required bool wholesale}) {
  final own = wholesale ? k.wholesale : k.price;
  return own > 0 ? own : unitPrice * k.size;
}

// ---- selling units set per medicine: `sellAs` is the unit the till starts a line on ('' = one stock unit, a pack's name,
// missing = the Settings default); `loose` false = never sold as single stock units ----

bool soldLoose(Product p) => p.raw['loose'] != false;

/// The pack a new till line starts on (null = a single stock unit), and only one the [stock] can fill.
Pack? startPack(Product p, PharmacySettings s, double stock, {required bool wholesale}) {
  final list = packsOf(p), sellAs = p.raw['sellAs'];
  bool fits(Pack k) => k.size <= stock;
  var k = sellAs != null ? list.where((x) => x.name == sellAs).firstOrNull : (sellInPacks(s, wholesale: wholesale) ? mainPack(p) : null);
  if (k != null && !fits(k)) k = null;
  // not sold loose: the smallest pack the stock can fill
  if (k == null && !soldLoose(p)) {
    for (final x in list.where(fits)) {
      if (k == null || x.size < k.size) k = x;
    }
  }
  return k;
}

// ---- changing the unit of issue: 1 old unit = `factor` new ones ----

const unitChangeMove = 'Unit change';

/// Multiplies a quantity recorded at [date] into the medicine's unit of today (1 when it never changed after it).
double unitScaleAt(Rec? product, Object? date) {
  var f = 1.0;
  for (final c in recs(product?['unitChanges'])) {
    if ('${date ?? ''}'.compareTo('${c['at'] ?? ''}') < 0 && num0(c['factor']) > 0) f *= num0(c['factor']);
  }
  return f;
}

/// The unit changed since [date]: a sale from before it can't be edited line by line.
bool unitChangedSince(Rec? product, Object? date) => unitScaleAt(product, date) != 1;

class UnitChangeProblem implements Exception {
  UnitChangeProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

/// The medicine after the change, the movements that rescale its stock, and its batches with their cost per new unit.
/// [lots]: every batch with stock, any branch: { branchId, batchId (null = stock from before batches), qty }.
({Rec product, List<Rec> moves, List<Rec> batches}) unitChange(Rec p, {required String to, required num factor, List<Rec> lots = const [], List<Rec> batches = const [], required String at, String by = '', int decimals = 0}) {
  final f = factor.toDouble();
  if (f != f.truncateToDouble() || f < 2) throw UnitChangeProblem('The factor is a whole number, 2 or more (1 old unit = how many new ones)');
  final name = to.trim(), from = truthy(p['unit']) ? '${p['unit']}' : 'Unit';
  if (name.isEmpty) throw UnitChangeProblem('Name the new unit');
  if (name.toLowerCase() == from.toLowerCase()) throw UnitChangeProblem('It is already counted in ${from}s');
  var k = 1.0;
  for (var i = 0; i < decimals; i++) {
    k *= 10;
  }
  Object? money(Object? x) => num0(x) > 0 ? jsRound(num0(x) / f * k) / k : x;
  double cost4(Object? x) => jsRound(num0(x) / f * 10000) / 10000; // kept to 4 places: × stock is the value
  final packs = <Rec>[for (final x in recs(p['packs'])) if (truthy(x['name']) && num0(x['size']) > 1) {...x, 'size': num0(x['size']) * f}];
  // the old unit becomes a pack at its old price, so it still sells at the same money (unless a pack has that name)
  if (!packs.any((x) => '${x['name']}'.toLowerCase() == from.toLowerCase())) {
    packs.add({'name': from, 'size': f, 'price': num0(p['price']) > 0 ? num0(p['price']) : null, if (num0(p['wholesale']) > 0) 'wholesale': num0(p['wholesale'])});
  }
  final sorted = [for (final (i, x) in packs.indexed) (i, x)]..sort((a, b) => num0(a.$2['size']) != num0(b.$2['size']) ? num0(a.$2['size']).compareTo(num0(b.$2['size'])) : a.$1 - b.$1);
  final product = {
    ...p, 'unit': name, 'price': money(p['price']), 'wholesale': money(p['wholesale']), 'cost': num0(p['cost']) > 0 ? cost4(p['cost']) : p['cost'],
    'reorder': num0(p['reorder']) > 0 ? num0(p['reorder']) * f : p['reorder'],
    'packs': [for (final (_, x) in sorted) x],
    if (p['sellAs'] != null) 'sellAs': p['sellAs'] == '' ? from : p['sellAs'],
    'unitChanges': [...recs(p['unitChanges']), {'at': at, 'from': from, 'to': name, 'factor': f, 'by': by}],
  };
  return (
    product: tidyRec(product)! as Rec,
    moves: [
      for (final l in lots)
        if (num0(l['qty']) != 0) {'productId': p['id'], 'batchId': l['batchId'], 'branchId': l['branchId'], 'qty': tidy(num0(l['qty']) * (f - 1)), 'type': unitChangeMove, 'note': '1 $from = ${jsText(f)} $name'},
    ],
    batches: [for (final b in batches) if (b['productId'] == p['id'] && num0(b['cost']) > 0) {...b, 'cost': tidy(cost4(b['cost']))}],
  );
}
