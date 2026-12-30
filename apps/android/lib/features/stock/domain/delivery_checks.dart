// What Add Stock shows before a delivery is received (the owner's request, 2026-11-22): a summary of the delivery and
// the things worth a second look. The same rules as src/deliverychecks.js (both checked against the same cases:
// tests/unit-delivery-checks.mjs and test/features/delivery_checks_test.dart). Nothing here refuses a delivery.
import 'dart:math';

import '../../../core/rules/js.dart';
import 'stock_form.dart' show oldDeliveryDays;

const priceJump = 10; // a retail price this many times the unit cost is checked
const costUpFrom = 0.05; // a cost this much above the last one (but under [costJump] times) is a price rise worth saying
const costJump = 2; // a unit cost at least twice, or at most half, the medicine's last cost
const bigQty = 5; // a quantity at least 5 times the most received of that medicine before…
const bigQtyMin = 20; // …and at least this many units
const shortExpiryDays = 180; // expiring within about 6 months of the delivery

/// One line as the review sees it: [productId] null for a new medicine; [qty] in units, [cost] per unit.
class ReviewLine {
  const ReviewLine({required this.productId, required this.name, required this.qty, required this.cost, required this.price, required this.expiry});
  final String? productId;
  final String name, expiry;
  final double qty, cost, price;
}

/// An invoice number as compared: case, spaces and punctuation don't count.
String invoiceKey(Object? v) => '${v ?? ''}'.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');

double _n(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}'.trim()) ?? 0;

/// An earlier delivery (a purchases record) from the same supplier with the same invoice number, or null.
Map<String, Object?>? sameInvoice(List<Map<String, Object?>> purchases, String supplierId, String invoice) {
  final k = invoiceKey(invoice);
  if (k.isEmpty || supplierId.isEmpty) return null;
  for (final p in purchases) {
    if ('${p['supplierId'] ?? ''}' == supplierId && invoiceKey(p['invoice']) == k) return p;
  }
  return null;
}

/// The most of a medicine received in one earlier delivery (units), 0 when never.
double mostReceived(List<Map<String, Object?>> purchases, String productId) {
  var most = 0.0;
  for (final p in purchases) {
    for (final i in (p['items'] as List?) ?? const []) {
      if (i is Map && '${i['productId'] ?? ''}' == productId && _n(i['qty']) > most) most = _n(i['qty']);
    }
  }
  return most;
}

final _plain = RegExp(r'^\d{4}-\d{2}-\d{2}$');
int? _days(String from, String to) {
  if (!_plain.hasMatch(from) || !_plain.hasMatch(to)) return null;
  return DateTime.parse('${to}T00:00:00Z').difference(DateTime.parse('${from}T00:00:00Z')).inDays;
}

String _num(double n) => jsText(n);

