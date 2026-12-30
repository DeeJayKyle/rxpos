// Short-expiry offers, ported from src/clearance.ts: when what a sale line takes expires within the chosen days, the
// till suggests the chosen discount. It only suggests: the price changes when the offer is tapped, and only if the person
// may change prices, the pharmacy lets every cashier give it, or a manager approves with their PIN.
import '../entities/sale.dart' show Allocation;
import 'dates.dart';
import 'fefo.dart';
import 'js.dart';

const clearanceDays = 45, clearancePct = 15;

typedef ClearanceRule = ({int days, double pct, bool cashiers});
typedef ClearanceOffer = ({double short, bool all, int days, double pct});

/// The rule in force; null when it is off or makes no sense.
ClearanceRule? clearanceRule(Rec? settings) {
  final c = rec(settings?['clearance']);
  if (!truthy(c['on'])) return null;
  final days = jsRound(num0(c['days'] ?? clearanceDays)).toInt(), pct = num0(c['pct'] ?? clearancePct);
  return days >= 1 && days <= 365 && pct > 0 && pct < 100 ? (days: days, pct: pct, cashiers: truthy(c['cashiers'])) : null;
}

/// The offer for what a line takes from stock. `all`: every unit expires soon; only then is the price offered, because a
/// line has one price. An expired batch is never an offer.
ClearanceOffer? clearanceFor(ClearanceRule? rule, Iterable<Allocation> takes, {DateTime? now}) {
  if (rule == null) return null;
  var short = 0.0, qty = 0.0, days = 1 << 30;
  for (final t in takes) {
    qty += t.qty;
    final d = t.expiry.isEmpty ? 1 << 30 : daysUntil(t.expiry, now: now);
    if (d < 0) return null;
    if (d <= rule.days) {
      short += t.qty;
      if (d < days) days = d;
    }
  }
  return short > 0 ? (short: short, all: short >= qty, days: days, pct: rule.pct) : null;
}

/// The unit price after the offer: never below what the stock cost, never above the price now.
double clearancePrice(double price, double cost, double pct) {
  final off = jsRound(price * (1 - pct / 100) * 100) / 100, least = off > cost ? off : cost;
  return least < price ? least : price;
}

/// What each line takes, batch by batch, as it will be sold. A batch one line uses is not offered to the next. Kits are
/// left out (they show their parts).
Map<String, List<Allocation>> basketSplit(Iterable<({String id, double qty, bool kit, bool allowExpired})> cart, List<BatchStock> Function(String id) batchesFor, {DateTime? now}) {
  final used = <String, double>{}, out = <String, List<Allocation>>{};
  for (final l in cart) {
    if (l.kit || !(l.qty > 0)) continue;
    final takes = allocateBooked([
      for (final b in batchesFor(l.id))
        BatchStock(id: b.id, qty: b.qty - (used[b.id] ?? 0), productId: b.productId, batch: b.batch, expiry: b.expiry, cost: b.cost, legacy: b.legacy),
    ], l.qty, allowExpired: l.allowExpired, now: now);
    for (final t in takes) {
      if (t.batchId != null) used[t.batchId!] = (used[t.batchId!] ?? 0) + t.qty;
    }
    out[l.id] = takes;
  }
  return out;
}
