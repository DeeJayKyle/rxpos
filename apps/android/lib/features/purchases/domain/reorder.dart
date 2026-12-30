// Reorder levels from real sales (src/reorder.js): level = average daily sales over the period × (supplier lead time +
// safety days). Only medicines that sold in the period change.
import '../../../core/rules/branch_rules.dart' show setReorderHere;
import '../../../core/rules/kits.dart';
import '../../../core/data/record_store.dart';
import '../../../core/rules/js.dart' show Rec, num0;
import '../../../core/rules/missed.dart' show Asked;
import '../../../core/entities/product.dart';
import '../../../core/entities/sale.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/stock.dart';

class ReorderChange {
  const ReorderChange(this.product, this.sold, this.perDay, this.level);
  final Product product;
  final double sold, perDay;
  final int level;
}

List<ReorderChange> computeReorderLevels(Iterable<Sale> sales, Iterable<Product> products, {int days = 30, int lead = 7, int safety = 7,
    String branch = mainBranch, DateTime? now}) {
  final since = (now ?? DateTime.now()).subtract(Duration(days: days));
  final sold = <String, double>{};
  for (final s in sales) {
    if (s.status == 'refunded' || (s.branchId.isEmpty ? mainBranch : s.branchId) != branch) continue;
    final at = DateTime.tryParse(s.date);
    if (at == null || at.isBefore(since)) continue;
    for (final i in usedBySale(s)) { // a kit counts the medicines it used
      sold[i.id] = (sold[i.id] ?? 0) + i.qty;
    }
  }
  final out = <ReorderChange>[];
  for (final p in products) {
    final n = sold[p.id];
    if (n == null || n == 0) continue;
    final perDay = n / days;
    final level = (perDay * (lead + safety)).ceil().clamp(1, 1 << 30);
    if (level != p.reorder.round()) out.add(ReorderChange(p, n, perDay, level));
  }
  return out..sort((a, b) => b.perDay.compareTo(a.perDay));
}

/// Only a level that moved enough to matter is offered: over 1 and over 10% (src/reorder.ts worthChanging).
bool worthChanging(ReorderChange c) => (c.level - c.product.reorder).abs() > (c.product.reorder * .1 > 1 ? c.product.reorder * .1 : 1);

/// "Not this week": the levels are offered again in seven days.
Future<void> levelsSeen(RecordStore store) async {
  final settings = await store.settingsRecord();
  await store.update((d) => d.saveSettings({...settings, 'autoReorderAt': d.now}));
}

/// Save the levels a person approved (src/reorder.ts applyReorderLevels): the products, when it was done
/// (settings.autoReorderAt, so the next offer waits a week) and the audit log.
Future<void> applyReorderLevels(RecordStore store, List<ReorderChange> changes, {required String user, String branchId = mainBranch}) async {
  if (changes.isEmpty) return;
  final settings = await store.settingsRecord();
  await store.update((d) {
    for (final c in changes) {
      d.put('products', setReorderHere(c.product.toRecord(), branchId, c.level));
    }
    d.saveSettings({...settings, 'autoReorderAt': d.now});
    d.audit(user, 'Reorder levels updated from sales', '${changes.length} medicines', branchId);
  });
}

/// How many to order for a low medicine: up to twice its reorder level.
double suggestedOrder(Product p, double stock) => (p.reorder * 2 - stock).clamp(0, double.infinity).ceilToDouble();

// ---- Reorder suggestions, dead stock and purchase orders (src/pages/Reorder.jsx) ----

/// What a supplier last charged for a medicine.
typedef SupplierPrice = ({String supplierId, String supplierName, double cost, String date});