/// The review before "Receive stock": (summary, warnings). [known]: each medicine's current cost and price, by id.
({List<String> summary, List<String> warnings}) deliveryReview({
  required List<ReviewLine> lines,
  required Map<String, ({double cost, double price})> known,
  required List<Map<String, Object?>> purchases,
  required String supplierId,
  required String supplierName,
  required String invoice,
  required String date,
  required String today,
  required double total,
  required Object? invoiceTotal,
  required bool dateRead,
  required String Function(double) money,
  required String Function(String) showDate,
}) {
  final warnings = <String>[];
  final old = oldDeliveryDays(date, today);
  if (old > 0) warnings.add('Dated ${showDate(date)}, $old days ago${dateRead ? ' (the date read from the invoice)' : ''}: Purchase history and reports will list it on that day, not today.');
  final twice = sameInvoice(purchases, supplierId, invoice);
  if (twice != null) {
    final on = '${twice['date'] ?? ''}', no = '${twice['number'] ?? ''}';
    warnings.add('Invoice ${invoice.trim()} from ${supplierName.isEmpty ? 'this supplier' : supplierName} was already received${on.isNotEmpty ? ' on ${showDate(on)}' : ''}${no.isNotEmpty ? ' ($no)' : ''}. Receiving it again adds the stock twice.');
  }
  final inv = _n(invoiceTotal);
  if (inv > 0 && (inv - total).abs() >= 1) {
    warnings.add('The invoice total is ${money(inv)} but the lines add up to ${money(total)}, ${money((inv - total).abs())} ${inv > total ? 'short' : 'over'}: a line may be missing or a figure mistyped.');
  }
  for (final l in lines) {
    final p = l.productId == null ? null : known[l.productId];
    final last = p?.cost ?? 0;
    if (p != null && l.cost > 0 && last > 0 && (l.cost >= last * costJump || l.cost * costJump <= last)) {
      warnings.add('${l.name}: cost ${money(l.cost)} a unit, last time ${money(last)} (${l.cost > last ? '${(l.cost / last).toStringAsFixed(1)} times more' : '${(last / l.cost).toStringAsFixed(1)} times less'}). Is it the price of a whole pack, or the quantity in packs?');
    }
    // the supplier's price went up, but not by a slip: say by how much and what it leaves of the margin
    else if (p != null && costUp(l.cost, last) > 0) {
      final sell = l.price != 0 ? l.price : p.price;
      warnings.add('${l.name}: the cost went up ${costUp(l.cost, last)}%, ${money(last)} → ${money(l.cost)} a unit.'
          '${sell > 0 ? ' At ${money(sell)} the margin is ${jsText(jsRound((1 - l.cost / sell) * 100))}% (was ${jsText(jsRound((1 - last / sell) * 100))}%). Raise the retail price?' : ''}');
    }
    final most = l.productId == null ? 0.0 : mostReceived(purchases, l.productId!);
    if (most > 0 && l.qty >= bigQtyMin && l.qty >= most * bigQty) {
      warnings.add('${l.name}: ${_num(l.qty)} units, ${(l.qty / most).floor()} times the most received before (${_num(most)}). Is the quantity right?');
    }
    final left = _days(today, l.expiry);
    if (left != null && left >= 0 && left < shortExpiryDays) warnings.add('${l.name}: expires on ${showDate(l.expiry)}, in $left days: short-dated.');
    if (left != null && left < 0) warnings.add("${l.name}: EXPIRED on ${showDate(l.expiry)}. Expired stock can't be sold: is the date right, or should it go back to the supplier?");
    if (l.price > 0 && l.cost > 0 && l.price < l.cost) {
      warnings.add('${l.name}: the retail price ${money(l.price)} is below the cost ${money(l.cost)}.');
    } else if (l.price > 0 && l.cost > 0 && l.price >= l.cost * priceJump && (p == null || p.price != l.price)) {
      // a pack's price typed as the price of one tablet
      warnings.add('${l.name}: the retail price ${money(l.price)} is ${jsText(jsRound(l.price / l.cost))} times the cost of one unit (${money(l.cost)}). The retail price is for ONE unit: is it the price of a whole pack?');
    }
  }
  final fresh = {for (final l in lines) if (l.productId == null) l.name.trim().toLowerCase()}.length;
  final priced = lines.where((l) => l.productId != null && known[l.productId] != null && l.price > 0 && l.price != known[l.productId]!.price).length;
  final units = lines.fold<double>(0, (a, l) => a + l.qty);
  final summary = [
    '${supplierName.isEmpty ? 'No supplier' : supplierName} · ${invoice.trim().isNotEmpty ? 'invoice ${invoice.trim()}' : 'no invoice number'} · dated ${showDate(date)}',
    '${lines.length} line${lines.length == 1 ? '' : 's'}, ${_num(units)} unit${units == 1 ? '' : 's'}, total ${money(total)}',
    if (fresh > 0 || priced > 0)
      [if (fresh > 0) '$fresh new medicine${fresh == 1 ? '' : 's'}', if (priced > 0) '$priced retail price${priced == 1 ? '' : 's'} changed'].join(' · '),
  ];
  return (summary: summary, warnings: warnings);
}

