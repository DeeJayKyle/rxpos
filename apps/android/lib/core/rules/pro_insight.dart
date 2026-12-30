// What the records say about one medicine, ported from src/proinsight.ts and src/morning.ts: when its batches expire,
// its margin, what suppliers charged, and a price for stock that would otherwise expire on the shelf. Nothing is saved.
import 'dates.dart';
import 'fefo.dart' show BatchStock;
import 'js.dart';
import 'kits.dart' show rawSaleItems, unitsUsed;

/// % of the selling price
const thinMargin = 15;

typedef ExpiryDot = ({String id, String batch, String expiry, double qty, int days, double at, String tone});

/// Where each batch's expiry falls on the next year: [ExpiryDot.at] from 0 to 1; 'out', 'low' (90 days) or 'ok'
List<ExpiryDot> expiryLine(Iterable<BatchStock> batches, {int horizon = 365, DateTime? now}) {
  final dots = [
    for (final b in batches)
      if (b.qty > 0 && b.expiry.isNotEmpty)
        () {
          final days = daysUntil(b.expiry, now: now);
          return (id: b.id, batch: b.batch, expiry: b.expiry, qty: b.qty, days: days, at: (days / horizon).clamp(0, 1).toDouble(), tone: days < 0 ? 'out' : days <= 90 ? 'low' : 'ok');
        }(),
  ].indexed.toList()
    ..sort((a, b) => a.$2.days != b.$2.days ? a.$2.days.compareTo(b.$2.days) : a.$1.compareTo(b.$1));
  return [for (final (_, x) in dots) x];
}

/// The margin on the current cost and price; null without both
({double pct, double each, bool thin, bool loss})? marginOf(Rec p) {
  final price = num0(p['price']).toDouble(), cost = num0(p['cost']).toDouble();
  if (price == 0 || cost == 0) return null;
  final pct = jsRound((price - cost) / price * 1000) / 10;
  return (pct: pct, each: price - cost, thin: pct < thinMargin, loss: price < cost);
}

typedef PricePoint = ({String date, double cost, String supplier});

/// The unit cost on each of the [last] invoices, oldest first, and the change from the first to the last (%)
({List<PricePoint> points, double change, double min, double max})? priceTrend(Iterable<Rec> purchases, String productId, {int last = 8}) {
  final all = <(int, PricePoint)>[];
  for (final pu in purchases) {
    for (final it in recs(pu['items'])) {
      if (it['productId'] != productId || !(num0(it['cost']) > 0)) continue;
      all.add((all.length, (date: '${pu['date'] ?? ''}', cost: num0(it['cost']).toDouble(), supplier: '${pu['supplierName'] ?? ''}')));
    }
  }
  if (all.isEmpty) return null;
  all.sort((a, b) => a.$2.date == b.$2.date ? a.$1.compareTo(b.$1) : a.$2.date.compareTo(b.$2.date));
  final points = [for (final (_, p) in all.skip(all.length > last ? all.length - last : 0)) p], costs = [for (final p in points) p.cost]..sort();
  return (points: points, change: jsRound((points.last.cost - points.first.cost) / points.first.cost * 1000) / 10, min: costs.first, max: costs.last);
}

/// Units of a medicine sold a day over the last [days] days at a branch, what kits used included
double soldPerDay(Iterable<Rec> sales, String productId, {int days = 30, String branchId = 'main', DateTime? now}) {
  final since = (now ?? DateTime.now()).subtract(Duration(days: days));
  var n = 0.0;
  for (final s in sales) {
    if (s['status'] == 'refunded' || (truthy(s['branchId']) ? s['branchId'] : 'main') != branchId) continue;
    final at = DateTime.tryParse('${s['date'] ?? ''}');
    if (at == null || at.isBefore(since)) continue;
    for (final i in rawSaleItems(s)) {
      for (final (id, qty) in unitsUsed(i)) {
        if (id == productId) n += qty;
      }
    }
  }
  return n > 0 ? n / days : 0;
}

typedef ExpiryOffer = ({int pct, double price, double qty, String batch, String until});

/// A price for stock expiring within [days] that will not sell out at the usual pace; never below cost, null when none.
/// Only an idea: a person approves it.
ExpiryOffer? expiryOffer(Rec p, Iterable<BatchStock> batches, double perDay, {int days = 60, DateTime? now}) {
  final soon = [for (final b in expiryLine(batches, now: now)) if (b.days >= 0 && b.days <= days) b], full = num0(p['price']).toDouble();
  if (soon.isEmpty || !(full > 0)) return null;
  final qty = soon.fold<double>(0, (a, b) => a + b.qty), willSell = (perDay * soon.first.days).floorToDouble();
  if (willSell >= qty) return null;
  final pct = soon.first.days <= 30 ? 25 : 15, cut = jsRound(full * (1 - pct / 100)).toDouble(), cost = num0(p['cost']).toDouble();
  final price = cut > cost ? cut : cost;
  return price >= full ? null : (pct: pct, price: price, qty: qty - willSell, batch: soon.first.batch, until: soon.first.expiry);
}

typedef ExpiryMonth = ({int y, int m, double value, int batches});

/// What expires in each of the next [n] months, at cost, starting with this one ([ExpiryMonth.m] from 1 to 12)
List<ExpiryMonth> expiryByMonth(Iterable<({String expiry, double qty, double cost})> batches, {DateTime? from, int n = 12}) {
  final start = from ?? DateTime.now(), sums = <String, (double, int)>{};
  for (final b in batches) {
    if (!(b.qty > 0) || b.expiry.length < 7) continue;
    final (v, c) = sums[b.expiry.substring(0, 7)] ?? (0.0, 0);
    sums[b.expiry.substring(0, 7)] = (v + b.qty * b.cost, c + 1);
  }
  return [
    for (var i = 0; i < n; i++)
      () {
        final d = DateTime(start.year, start.month + i);
        final (v, c) = sums['${d.year}-${'${d.month}'.padLeft(2, '0')}'] ?? (0.0, 0);
        return (y: d.year, m: d.month, value: v, batches: c);
      }(),
  ];
}