/// productId → what each supplier last charged, cheapest first (src/store.jsx supplierPrices).
Map<String, List<SupplierPrice>> supplierPrices(Iterable<Map<String, Object?>> purchases) {
  final m = <String, Map<String, SupplierPrice>>{};
  for (final p in purchases) {
    final sid = '${p['supplierId'] ?? ''}';
    if (sid.isEmpty) continue;
    for (final i in ((p['items'] as List?) ?? const []).cast<Map>()) {
      final cost = (i['cost'] as num?)?.toDouble() ?? 0;
      if (!(cost > 0)) continue;
      final per = m.putIfAbsent('${i['productId']}', () => {});
      final cur = per[sid];
      final date = '${p['date'] ?? ''}';
      if (cur == null || date.compareTo(cur.date) >= 0) per[sid] = (supplierId: sid, supplierName: '${p['supplierName'] ?? ''}', cost: cost, date: date);
    }
  }
  return {for (final e in m.entries) e.key: e.value.values.toList()..sort((a, b) => a.cost.compareTo(b.cost))};
}

/// productId → the last purchase of it (supplier and cost).
Map<String, SupplierPrice> lastBuys(Iterable<Map<String, Object?>> purchases) {
  final list = [...purchases]..sort((a, b) => '${a['date']}'.compareTo('${b['date']}'));
  return {
    for (final p in list)
      for (final i in ((p['items'] as List?) ?? const []).cast<Map>())
        '${i['productId']}': (supplierId: '${p['supplierId'] ?? ''}', supplierName: '${p['supplierName'] ?? ''}', cost: (i['cost'] as num?)?.toDouble() ?? 0, date: '${p['date'] ?? ''}'),
  };
}

/// Units sold per medicine at a branch in the last [days], and when each last sold.
({Map<String, double> sold, Map<String, String> lastSale}) salesVelocity(Iterable<Sale> sales, {required int days, String branch = mainBranch, DateTime? now}) {
  final since = (now ?? DateTime.now()).subtract(Duration(days: days));
  final sold = <String, double>{}, last = <String, String>{};
  for (final s in sales) {
    if (s.status == 'refunded' || (s.branchId.isEmpty ? mainBranch : s.branchId) != branch) continue;
    final at = DateTime.tryParse(s.date);
    for (final i in usedBySale(s)) { // a kit counts the medicines it used
      if (at != null && !at.isBefore(since)) sold[i.id] = (sold[i.id] ?? 0) + i.qty;
      if ((last[i.id] ?? '').compareTo(s.date) < 0) last[i.id] = s.date;
    }
  }
  return (sold: sold, lastSale: last);
}

class Suggestion {
  const Suggestion(this.p, this.stock, this.perDay, this.daysLeft, this.qty, this.buy, this.options, {this.asked});
  final Product p;
  final double stock, perDay, daysLeft, qty;
  final SupplierPrice? buy;
  final List<SupplierPrice> options;
  /// what customers asked for while it was out of stock; counted in [perDay]
  final Asked? asked;
  double get cost => qty * ((buy?.cost ?? 0) > 0 ? buy!.cost : p.cost);
  /// the same line with a quantity typed or rounded by hand
  Suggestion withQty(double q) => Suggestion(p, stock, perDay, daysLeft, q, buy, options, asked: asked);
}

/// A quantity typed by hand: a whole number of units, at least 1 (else null).
int? validOrderQty(String v) {
  final s = v.trim();
  if (!RegExp(r'^\d+$').hasMatch(s)) return null;
  final n = int.tryParse(s);
  return n != null && n >= 1 && n <= 10000000 ? n : null;
}

/// Round a quantity up to whole packs (size 2 or more); otherwise unchanged.
double roundToPack(double qty, num? size) => size == null || size <= 1 || qty <= 0 ? qty : (qty / size).ceil() * size.toDouble();

/// What the review says about where each medicine is bought.
String supplierRule({required bool cheapest, int handPicked = 0}) {
  final base = cheapest ? 'the cheapest supplier for each medicine (from past purchases)' : 'the supplier you last bought each medicine from';
  return handPicked > 0 ? '$base, except $handPicked you chose by hand' : base;
}

/// One order in the review before purchase orders are created.
class PoPlan {
  PoPlan(this.supplierId, this.supplierName);
  final String supplierId, supplierName;
  final lines = <Suggestion>[];
  double total = 0;
  int unpriced = 0;
}