/// A supplier's price rise on a line: the % above the medicine's last cost a unit, from 5% up to (not including) a
/// [costJump] slip; 0 otherwise.
int costUp(double cost, double last) => cost > 0 && last > 0 && cost >= last * (1 + costUpFrom) && cost < last * costJump ? jsRound((cost / last - 1) * 100).round() : 0;

// ---- a pack's cost taken as one unit's ----
// An invoice said "Losacar-H Tabs 30s, 5 @ 11,500" and the medicine had no Box yet: 5 TABLETS at 11,500 went in, and
// every sale after it showed a loss. Stock and cost are always per single unit, so such a line must say its pack.

const _commonPacks = [10.0, 12.0, 14.0, 20.0, 24.0, 28.0, 30.0, 50.0, 60.0, 100.0, 200.0, 500.0, 1000.0];

/// Units in a pack from a name: "Losacar-H Tabs 30s" → 30, "Furosemide 40mg 10x10" → 100, "Panadol 100's" → 100; else 0.
double packSizeInName(Object? name) {
  final s = '${name ?? ''}'.toLowerCase();
  bool fits(int v) => v >= 2 && v <= 1000;
  final x = RegExp(r'\b(\d{1,3})\s*[x×]\s*(\d{1,3})\b(?!\s*(?:mg|ml|g|mcg|iu|%))').firstMatch(s);
  if (x != null && fits(int.parse(x[1]!) * int.parse(x[2]!))) return int.parse(x[1]!) * int.parse(x[2]!) + 0.0;
  final ss = RegExp(r"\b(\d{1,4})\s*'?s\b").firstMatch(s);
  return ss != null && fits(int.parse(ss[1]!)) ? int.parse(ss[1]!) + 0.0 : 0;
}

/// Is a cost a unit far ([costJump] times or more) from the medicine's last cost a unit?
bool farFrom(double cost, double last) => cost > 0 && last > 0 && (cost >= last * costJump || cost * costJump <= last);

/// The pack size that puts an invoice price nearest the medicine's last cost a unit, when that price as one unit's cost
/// is [costJump] or more times the last cost: the medicine's packs and the size in its names, then common sizes. Kept
/// only within 1.5 times the last cost; 0: no guess.
double guessPackSize({required double cost, required double lastCost, List<double> sizes = const [], List<Object?> names = const []}) {
  if (!(cost > 0 && lastCost > 0) || cost < lastCost * costJump) return 0;
  double off(double z) => log(cost / z / lastCost).abs();
  for (final tier in [[...sizes.where((z) => z > 1), ...names.map(packSizeInName).where((z) => z > 1)], _commonPacks]) {
    var best = 0.0;
    for (final z in tier) {
      if (best == 0 || off(z) < off(best)) best = z;
    }
    if (best > 0 && off(best) <= log(1.5)) return best;
  }
  return 0;
}

typedef PackCostSlip = ({String name, double cost, double last, double price, String unit, double size});

/// Lines that can't be received as they are: a medicine in the list whose new cost a unit is [costJump] or more times
/// its last cost AND above its retail price a unit. [size]: the pack size it fits, or 0.
List<PackCostSlip> packCostSlips(Iterable<({String? productId, String name, String invoiceName, double cost, double price})> lines, Rec? Function(String id) product) => [
      for (final l in lines)
        if (l.productId == null ? null : product(l.productId!) case final p?)
          if ((last: num0(p['cost']), price: l.price != 0 ? l.price : num0(p['price'])) case final x when l.cost >= x.last * costJump && x.last > 0 && x.price > 0 && l.cost > x.price)
            (
              name: l.name.isEmpty ? '${p['name']}' : l.name, cost: l.cost, last: x.last, price: x.price, unit: (truthy(p['unit']) ? '${p['unit']}' : 'unit').toLowerCase(),
              size: guessPackSize(cost: l.cost, lastCost: x.last, sizes: [for (final k in recs(p['packs'])) num0(k['size'])], names: [p['name'], l.invoiceName]),
            ),
    ];
