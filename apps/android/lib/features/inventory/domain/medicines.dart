// Medicine records and stock corrections ported from src/pages/Inventory.jsx: saving a medicine (prices from the
// markups when blank, an internal barcode when none, opening stock as a batch), records that need a look, pack sizes,
// Quick Edit, generating missing barcodes, the inventory editor (details and batches), expired write-offs and the
// stock card's running balance.
import 'dart:math';

import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/branch_rules.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/price_log.dart';
import '../../../core/rules/pricing.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/stock_control.dart';

class MedicineProblem implements Exception {
  MedicineProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

const stockUnits = ['Piece', 'Tablet', 'Strip', 'Pack', 'Box', 'Bottle', 'Tube', 'Vial', 'Ampoule', 'Sachet', 'Unit'];

/// A new internal barcode: "20" + 10 digits (the in-store range), not used yet.
String newInternalBarcode(Set<String> existing, [Random? rnd]) {
  final r = rnd ?? Random();
  for (;;) {
    final code = '20${(r.nextInt(100000) * 100000 + r.nextInt(100000)).toString().padLeft(10, '0')}';
    if (!existing.contains(code)) return code;
  }
}

/// Barcodes used by more than one medicine.
Set<String> duplicateBarcodes(Iterable<Product> products) {
  final seen = <String>{}, dup = <String>{};
  for (final p in products) {
    if (p.barcode.isNotEmpty && !seen.add(p.barcode)) dup.add(p.barcode);
  }
  return dup;
}

/// Things worth a look in a medicine record (nothing is changed automatically).
List<String> recordIssues(Product p, Set<String> dupBarcodes) => [
      if (!(p.price > 0)) 'No retail price',
      if (p.price > 0 && p.cost > p.price) 'Retail below cost',
      if (!(p.cost > 0)) 'No cost price',
      if (p.form.isEmpty) 'No formulation',
      if (p.unit.isEmpty) 'No selling unit',
      if (p.barcode.isNotEmpty && dupBarcodes.contains(p.barcode)) 'Barcode used twice',
      if (p.name.isNotEmpty && p.name != p.name.trim()) 'Spaces around the name',
    ];

double _n(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}'.replaceAll(',', '')) ?? 0;

/// Save a medicine from the Details form. [rec] holds the form's fields (and openingStock / openingBatch / openingExpiry
/// for a new one); a field the form left out keeps its value. Returns the saved record.
Future<Rec> saveMedicine(RecordStore store, Rec rec, {Product? before, required List<Product> all,
    required PharmacySettings settings, required String user, String branchId = mainBranch}) async {
  final was = before == null ? null : await store.get('products', before.id) ?? before.toRecord();
  Object? of(String k) => rec.containsKey(k) ? rec[k] : was?[k];
  final name = '${of('name') ?? ''}'.trim();
  if (name.isEmpty) throw MedicineProblem('Enter the medicine name');
  var code = '${of('barcode') ?? ''}'.trim();
  if (code.isNotEmpty && all.any((x) => x.id != before?.id && x.barcode == code)) throw MedicineProblem('Another medicine already has the barcode $code');
  if (code.isEmpty) code = newInternalBarcode({for (final p in all) p.barcode});
  final cost = _n(of('cost'));
  double selling(String k, double markup) {
    final v = _n(of(k));
    if (v <= 0) return markupPrice(cost, markup, settings.priceRound);
    return v == _n(was?[k]) ? v : typedPrice(v, settings.raw, cost);
  }

  final price = selling('price', settings.retailMarkup), wholesale = selling('wholesale', settings.wholesaleMarkup), level = _n(of('reorder'));
  final opening = _n(rec['openingStock']);
  var p = <String, Object?>{
    ...?was,
    ...rec,
    'id': before?.id ?? uid(),
    'name': name, 'barcode': code, 'cost': tidy(cost), 'price': tidy(price), 'wholesale': tidy(wholesale),
    for (final k in ['rx', 'controlled', 'chronic']) k: of(k) == true,
  }..remove('openingStock')..remove('openingBatch')..remove('openingExpiry');
  if ('${p['taxCategory'] ?? ''}'.isEmpty) p.remove('taxCategory');
  // the form shows this branch's alert level: a branch with its own keeps the usual one unchanged
  p = rec.containsKey('reorder') ? setReorderHere({...p, 'reorder': was?['reorder']}, branchId, level) : p;
  return store.update((d) async {
    d.put('products', p);
    if (before == null && opening > 0) {
      final b = await d.addBatch(productId: '${p['id']}', batch: '${rec['openingBatch'] ?? ''}', expiry: '${rec['openingExpiry'] ?? ''}', cost: cost);
      d.move(productId: '${p['id']}', qty: opening, type: 'Opening stock', user: user, batchId: b['id'] as String, branchId: branchId);
    }
    if (was != null && (_n(was['price']) != price || _n(was['cost']) != cost)) {
      d.audit(user, 'Price changed', '$name: retail ${settings.money(_n(was['price']))} → ${settings.money(price)}, cost ${settings.money(_n(was['cost']))} → ${settings.money(cost)}', branchId);
    }
    if (was == null) d.audit(user, 'Medicine added', name, branchId);
    return p;
  });
}

/// A selling unit as typed: its name, the stock units in it, its own prices ('' = unit price × size).
typedef UnitRow = ({String name, String size, String price, String wholesale});

/// Save the units a medicine is sold in: [rows], whether single stock units are sold too ([loose]), and the unit the till
/// starts on ([sellAs]: null as the settings say, '' one stock unit, else a unit's name).
Future<List<Rec>> saveSellingUnits(RecordStore store, Product product, List<UnitRow> rows, {String? sellAs, bool loose = true, required String user, String branchId = mainBranch}) async {
  final unit = product.unit.isEmpty ? 'Unit' : product.unit, low = unit.toLowerCase();
  final named = rows.where((k) => k.name.trim().isNotEmpty).toList();
  for (final k in named) {
    final n = _n(k.size);
    if (!(n >= 2) || n != n.truncateToDouble()) throw MedicineProblem('${k.name.trim()}: how many ${low}s are in it? A whole number, 2 or more');
  }
  Object? own(String v) => _n(v) == 0 ? null : tidy(_n(v));
  // smallest first, as the till lists them
  final packs = <Rec>[
    for (final k in named) {'name': k.name.trim(), 'size': tidy(_n(k.size)), 'price': own(k.price), if (own(k.wholesale) != null) 'wholesale': own(k.wholesale)},
  ]..sort((a, b) => _n(a['size']).compareTo(_n(b['size'])));
  if ({for (final k in packs) '${k['name']}'.toLowerCase()}.length != packs.length) throw MedicineProblem('Each selling unit needs its own name');
  if (packs.any((k) => '${k['name']}'.toLowerCase() == low)) throw MedicineProblem('"$unit" is the stock unit itself; name the pack differently');
  final start = sellAs != null && sellAs.isNotEmpty && !packs.any((k) => k['name'] == sellAs) ? null : sellAs;
  if (!loose && packs.isEmpty) throw MedicineProblem('Add the units it is sold in, or tick "Sold loose" so single ${low}s can be sold');
  if (!loose && start == '') throw MedicineProblem("It isn't sold as single ${low}s, so the till can't start on one");
  await store.update((d) async {
    d.put('products', {...await store.get('products', product.id) ?? product.toRecord(), 'packs': packs, 'sellAs': start, 'loose': loose});
    final words = [if (loose) '$unit (single)', for (final k in packs) '${k['name']} = ${k['size']} $unit'].join(', ');
    d.audit(user, 'Selling units changed',
        '${product.name}: ${words.isEmpty ? 'none' : words}; the till starts on ${start == null ? 'the settings default' : start.isEmpty ? unit : start}${loose ? '' : '; not sold loose'}', branchId);
  });
  return packs;
}

/// A medicine's stock in every branch, batch by batch (batchId null: stock from before batches).
List<({String branchId, String? batchId, double qty})> unitLots(StockView stock, Iterable<String> branchIds, String productId) => [
      for (final br in branchIds)
        for (final b in stock.batchesOf(productId, atBranch: br))
          if (b.qty != 0) (branchId: br, batchId: b.legacy ? null : b.id, qty: b.qty),
    ];

/// Count a medicine in another unit (Box → Tablet, 1 box = [factor] tablets): every branch's stock, the prices, the cost,
/// the reorder level and the packs are converted together (core/rules/packs.dart unitChange).
Future<Rec> changeUnitOfIssue(RecordStore store, Product product, {required String to, required num factor, required StockView stock, required Iterable<String> branchIds,
    required PharmacySettings settings, required String user, String branchId = mainBranch}) async {
  final from = product.unit.isEmpty ? 'Unit' : product.unit, lots = unitLots(stock, branchIds, product.id);
  final held = lots.fold(0.0, (a, l) => a + l.qty);
  return store.update((d) async {
    d.everyBranch = true;
    final cur = await store.get('products', product.id) ?? product.toRecord();
    final r = unitChange(cur, to: to.trim(), factor: factor, at: d.now, by: user, decimals: settings.decimalPlaces,
        lots: [for (final l in lots) {'branchId': l.branchId, 'batchId': l.batchId, 'qty': l.qty}], batches: await store.where('batches', 'productId', product.id));
    d.put('products', r.product);
    for (final b in r.batches) {
      d.put('batches', b);
    }
    for (final m in r.moves) {
      d.move(productId: product.id, qty: _n(m['qty']), type: '${m['type']}', ref: 'unit:${product.id}', note: '${m['note'] ?? ''}', user: user, batchId: m['batchId'] as String?, branchId: '${m['branchId']}');
    }
    String money(Object? v) => settings.money(_n(v));
    d.audit(user, 'Unit of issue changed',
        '${product.name}: 1 $from = ${jsText(factor)} ${r.product['unit']}; stock ${formatQty(held)} → ${formatQty(held * factor)}; retail ${money(cur['price'])} → ${money(r.product['price'])}; '
        'cost ${money(cur['cost'])} → ${money(r.product['cost'])}; reorder ${jsText(_n(cur['reorder']))} → ${jsText(_n(r.product['reorder']))}', branchId);
    return r.product;
  });
}

/// One figure changed in the table: the retail price, or this branch's reorder level.
Future<void> saveCell(RecordStore store, Product product, String k, double typed, {required PharmacySettings settings, required String user, String branchId = mainBranch}) =>
    store.update((d) async {
      final cur = await store.get('products', product.id) ?? product.toRecord();
      if (k == 'reorder') {
        final had = reorderAt(cur, branchId);
        if (had == typed) return;
        d.put('products', setReorderHere(cur, branchId, typed));
        d.audit(user, 'Inventory edited', '${cur['name']}: reorder level ${jsText(had)} → ${jsText(typed)} (in the table)', branchId);
        return;
      }
      final had = _n(cur['price']), v = typed == had ? typed : typedPrice(typed, settings.raw, cur['cost']);
      if (v == had) return;
      d.put('products', {...cur, 'price': tidy(v)});
      d.audit(user, 'Price changed', '${cur['name']}: ${settings.money(had)} → ${settings.money(v)} (in the table)', branchId);
    });

/// The retail price of several medicines at once: "+10%" or "-5%", or one amount for all. [table]: from the Stock view,
/// which rounds to the currency's decimals; the Details view rounds up to the price step, as today's app does.
Future<void> changePrices(RecordStore store, List<Product> ps, String how, {bool table = false, required PharmacySettings settings, required String user, String branchId = mainBranch}) async {
  final m = RegExp(r'^\s*([+-]?\d+(?:\.\d+)?)\s*(%?)\s*$').firstMatch(how.replaceAll(',', ''));
  if (m == null) throw MedicineProblem(table ? 'Type an amount or a percent like +10%' : 'Type +10%, -5% or an amount');
  final n = double.parse(m[1]!), pct = m[2] == '%';
  if (!pct && (table ? n < 0 : n <= 0)) throw MedicineProblem(table ? 'Type an amount or a percent like +10%' : 'A price is above 0');
  var f = 1.0;
  for (var i = 0; i < settings.decimalPlaces; i++) {
    f *= 10;
  }
  await store.update((d) async {
    for (final p in ps) {
      final cur = await store.get('products', p.id) ?? p.toRecord(), had = _n(cur['price']);
      final price = !pct
          ? typedPrice(n, settings.raw, cur['cost'])
          : table ? typedPrice(jsRound(had * (1 + n / 100) * f) / f, settings.raw, cur['cost']) : markupPrice(had, n, settings.priceRound);
      if (price == had || (!table && !(price > 0))) continue;
      d.put('products', {...cur, 'price': tidy(price)});
      d.audit(user, 'Price changed', table
          ? '${cur['name']}: ${settings.money(had)} → ${settings.money(price)} (several at once)'
          : '${cur['name']}: retail ${settings.money(had)} → ${settings.money(price)} (${ps.length} changed together)', branchId);
    }
  });
}

/// One detail of several medicines at once: `category`, `reorder` (this branch's level) or `taxCategory`.
Future<void> setForAll(RecordStore store, List<Product> ps, String key, Object value, {required String label, String? shown, required String user, String branchId = mainBranch}) =>
    store.update((d) async {
      for (final p in ps) {
        final cur = await store.get('products', p.id) ?? p.toRecord();
        d.put('products', key == 'reorder' ? setReorderHere(cur, branchId, value as num) : {...cur, key: value});
      }
      d.audit(user, 'Medicines changed',
          '$label set to ${shown ?? '"${value is num ? jsText(value) : value}"'} for ${ps.length}: ${ps.take(5).map((p) => p.name).join(', ')}${ps.length > 5 ? '…' : ''}', branchId);
    });

/// Edit prices: many medicines' prices, costs, reorder levels, shelves and barcodes at once; price and cost changes audited.
Future<int> quickEdit(RecordStore store, Map<String, Product> byId, Map<String, Map<String, String>> edits,
    {required PharmacySettings settings, required String user, String branchId = mainBranch}) async {
  const numeric = {'cost', 'wholesale', 'price', 'reorder'};
  String cut(String t) => t.length > 1000 ? t.substring(0, 1000) : t;
  await store.update((d) async {
    final prices = <String>[], costs = <String>[];
    for (final e in edits.entries) {
      final p = byId[e.key];
      if (p == null) continue;
      final cur = await store.get('products', p.id) ?? p.toRecord();
      final clean = <String, Object?>{for (final f in e.value.entries) f.key: numeric.contains(f.key) ? _n(f.value) : f.value.trim()};
      for (final k in ['price', 'wholesale']) {
        if (clean.containsKey(k) && clean[k] != _n(cur[k])) clean[k] = typedPrice(clean[k], settings.raw, clean['cost'] ?? cur['cost']);
      }
      final level = clean.remove('reorder') as double?;
      final next = {...cur, for (final f in clean.entries) f.key: f.value is double ? tidy(f.value! as double) : f.value};
      d.put('products', level == null ? next : setReorderHere(next, branchId, level));
      String step(String k) => '${settings.money(_n(cur[k]))} → ${settings.money(_n(clean[k]))}';
      bool changed(String k) => clean.containsKey(k) && clean[k] != _n(cur[k]);
      if (changed('price')) prices.add('${p.name}: ${step('price')}');
      final other = [for (final k in ['cost', 'wholesale']) if (changed(k)) '$k ${step(k)}'];
      if (other.isNotEmpty) costs.add('${p.name}: ${other.join(', ')}');
    }
    if (prices.isNotEmpty) d.audit(user, 'Price changed (quick edit)', cut(prices.join('; ')), branchId);
    if (costs.isNotEmpty) d.audit(user, 'Cost changed (quick edit)', cut('${costs.length} medicine${costs.length == 1 ? '' : 's'}: ${costs.join('; ')}'), branchId);
  });
  return edits.length;
}

/// Give every medicine without a barcode an internal one. Returns how many were made.
Future<int> fillBarcodes(RecordStore store, List<Product> products) async {
  final used = {for (final p in products) if (p.barcode.isNotEmpty) p.barcode};
  final missing = products.where((p) => p.barcode.isEmpty).toList();
  if (missing.isEmpty) return 0;
  await store.update((d) {
    for (final p in missing) {
      final code = newInternalBarcode(used);
      used.add(code);
      d.put('products', {...p.toRecord(), 'barcode': code});
    }
  });
  return missing.length;
}

/// A batch row in the inventory editor. [b] is the batch as it is now; [qty] what was typed, null when left alone.
class BatchEdit {
  const BatchEdit(this.b, {required this.batch, required this.expiry, this.qty});
  final BatchStock b;
  final String batch, expiry;
  final double? qty;