/// Chosen lines grouped by the supplier actually chosen for each, with estimated totals.
List<PoPlan> planOrders(List<Suggestion> chosen, Map<String, String> supplierNames) {
  final g = <String, PoPlan>{};
  for (final r in chosen) {
    final id = r.buy?.supplierId ?? '';
    final o = g[id] ??= PoPlan(id, id.isEmpty ? 'No supplier yet' : supplierNames[id] ?? r.buy?.supplierName ?? 'Any supplier');
    o.lines.add(r);
    o.total += r.cost;
    if (!(((r.buy?.cost ?? 0) > 0 ? r.buy!.cost : r.p.cost) > 0)) o.unpriced++;
  }
  return g.values.toList();
}

/// Status a purchase order can be moved to by hand. Printing or opening WhatsApp never changes it.
String? nextPoStatus(Object? status) => status == 'Draft' ? 'Sent' : null;

/// Mark a Draft order as sent (a deliberate step, audited). Returns the saved order, or null when it was not a Draft.
Future<Map<String, Object?>?> markPoSent(RecordStore store, Map<String, Object?> po, {required String user, String branchId = mainBranch}) async {
  final next = nextPoStatus(po['status']);
  if (next == null) return null;
  return store.update((d) {
    final saved = {...po, 'status': next, 'sentAt': d.now, 'sentBy': user};
    d.put('purchaseOrders', saved);
    d.audit(user, 'Purchase order marked sent', '${po['number']} to ${po['supplierName']}', branchId);
    return saved;
  });
}

/// What to order: sells a day × (lead + cover days) − in stock (rounded up); a medicine with no sales but at or below
/// its reorder level: 2 × level − stock. Listed when stock lasts lead + cover days or less, or is at or below the level.
/// [fromCheapest]: buy from the cheapest supplier (else the last one); [chosen]: productId → supplierId picked by hand.
List<Suggestion> reorderSuggestions(Iterable<Product> products, double Function(String) stockOf, Map<String, double> sold,
    {required int window, required int lead, required int cover, required Map<String, List<SupplierPrice>> prices, required Map<String, SupplierPrice> last,
    bool fromCheapest = true, Map<String, String> chosen = const {}, Map<String, Asked> asked = const {}}) {
  final out = <Suggestion>[];
  for (final p in products) {
    final stock = stockOf(p.id);
    final perDay = ((sold[p.id] ?? 0) + (asked[p.id]?.qty ?? 0)) / window;
    final daysLeft = perDay > 0 ? stock / perDay : double.infinity;
    final target = (perDay * (lead + cover)).ceilToDouble();
    final low = p.reorder > 0 && stock <= p.reorder && perDay == 0 ? p.reorder * 2 - stock : 0.0;
    final qty = [0.0, target - (stock > 0 ? stock : 0), low].reduce((a, b) => a > b ? a : b);
    if (!(qty > 0 && (stock > 0 || perDay > 0) && (daysLeft <= lead + cover || stock <= p.reorder))) continue;
    final options = prices[p.id] ?? const [];
    final hand = chosen[p.id] == null ? null : options.where((x) => x.supplierId == chosen[p.id]).firstOrNull;
    out.add(Suggestion(p, stock, perDay, daysLeft, qty, hand ?? (fromCheapest ? options.firstOrNull : null) ?? last[p.id], options, asked: asked[p.id]));
  }
  return out..sort((a, b) => a.daysLeft.compareTo(b.daysLeft));
}

/// The last day each medicine came in at [branch], from its batches and the stock lines (src/deadstock.ts)
Map<String, String> lastArrivals(Iterable<Rec> batches, Iterable<Rec> movements, [String branch = mainBranch]) {
  const ins = {'Purchase', 'Opening stock', 'Transfer in'};
  final at = <String, String>{};
  void see(Object? id, Object? d) {
    final v = '${d ?? ''}';
    if (v.compareTo(at['$id'] ?? '') > 0) at['$id'] = v;
  }

  for (final b in batches) {
    see(b['productId'], b['received']);
  }
  for (final m in movements) {
    final br = '${m['branchId'] ?? ''}';
    if (num0(m['qty']) > 0 && ins.contains(m['type']) && (br.isEmpty ? mainBranch : br) == branch) see(m['productId'], m['date']);
  }
  return at;
}

