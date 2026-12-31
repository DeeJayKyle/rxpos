// Correcting a past sale (src/pages/Sales.jsx SaleEditor): lines, quantities, prices, client, payment, discount, with a
// reason. Extra units are taken first-expiry-first-out; units given back return to the batches they came from (last
// first); removed lines go back entirely. The sale keeps every change ("edits": who, when, why, before and after) and
// the audit log says so. A sale copied from another system is corrected as a record only: stock is not touched.
import 'dart:math' as math;

import '../../../core/data/json_fields.dart' show numOut;
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/day_board.dart' show soldBy;
import '../../../core/rules/fefo.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/loyalty.dart' show rewardOf;
import '../../../core/rules/money.dart';
import '../../../core/rules/packs.dart' show unitChangedSince;
import '../../../core/rules/stock.dart';
import '../../../core/rules/tax.dart';
import '../../../core/rules/tenders.dart' show payLabel;
import 'refund.dart' show stockParts;

class SaleEditProblem implements Exception {
  SaleEditProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

/// The sale was refunded, returned or changed since it was opened: it must be opened again.
class SaleEditStale extends SaleEditProblem {
  SaleEditStale(super.message);
}

/// A line of the sale being corrected.
class EditLine {
  const EditLine({required this.id, required this.name, required this.price, required this.qty, this.cost = 0, this.original});
  final String id, name;
  final double price, qty, cost;
  /// the line as it was sold (null for a line added now)
  final SaleItem? original;
  EditLine copyWith({double? price, double? qty}) => EditLine(id: id, name: name, price: price ?? this.price, qty: qty ?? this.qty, cost: cost, original: original);
}

/// What a sale looked like, for the edit history (the React app's saleSnapshot).
Map<String, Object?> saleSnapshot({required double total, required String payment, required double discount, required String customer, required List<SaleItem> items}) => {
  'total': total, 'payment': payment, 'discount': discount, 'customer': customer,
  'items': items.map((i) => '${formatQty(i.qty)}× ${i.name} @ ${formatQty(i.price)}').join(', '),
};

Map<String, Object?> snapshotOf(Sale s) => saleSnapshot(total: s.total, payment: s.payment, discount: s.discount, customer: s.customerName, items: s.items);

/// The corrected sale's money, by the till's rules (core/rules/money.dart): each line rounds to the currency's precision,
/// tax rounds once. Loyalty points and a voucher the sale took stay off it. A sale made with VAT per item is taxed again
/// line by line at the rate it was sold at; an older one keeps its one rate, worked out from what it charged.
({double subtotal, double discount, double tax, double total, ({List<TaxLine> lines, double tax, List<Rec> breakdown})? vat}) editTotals(
    Sale sale, List<EditLine> lines, double discount, {required PharmacySettings settings, Product? Function(String id)? product}) {
  final money = settings.decimalPlaces, old = {for (final i in recs(sale.raw['items'])) '${i['id']}': i};
  final raws = [
    for (final l in lines)
      {
        ...?old[l.id], 'price': l.price, 'qty': _qtyOf(l, old[l.id]),
        'taxCategory': old[l.id]?['taxCategory'] ?? categoryOf(product?.call(l.id)?.raw, settings.raw),
      },
  ];
  final subtotal = round(raws.fold(0.0, (a, i) => a + lineTotal(price: num0(i['price']), qty: num0(i['qty']), discount: num0(i['discount']), decimals: money)), money);
  final disc = math.max(0.0, math.min(round(discount, money), subtotal)), reward = rewardOf(sale.raw), rw = math.min(reward, subtotal - disc);
  final vat = sale.raw['taxBreakdown'] is List ? saleTax(raws, discount: disc + rw, standardRate: sale.raw['taxRate'], decimals: money) : null;
  final base = sale.subtotal - sale.discount - reward, rate = sale.tax > 0 && base > 0 ? sale.tax / base : 0.0;
  final tax = vat?.tax ?? taxOf(subtotal - disc - rw, rate * 100, decimals: money);
  return (subtotal: subtotal, discount: disc, tax: tax, total: round(subtotal - disc - rw + tax, money), vat: vat);
}

/// A line's count once saved: whole units; a kit's count is not changed here.
double _qtyOf(EditLine l, Rec? old) => old != null && old['kit'] is Map ? num0(old['qty']) : math.max(0.0, l.qty.roundToDouble());

/// Save the corrected sale. [methodType] is the payment method's type (cash, credit, …); [paid] counts only on credit.
Future<Map<String, Object?>> editSale(RecordStore store, Sale sale, {required List<EditLine> lines, required String customerId,
    required String customerName, required String payment, required String methodType, required double discount, double? paid,
    required String reason, required String user, String role = '', required StockView stock, required PharmacySettings settings, DateTime? now}) async {
  if (!lines.any((l) => l.qty > 0)) throw SaleEditProblem('A sale needs at least one item. To cancel the whole sale, refund it.');
  if (reason.trim().isEmpty) throw SaleEditProblem('Say why the sale is being changed');
  final raw = sale.raw, br = sale.branchId.isEmpty ? mainBranch : sale.branchId;
  final before = {for (final i in recs(raw['items'])) '${i['id']}': i};
  final recordOnly = truthy(raw['imported']); // copied from another system: today's stock is not touched
  if (!recordOnly) {
    // a medicine counted in another unit since this sale: its old quantities can't be moved line by line
    for (final i in before.values) {
      if (stockParts(i).any((a) => unitChangedSince(stock.productOf(a.$1)?.raw, sale.date))) {
        throw SaleEditProblem('${i['name']} has been counted in another unit since this sale. Refund the sale and sell it again instead of editing it.');
      }
    }
    for (final l in lines) {
      final extra = _qtyOf(l, before[l.id]) - num0(before[l.id]?['qty']);
      final have = stock.batchesOf(l.id, atBranch: br).fold<double>(0, (a, b) => a + (b.qty > 0 ? b.qty : 0));
      if (extra > have) throw SaleEditProblem('Only ${formatQty(have)} more ${l.name} in stock');
    }
  }
  final t = editTotals(sale, lines, discount, settings: settings, product: stock.productOf);
  return store.update((d) async {
    // the stock moves below are worked out from the sale as it was opened: refunded, returned or changed since (on another
    // device, say), nothing is saved
    final cur = await store.get('sales', sale.id);
    if (cur == null || cur['status'] == 'refunded' || '${cur['updatedAt'] ?? ''}' != '${raw['updatedAt'] ?? ''}' || (await store.where('sales', 'returnOf', sale.id)).isNotEmpty) {
      throw SaleEditStale('${sale.number} was refunded or changed since it was opened; nothing was saved. Open it again to edit it.');
    }
    void move(String id, String? batchId, double qty) => d.move(productId: id, qty: qty, type: 'Sale edit', ref: sale.number, user: user, batchId: batchId, branchId: br);
    final old = {...before}, items = <Rec>[];
    for (final (k, l) in lines.indexed) {
      final o = old.remove(l.id), q0 = num0(o?['qty']), q1 = _qtyOf(l, o), kit = o?['kit'] is Map;
      var alloc = [for (final a in recs(o?['alloc'])) {...a}];
      if (recordOnly || kit) {
        // history only; a kit keeps its count and contents
      } else if (q1 > q0) {
        final List<Allocation> taken;
        try {
          taken = allocate(stock.batchesOf(l.id, atBranch: br), q1 - q0, now: now);
        } on NotEnoughStock catch (e) {
          throw SaleEditProblem('${l.name}: $e'); // e.g. the only stock left has expired
        }
        for (final a in taken) {
          move(l.id, a.batchId, -a.qty);
          final same = alloc.where((x) => x['batchId'] == a.batchId).firstOrNull;
          if (same != null) {
            same['qty'] = numOut(num0(same['qty']) + a.qty);
          } else {
            alloc.add({'batchId': a.batchId, 'qty': numOut(a.qty), 'batch': a.batch, 'expiry': a.expiry});
          }
        }
      } else if (q1 < q0) {
        var back = q0 - q1;
        if (alloc.isEmpty) {
          move(l.id, null, back);
          back = 0;
        }
        for (final a in alloc.reversed) {
          if (back <= 0) break;
          final take = math.min(num0(a['qty']), back);
          move(l.id, a['batchId'] == null ? null : '${a['batchId']}', take);
          a['qty'] = numOut(num0(a['qty']) - take);
          back -= take;
        }
        alloc = alloc.where((a) => num0(a['qty']) > 0).toList();
      }
      if (q1 > 0) {
        final pack = rec(o?['pack']), size = num0(pack['size']);
        items.add({
          ...?o, if (o == null) ...{'id': l.id, 'name': l.name, 'cost': numOut(l.cost)},
          'qty': numOut(q1), 'price': numOut(l.price), 'alloc': alloc,
          // the pack the receipt shows follows the new count and price
          if (size > 0) 'pack': {...pack, 'count': numOut(q1 / size), 'price': numOut(l.price == num0(o?['price']) ? num0(pack['price']) : round(l.price * size, settings.decimalPlaces))},
          if (t.vat != null) ...{'taxCategory': t.vat!.lines[k].taxCategory, 'tax': numOut(t.vat!.lines[k].tax)},
        });
      }
    }
    if (!recordOnly) {
      for (final o in old.values) {
        for (final (id, batchId, qty) in stockParts(o)) {
          move(id, batchId, qty); // removed lines: everything back to stock
        }
      }
    }
    final paidNow = methodType == 'credit' ? math.min(paid ?? 0, t.total) : t.total;
    final tendered = methodType == 'cash' ? math.max(sale.tendered, t.total) : paidNow;
    Rec snap(List<Rec> items) => saleSnapshot(total: t.total, payment: payment, discount: t.discount, customer: customerName, items: [for (final i in items) SaleItem.fromJson(i)]);
    final saved = d.put('sales', {
      ...raw, 'items': items, 'subtotal': numOut(t.subtotal), 'discount': numOut(t.discount), 'tax': numOut(t.tax), if (t.vat != null) 'taxBreakdown': t.vat!.breakdown,
      'total': numOut(t.total), 'payment': payment, 'paid': numOut(paidNow), 'tendered': numOut(tendered), 'customerId': customerId, 'customerName': customerName, 'editedBy': user, 'editedAt': d.now,
      'edits': [...recs(raw['edits']), {'at': d.now, 'by': user, 'role': role, 'reason': reason.trim(), 'recordOnly': recordOnly, 'before': snapshotOf(sale), 'after': snap(items)}],
    });
    d.audit(user, 'Sale edited', '${sale.number}: ${settings.money(sale.total)} → ${settings.money(t.total)} (${reason.trim()})', br);
    return saved;
  });
}

/// One change in a sale's history, newest first (older records without before/after are filled from the next change).
class SaleChange {
  const SaleChange({required this.by, required this.role, required this.at, required this.reason, required this.recordOnly, this.before, this.after});
  final String by, role, at, reason;
  final bool recordOnly;
  final Map<String, Object?>? before, after;
  bool changed(String k) => before != null && after != null && before![k] != null && after![k] != null && '${before![k]}' != '${after![k]}';
}

List<SaleChange> editHistory(Sale sale) {
  final edits = [for (final e in (sale.raw['edits'] as List?) ?? const []) (e as Map).cast<String, Object?>()];
  final out = <SaleChange>[];
  for (var n = 0; n < edits.length; n++) {
    final x = edits[n];
    Map<String, Object?>? m(Object? v) => v is Map ? v.cast<String, Object?>() : null;
    final before = m(x['before']) ?? (x['oldTotal'] != null ? {'total': x['oldTotal']} : null);
    final after = m(x['after']) ?? (n + 1 < edits.length ? m(edits[n + 1]['before']) : null) ?? (x['newTotal'] != null ? {'total': x['newTotal']} : n == edits.length - 1 ? snapshotOf(sale) : null);
    out.add(SaleChange(by: '${x['by'] ?? 'Unknown'}', role: '${x['role'] ?? ''}', at: '${x['at'] ?? ''}', reason: '${x['reason'] ?? ''}',
        recordOnly: x['recordOnly'] == true, before: before, after: after));
  }
  return out.reversed.toList();
}

/// Every sold line (refunded sales left out) with its share of the sale's discount, its cost and profit (Reports →
/// Sales lines, src/pages/SalesLines.jsx saleLines).
class SoldLine {
  const SoldLine({required this.saleId, required this.number, required this.date, required this.customer, required this.cashier, required this.payment,
      required this.type, required this.name, required this.generic, required this.productId, required this.qty, required this.amount, required this.cost});
  final String saleId, number, date, customer, cashier, payment, type, name, generic, productId;
  final double qty, amount, cost;
  double get profit => amount - cost;
}

List<SoldLine> saleLines(Iterable<Sale> sales, Map<String, String> genericOf) => [
      for (final s in sales)
        if (s.status != 'refunded')
          for (final i in s.items)
            () {
              final gross = s.items.fold<double>(0, (a, x) => a + x.qty * x.price);
              final keep = gross > 0 ? (1 - s.discount / gross).clamp(0, double.infinity).toDouble() : 1.0;
              return SoldLine(saleId: s.id, number: s.number, date: s.date, customer: s.customerName.isEmpty ? 'Walk-in' : s.customerName, cashier: soldBy(s.raw),
                  payment: payLabel(s.raw), type: s.type.isEmpty ? 'retail' : s.type, name: i.name, generic: genericOf[i.id] ?? '', productId: i.id, qty: i.qty,
                  amount: i.qty * i.price * keep, cost: i.qty * i.cost);
            }(),
    ];
