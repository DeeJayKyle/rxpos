// What the AI copilot is told when someone asks about the stock (src/components/aiFacts.ts): facts worked out on this
// phone, so the answer can't invent numbers. Medicines, batches, dates and quantities only: no clients, staff or takings.
import '../../../core/entities/product.dart';
import '../../../core/rules/dates.dart' show daysUntil;
import '../../../core/rules/fefo.dart';
import '../../../core/rules/js.dart';

Rec ownerFacts(Iterable<Product> products, double Function(String) stockOf, List<BatchStock> Function(String) batchesOf, Iterable<Rec> sales, {DateTime? now}) {
  final at = (now ?? DateTime.now()).toUtc(), day = at.toIso8601String().substring(0, 10);
  int value(num qty, num cost) => jsRound(qty * cost.toDouble()).toInt();
  final expiring = <Rec>[];
  for (final p in products) {
    for (final b in batchesOf(p.id)) {
      if (b.qty <= 0 || b.expiry.isEmpty) continue;
      final days = daysUntil(b.expiry, now: now);
      if (days <= 180) expiring.add({'name': p.name, 'batch': b.batch, 'expiry': b.expiry, 'days': days, 'qty': tidy(b.qty), 'valueUGX': value(b.qty, b.cost == 0 ? p.cost : b.cost)});
    }
  }
  final since = at.subtract(const Duration(days: 90)).toIso8601String();
  final sold = <String>{
    for (final s in sales)
      if ('${s['date'] ?? ''}'.compareTo(since) >= 0 && s['status'] != 'refunded')
        for (final it in recs(s['items'])) '${it['id']}',
  };
  final dead = <Rec>[
    for (final p in products)
      if (stockOf(p.id) > 0 && !sold.contains(p.id)) {'name': p.name, 'qty': tidy(stockOf(p.id)), 'valueUGX': value(stockOf(p.id), p.cost)},
  ];
  final low = <Rec>[
    for (final p in products)
      if (p.reorder > 0 && stockOf(p.id) <= p.reorder) {'name': p.name, 'stock': tidy(stockOf(p.id)), 'reorderLevel': tidy(p.reorder)},
  ];
  return {
    'today': day, 'currency': 'UGX', 'medicines': products.length,
    'expiringWithin180d': stableSort(expiring, (a, b) => (a['days']! as int).compareTo(b['days']! as int)).take(25).toList(),
    'deadStock90d': stableSort(dead, (a, b) => (b['valueUGX']! as int).compareTo(a['valueUGX']! as int)).take(25).toList(),
    'lowStock': low.take(30).toList(),
  };
}