  /// the change this makes to the batch's stock now
  double get change => qty == null ? 0 : jsRound(qty!) - b.qty;
}

/// The inventory editor: a medicine's details and its batches here (number, expiry, actual quantity). [reason] is a code of
/// stock_control.dart stockReasons, needed when a quantity changes; [approvedBy] the manager who approved a large loss.
Future<void> inventoryEdit(RecordStore store, Product product, Rec details, List<BatchEdit> rows, {String reason = '', String note = '', String? approvedBy,
    required PharmacySettings settings, required String user, String branchId = mainBranch}) async {
  final changed = rows.where((r) => r.change != 0).toList(), why = reasonNote(reason, note);
  if (changed.isNotEmpty && !reasonReady(reason, note)) throw MedicineProblem('Choose why the quantity changed (and say why for “Other”)');
  await store.update((d) async {
    final cur = await store.get('products', product.id) ?? product.toRecord();
    final figures = {for (final k in ['cost', 'wholesale', 'price']) if (details.containsKey(k)) k: _n(details[k])};
    for (final k in ['price', 'wholesale']) {
      if (figures.containsKey(k) && figures[k] != _n(cur[k])) figures[k] = typedPrice(figures[k], settings.raw, figures['cost'] ?? cur['cost']);
    }
    var next = {...cur, ...details, for (final f in figures.entries) f.key: tidy(f.value), 'reorder': cur['reorder']};
    if (details.containsKey('reorder')) next = setReorderHere(next, branchId, _n(details['reorder']));
    d.put('products', next);
    void step(String k, String action) {
      if (_n(next[k]) != _n(cur[k])) d.audit(user, action, '${cur['name']}: ${settings.money(_n(cur[k]))} → ${settings.money(_n(next[k]))} (inventory edit)', branchId);
    }

    step('price', 'Price changed');
    step('cost', 'Cost changed');
    for (final r in rows) {
      if (!r.b.legacy && (r.batch != r.b.batch || r.expiry != r.b.expiry)) {
        final b = await store.get('batches', r.b.id);
        if (b != null) d.put('batches', {...b, 'batch': r.batch.trim().isEmpty ? b['batch'] : r.batch.trim(), 'expiry': r.expiry});
      }
      if (r.change != 0) {
        d.move(productId: product.id, qty: r.change, type: 'Inventory edit', note: why, user: user, batchId: r.b.legacy ? null : r.b.id, branchId: branchId,
            extra: {'reason': reason, 'approvedBy': ?approvedBy});
      }
    }
    d.audit(user, 'Inventory edited',
        '${next['name']}${changed.isEmpty ? '' : ': ${changed.map((r) => '${r.b.batch} ${formatQty(r.b.qty)}→${formatQty(jsRound(r.qty!).toDouble())}').join(', ')} ($why)'
            '${approvedBy == null ? '' : ' · approved by $approvedBy'}'}', branchId);
  });
}

/// Write off expired batches: what each still holds leaves stock, and the audit log says what it was worth. What another
/// till sold or wrote off since the list was drawn counts, so a batch never goes below zero.
Future<({int done, int gone, double value})> writeOffBatches(RecordStore store, List<(Product, BatchStock)> list,
    {required PharmacySettings settings, required String user, String? approvedBy, String branchId = mainBranch}) => store.update((d) async {
      final now = await store.stock();
      var done = 0, gone = 0, value = 0.0;
      for (final (p, b) in list) {
        final qty = jsRound(now.ofBatch(branchId, b.id) * 1e6) / 1e6;
        if (!(qty > 0)) {
          gone++;
          continue;
        }
        final worth = qty * (b.cost != 0 ? b.cost : p.cost);
        d.move(productId: p.id, qty: -qty, type: 'Expired write-off', ref: b.batch, user: user, batchId: b.legacy ? null : b.id, branchId: branchId,
            extra: {'reason': 'expired', 'approvedBy': ?approvedBy});
        d.audit(user, 'Expired write-off', '${p.name} batch ${b.batch}: ${formatQty(qty)} units (${settings.money(worth)})${approvedBy == null ? '' : ' · approved by $approvedBy'}', branchId);
        done++;
        value += worth;
      }
      return (done: done, gone: gone, value: value);
    });

/// The near-expiry price a person approved for a medicine (null takes it off). The till shows it; the price stays.
Future<void> setExpiryOffer(RecordStore store, Product p, Map<String, Object?>? offer, {required String user}) => store.update((d) async {
      final now = await store.get('products', p.id) ?? p.toRecord();
      d.put('products', {...now, 'nearExpiryOffer': offer == null ? null : {...offer, 'by': user, 'at': d.now}});
    });

/// Put medicines on a shelf (or take them off one with ''): writes each medicine's "Shelf / location" (the React
/// app's `shelf` field) and notes it in the audit log. [what] says what was moved (e.g. "Antimalarials"). Returns how
/// many changed.
Future<int> assignShelf(RecordStore store, Iterable<Product> products, String shelf, {String what = '', required String user, String branchId = mainBranch}) async {
  final to = shelf.trim();
  final change = [for (final p in products) if ('${p.raw['shelf'] ?? ''}'.trim() != to) p];
  if (change.isEmpty) return 0;
  await store.update((d) async {
    // the medicines as they are now, so a price changed meanwhile stays
    final now = {for (final p in await store.rows('products')) '${p['id']}': p};
    for (final p in change) {
      d.put('products', {...now[p.id] ?? p.toRecord(), 'shelf': to});
    }
    final names = what.isNotEmpty ? what : change.length <= 5 ? change.map((p) => p.name).join(', ') : '${change.length} medicines';
    d.audit(user, 'Shelf assigned', to.isEmpty ? '$names: taken off their shelf' : '$names → shelf $to', branchId);
  });
  return change.length;
}

/// Which expiry views a medicine belongs in, from each of its batches in stock (not only the soonest): a medicine with
/// one expired batch and another expiring within [warn] days is in both Expired and Expiring.
({bool expired, bool expiring}) expiryFlags(Iterable<BatchStock> batches, int warn, {DateTime? now}) {
  var expired = false, expiring = false;
  for (final b in batches) {
    if (b.qty <= 0 || b.expiry.isEmpty) continue;
    final days = daysUntil(b.expiry, now: now);
    if (days < 0) {
      expired = true;
    } else if (days <= warn) {
      expiring = true;
    }
  }
  return (expired: expired, expiring: expiring);
}

/// The batch the till sells next (first expiry first out): the earliest-expiring batch in stock that has not expired.
/// [batches] in earliest-expiry order, as [StockView.batchesOf] gives them.
BatchStock? sellsNext(List<BatchStock> batches, {DateTime? now}) =>
    batches.where((b) => b.qty > 0 && (b.expiry.isEmpty || daysUntil(b.expiry, now: now) >= 0)).firstOrNull;