/// Medicines in stock neither sold nor delivered for at least [deadDays], the most money tied up first. A medicine that
/// came yesterday is not dead stock; one with no sale and no delivery on record is ([idle] null).
List<({Product p, double stock, String last, String arrived, int? idle, double value})> deadStock(Iterable<Product> products, double Function(String) stockOf, Map<String, String> lastSale,
    {required int deadDays, Map<String, String> arrived = const {}, DateTime? now}) {
  final out = [
    for (final p in products)
      if (stockOf(p.id) > 0)
        () {
          final last = lastSale[p.id] ?? '', came = arrived[p.id] ?? '', from = last.compareTo(came) > 0 ? last : came;
          return (p: p, stock: stockOf(p.id), last: last, arrived: came, idle: from.isEmpty ? null : daysSince(from, now: now), value: stockOf(p.id) * p.cost);
        }(),
  ].where((r) => r.idle == null || r.idle! >= deadDays).toList();
  final at = {for (final (n, r) in out.indexed) r.p.id: n};
  return out..sort((a, b) => a.value == b.value ? at[a.p.id]!.compareTo(at[b.p.id]!) : b.value.compareTo(a.value));
}

/// One purchase order per supplier for the chosen suggestions: a draft, or a [request] a manager approves first.
Future<int> createPurchaseOrders(RecordStore store, List<Suggestion> chosen, {required Map<String, String> supplierNames, required String user, String branchId = mainBranch, bool request = false}) {
  final by = <String, List<Suggestion>>{};
  for (final r in chosen) {
    (by[r.buy?.supplierId ?? ''] ??= []).add(r);
  }
  return store.update((d) async {
    for (final e in by.entries) {
      d.put('purchaseOrders', {
        'id': uid(), 'number': await d.number('PO', branchId: branchId), 'date': d.now, 'status': request ? 'Requested' : 'Draft',
        'branchId': branchId, 'supplierId': e.key, 'supplierName': supplierNames[e.key] ?? 'Any supplier', 'createdBy': user, if (request) 'requestedBy': user,
        'items': [for (final r in e.value) {'productId': r.p.id, 'name': r.p.name, 'qty': r.qty, 'cost': (r.buy?.cost ?? 0) > 0 ? r.buy!.cost : r.p.cost}],
      });
    }
    d.audit(user, request ? 'Stock requested' : 'Purchase orders created', '${by.length} order(s), ${chosen.length} lines', branchId);
    return by.length;
  });
}

/// A manager approves a requested order: it becomes an ordinary draft. Null when it was no longer waiting.
Future<Rec?> approvePo(RecordStore store, Rec po, {required String user, String branchId = mainBranch}) => store.update((d) async {
      final cur = await store.get('purchaseOrders', '${po['id']}');
      if (cur == null || cur['status'] != 'Requested') return null;
      final saved = {...cur, 'status': 'Draft', 'approvedBy': user, 'approvedAt': d.now};
      d.put('purchaseOrders', saved);
      d.audit(user, 'Stock request approved', '${cur['number']}${'${cur['requestedBy'] ?? ''}'.isEmpty ? '' : ' from ${cur['requestedBy']}'}', branchId);
      return saved;
    });

/// The order as a WhatsApp message to the supplier.
String poText(Map<String, Object?> po, String pharmacy, {String branchName = ''}) =>
    'Purchase order ${po['number']} from $pharmacy${branchName.isEmpty ? '' : ' – $branchName'}\n'
    '${((po['items'] as List?) ?? const []).cast<Map>().map((i) => '• ${i['name']} × ${_q(i['qty'])}').join('\n')}\n'
    'Please confirm availability and prices. Thank you.';

String _q(Object? v) => v is num && v == v.roundToDouble() ? '${v.toInt()}' : '$v';
