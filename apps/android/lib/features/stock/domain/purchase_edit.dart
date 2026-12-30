// Correcting a past delivery (src/pages/Purchases.jsx PurchaseEditor): change any line (medicine, batch, expiry,
// quantity, cost), remove lines and add lines that were missed. Every change moves stock with a "Purchase edit"
// movement on the right batch; stock already sold cannot be taken back. And putting back the stock of a delivery whose
// lines never went in (src/components/MissingStock.tsx).
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/day_close.dart';
import '../../../core/rules/delivery_stock.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/js.dart' show jsText, num0, recs, truthy;
import '../../../core/rules/money.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/stock_counting.dart' show repack;
import 'delivery.dart';

/// A line on the editor. [orig]: the index of the delivery's line it started as (null: added now).
class PurchaseEditLine {
  const PurchaseEditLine({this.orig, required this.productId, required this.name, this.batch = '', this.expiry = '', required this.qty, required this.cost, this.removed = false, this.typed});
  final int? orig;
  final String productId, name, batch, expiry;
  final double qty, cost;
  final bool removed;

  /// The line total as typed, if it was: the unit cost is not typed but worked out as line total ÷ quantity, as on
  /// Add stock (the owner's choice, 2026-11-14)
  final double? typed;
  double get total => typed ?? qty * cost;
  PurchaseEditLine copyWith({String? productId, String? name, String? batch, String? expiry, double? qty, double? cost, bool? removed}) => PurchaseEditLine(
      orig: orig, productId: productId ?? this.productId, name: name ?? this.name, batch: batch ?? this.batch, expiry: expiry ?? this.expiry,
      qty: qty ?? this.qty, cost: cost ?? this.cost, removed: removed ?? this.removed, typed: typed);

  /// A typed line total: the unit cost follows it
  PurchaseEditLine withTotal(double t) => PurchaseEditLine(orig: orig, productId: productId, name: name, batch: batch, expiry: expiry, qty: qty,
      cost: qty > 0 ? t / qty : cost, removed: removed, typed: t);

  /// A typed quantity: a typed line total stays and the unit cost follows it; otherwise the total is cost × quantity
  PurchaseEditLine withQty(double q) => copyWith(qty: q, cost: typed != null && q > 0 ? typed! / q : cost);
}

List<PurchaseEditLine> editLinesOf(Map<String, Object?> purchase) => [
      for (final (n, i) in ((purchase['items'] as List?) ?? const []).cast<Map>().indexed)
        PurchaseEditLine(orig: n, productId: '${i['productId']}', name: '${i['name']}', batch: '${i['batch'] ?? ''}', expiry: '${i['expiry'] ?? ''}',
            qty: ((i['qty'] as num?) ?? 0).toDouble(), cost: ((i['cost'] as num?) ?? 0).toDouble()),
    ];

Future<Map<String, Object?>> editPurchase(RecordStore store, Map<String, Object?> purchase, List<PurchaseEditLine> lines,
    {required String supplierId, required String supplierName, required String invoice, required String notes, required String date, required double paid,
    required String reason, required String user, required List<BatchStock> Function(String productId, String branch) batchesOf, required PharmacySettings settings}) async {
  final closed = closedSet(await store.rows('dayCloses'));
  if (inClosedDay(purchase, closed) || inClosedDay({...purchase, 'date': date}, closed)) {
    throw DeliveryProblem("That day or month is closed, so its deliveries can't be changed. An administrator can reopen it under Shifts & Cash-up.");
  }
  if (reason.trim().isEmpty) throw DeliveryProblem('Say why the delivery is being changed');
  final orig = ((purchase['items'] as List?) ?? const []).cast<Map>();
  final br = '${purchase['branchId'] ?? mainBranch}';
  final added = lines.where((i) => !i.removed && (i.orig == null || i.productId != '${orig[i.orig!]['productId']}') && (i.productId.isNotEmpty || i.qty > 0)).toList();
  for (final i in added) {
    if (i.productId.isEmpty) throw DeliveryProblem('Choose the medicine for every added line (or remove the line)');
    if (!(i.qty > 0)) throw DeliveryProblem('${i.name}: type the quantity received');
  }
  if (!lines.any((i) => !i.removed && i.productId.isNotEmpty && i.qty > 0)) {
    throw DeliveryProblem('A delivery needs at least one line. To cancel it completely, return the stock to the supplier instead.');
  }
  final batches = await store.rows('batches');
  Map<String, Object?>? findBatch(Map o) =>
      batches.where((b) => b['id'] == o['batchId']).firstOrNull ??
      batches.where((b) => b['productId'] == o['productId'] && b['batch'] == '${o['batch'] ?? ''}'.trim() && (b['expiry'] ?? '') == (o['expiry'] ?? '')).firstOrNull;
  final plan = [
    for (var n = 0; n < orig.length; n++)
      () {
        final i = lines.where((x) => x.orig == n).firstOrNull;
        final out = i == null || i.removed || !(i.qty > 0) || i.productId != '${orig[n]['productId']}';
        return (o: orig[n], i: i, out: out);
      }(),
  ];
  for (final x in plan) {
    final oq = ((x.o['qty'] as num?) ?? 0).toDouble();
    final moved = !x.out && (x.i!.batch != '${x.o['batch'] ?? ''}' || x.i!.expiry != '${x.o['expiry'] ?? ''}');
    final less = x.out ? oq : oq - x.i!.qty;
    final b = findBatch(x.o);
    final have = b == null ? 0.0 : (batchesOf('${x.o['productId']}', br).where((s) => s.id == b['id']).firstOrNull?.qty ?? 0);
    final need = moved ? oq : less;
    if (need > 0 && need > have) {
      throw DeliveryProblem('${x.o['name']}: only ${formatQty(have)} of batch ${x.o['batch']} left (some was already sold), so it can\'t be ${x.out ? 'removed' : 'reduced by more than ${formatQty(have)}'}.');
    }
  }
  return store.update((d) async {
    // the moves below are worked out from the delivery as it was opened: saved twice, or changed on another device since,
    // they would be applied twice
    final cur = await store.get('purchases', '${purchase['id']}');
    if (cur == null || '${cur['updatedAt'] ?? ''}' != '${purchase['updatedAt'] ?? ''}') {
      throw DeliveryProblem('${purchase['number']} was changed since it was opened; nothing was saved. Open it again to edit it.');
    }
    final items = <Map<String, Object?>>[], costs = <String>[];
    void mv(String productId, double qty, String? batchId, [String note = '']) =>
        d.move(productId: productId, qty: qty, type: 'Purchase edit', ref: '${purchase['number']}', note: note, user: user, batchId: batchId, branchId: br);
    for (final x in plan) {
      final o = x.o, i = x.i;
      final old = findBatch(o);
      final oq = ((o['qty'] as num?) ?? 0).toDouble();
      if (x.out) {
        if (old != null) mv('${o['productId']}', -oq, old['id'] as String, i != null && !i.removed && i.qty > 0 ? 'medicine corrected' : 'line removed');
        continue;
      }
      final qty = i!.qty.roundToDouble() < 0 ? 0.0 : i.qty.roundToDouble(), cost = i.cost;
      var batchId = old?['id'] as String?;
      if ((i.batch != '${o['batch'] ?? ''}' || i.expiry != '${o['expiry'] ?? ''}') && old != null) {
        mv('${o['productId']}', -oq, old['id'] as String, 'batch corrected');
        batchId = (await d.addBatch(productId: '${o['productId']}', batch: i.batch, expiry: i.expiry, cost: cost))['id'] as String;
        if (qty > 0) mv('${o['productId']}', qty, batchId, 'batch corrected');
      } else if (qty != oq) {
        batchId ??= (await d.addBatch(productId: '${o['productId']}', batch: i.batch, expiry: i.expiry, cost: cost))['id'] as String;
        mv('${o['productId']}', qty - oq, batchId);
      }
      if (batchId != null && cost != ((o['cost'] as num?) ?? 0)) {
        final b = await store.get('batches', batchId);
        if (b != null) d.put('batches', {...b, 'cost': cost});
      }
      if (cost > 0 && (cost - num0(o['cost'])).abs() > 1e-9) costs.addAll(await _latestCost(store, d, '${o['productId']}', cost, '${purchase['id']}', date, settings));
      items.add(repack({...o.cast<String, Object?>(), 'productId': i.productId, 'name': i.name, 'batch': i.batch, 'expiry': i.expiry, 'qty': qty, 'cost': cost, 'batchId': batchId}, qty));
    }
    for (final i in added) {
      final qty = i.qty.roundToDouble();
      final b = await d.addBatch(productId: i.productId, batch: i.batch, expiry: i.expiry, cost: i.cost);
      mv(i.productId, qty, b['id'] as String, i.orig == null ? 'line added' : 'medicine corrected');
      items.add({'productId': i.productId, 'name': i.name, 'batch': i.batch, 'expiry': i.expiry, 'qty': qty, 'cost': i.cost, 'batchId': b['id']});
    }
    final total = items.fold<double>(0, (a, i) => a + (i['qty'] as double) * (i['cost'] as double));
    final rec = <String, Object?>{
      ...purchase, 'supplierId': supplierId, 'supplierName': supplierName.isEmpty ? purchase['supplierName'] : supplierName, 'invoice': invoice, 'notes': notes.trim(),
      'date': date, 'items': items, 'total': total, 'paid': paid < total ? paid : total, 'editedBy': user, 'editedAt': d.now,
      'edits': [...((purchase['edits'] as List?) ?? const []), {'at': d.now, 'by': user, 'reason': reason.trim(), 'before': {'total': purchase['total'], 'lines': orig.length}}],
    };
    final saved = d.put('purchases', rec);
    final removedN = plan.where((x) => x.out && !(x.i != null && !x.i!.removed && x.i!.qty > 0)).length;
    final addedN = added.where((i) => i.orig == null).length, swapped = added.length - addedN;
    final changes = [if (removedN > 0) '$removedN line${removedN > 1 ? 's' : ''} removed', if (addedN > 0) '$addedN added', if (swapped > 0) '$swapped medicine${swapped > 1 ? 's' : ''} corrected'];
    if (costs.isNotEmpty) d.audit(user, 'Cost changed', _cut('${costs.join('; ')} (on editing ${purchase['number']})'), br);
    d.audit(user, 'Purchase edited', '${purchase['number']}: ${settings.money((purchase['total'] as num?) ?? 0)} → ${settings.money(total)}${changes.isEmpty ? '' : ', ${changes.join(', ')}'} (${reason.trim()})', br);
    return saved;
  });
}

String _cut(String t) => t.length > 1000 ? t.substring(0, 1000) : t;

/// A corrected cost on a medicine's latest delivery is the medicine's cost too (as receiving sets it), so its sales don't
/// go on showing a loss. Returns what changed, in words.
Future<List<String>> _latestCost(RecordStore store, Edit d, String productId, double cost, String purchaseId, String date, PharmacySettings settings) async {
  final later = (await store.rows('purchases')).any((x) => x['id'] != purchaseId && '${x['date']}'.compareTo(date) > 0 && recs(x['items']).any((i) => i['productId'] == productId));
  final p = later ? null : await store.get('products', productId);
  if (p == null || (num0(p['cost']) - cost).abs() <= 1e-9) return const [];
  d.put('products', {...p, 'cost': cost});
  return ['${p['name']}: ${settings.money(num0(p['cost']))} → ${settings.money(cost)} a ${'${truthy(p['unit']) ? p['unit'] : 'unit'}'.toLowerCase()}'];
}

/// Puts back the stock of a delivery whose lines never went in, as receiving would have: its batch, a Purchase line on the
/// delivery's day, the medicine's cost when this is its latest delivery. [seen] are the lines the person said yes to; when
/// they are no longer the ones missing, nothing is added and it returns false.
Future<bool> putStockBack(RecordStore store, Map<String, Object?> purchase, List<Map<String, Object?>> seen,
        {required bool mayEdit, required String user, required PharmacySettings settings, required String todayDay}) =>
    store.update((d) async {
      final p = await store.get('purchases', '${purchase['id']}');
      final moves = [...await store.where('movements', 'type', 'Purchase'), ...await store.where('movements', 'type', 'Purchase edit')];
      final todo = p == null ? const <Map<String, Object?>>[] : missingStock(p, moves);
      if (p == null || '$todo' != '$seen') return false;
      final items = [...recs(p['items'])], costs = <String>[], br = truthy(p['branchId']) ? '${p['branchId']}' : mainBranch, at = restoreTime('${p['date']}', d.now, todayDay);
      for (final l in todo) {
        final id = '${l['productId']}', n = l['n']! as int, cost = num0(l['cost']);
        final b = await d.addBatch(productId: id, batch: '${l['batch']}', expiry: '${l['expiry']}', cost: cost);
        if (cost > 0 && num0(b['cost']) != cost) d.put('batches', {...b, 'cost': l['cost']});
        d.put('movements', {'id': restoreId(p, l), 'productId': id, 'qty': l['qty'], 'type': 'Purchase', 'ref': truthy(p['invoice']) ? p['invoice'] : p['number'], 'note': 'stock put back',
          'user': user, 'batchId': b['id'], 'branchId': br, 'date': at});
        items[n] = {...items[n], 'batchId': b['id']};
        if (cost > 0) costs.addAll(await _latestCost(store, d, id, cost, '${p['id']}', '${p['date']}', settings));
      }
      // the delivery itself is changed only by someone who may edit deliveries (the cloud would refuse it otherwise)
      if (mayEdit && todo.any((l) => recs(p['items'])[l['n']! as int]['batchId'] != items[l['n']! as int]['batchId'])) d.put('purchases', {...p, 'items': items});
      if (costs.isNotEmpty) d.audit(user, 'Cost changed', _cut('${costs.join('; ')} (stock of ${p['number']} put back)'), br);
      d.audit(user, 'Stock put back',
          '${p['number']} from ${p['supplierName']}: ${todo.length} line${todo.length == 1 ? '' : 's'}, ${settings.money(missingValue(todo))}, dated ${showDate(p['date'])} (its stock had never gone in)', br);
      return true;
    });

/// The person says the shelf and RxPOS agree: nothing is added and the delivery is not flagged again
Future<void> stockIsRight(RecordStore store, Map<String, Object?> purchase, List<Map<String, Object?>> lines, {required String user}) => store.update((d) async {
      final p = await store.get('purchases', '${purchase['id']}');
      if (p == null) throw DeliveryProblem('The delivery is no longer there.');
      d.put('purchases', {...p, 'stockChecked': {'by': user, 'at': d.now}});
      d.audit(user, 'Delivery stock checked', _cut('${p['number']}: marked as right without adding stock (${lines.map((l) => '${l['name']} ${jsText(num0(l['qty']))}').join(', ')})'),
          truthy(p['branchId']) ? '${p['branchId']}' : mainBranch);
    });
