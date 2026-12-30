// Supplier scorecard, ported from src/supplierscore.ts: how long an order takes to arrive, what came short against the
// order, and how the supplier's prices moved. Worked out from orders and deliveries already recorded.
import 'js.dart';

String _day(Object? v) {
  final t = '${v ?? ''}';
  return t.length > 10 ? t.substring(0, 10) : t;
}

class SupplierScore {
  SupplierScore(this.id);
  final String id;
  String name = '';
  int deliveries = 0, timed = 0;
  double total = 0, ordered = 0, short = 0;
  num _days = 0;
  final shortLines = <String>[];
  final _costs = <Object?, ({Object? name, num from, num to, int n})>{};

  /// days from marking an order as sent to its delivery, on average (null when none was marked)
  num? get days => timed == 0 ? null : jsRound(_days / timed * 10) / 10;
  num? get shortPct => ordered == 0 ? null : jsRound(short / ordered * 100);
  late final List<({String name, num from, num to, num pct})> _twice = [
    for (final c in _costs.values) if (c.n > 1) (name: '${c.name}', from: c.from, to: c.to, pct: jsRound((c.to - c.from) / c.from * 1000) / 10),
  ];
  /// medicines bought more than once in the period, and how their price moved on average (%)
  int get priced => _twice.length;
  num? get move => _twice.isEmpty ? null : jsRound(_twice.fold<num>(0, (a, c) => a + c.pct) / _twice.length * 10) / 10;
  List<({String name, num from, num to, num pct})> get rises {
    final up = [for (final c in _twice) if (c.pct > 0) c].indexed.toList()..sort((a, b) => a.$2.pct == b.$2.pct ? a.$1.compareTo(b.$1) : b.$2.pct.compareTo(a.$2.pct));
    return [for (final (_, c) in up.take(5)) c];
  }
}

/// [purchases]: the period's deliveries; [orders]: every purchase order. The biggest supplier first.
List<SupplierScore> supplierScores(Iterable<Rec> purchases, Iterable<Rec> orders) {
  final by = <String, SupplierScore>{}, poOf = {for (final o in orders) if (truthy(o['purchaseId'])) o['purchaseId']: o};
  final list = purchases.indexed.toList()
    ..sort((a, b) {
      final c = _day(a.$2['date']).compareTo(_day(b.$2['date']));
      return c != 0 ? c : a.$1.compareTo(b.$1);
    });
  for (final (_, p) in list) {
    if (!truthy(p['supplierId'])) continue;
    final r = by['${p['supplierId']}'] ??= SupplierScore('${p['supplierId']}'), items = recs(p['items']);
    r.name = truthy(p['supplierName']) ? '${p['supplierName']}' : r.name.isEmpty ? '—' : r.name;
    r.deliveries++;
    r.total += num0(p['total']);
    final po = poOf[p['id']];
    // timed only when the order was marked as sent: a draft kept for a week is not the supplier's delay
    final sent = truthy(po?['sentAt']) ? DateTime.tryParse('${_day(po!['sentAt'])}T00:00:00Z') : null, came = DateTime.tryParse('${_day(p['date'])}T00:00:00Z');
    if (sent != null && came != null && !came.isBefore(sent)) {
      r.timed++;
      r._days += came.difference(sent).inDays;
    }
    if (po != null) {
      final got = <Object?, double>{};
      for (final i in items) {
        got[i['productId']] = (got[i['productId']] ?? 0) + num0(i['qty']);
      }
      for (final i in recs(po['items'])) {
        final want = num0(i['qty']).toDouble(), miss = want - (got[i['productId']] ?? 0);
        r.ordered += want;
        if (miss > 0) {
          r.short += miss;
          r.shortLines.add('${i['name']}: ${jsText(miss)} of ${jsText(want)}');
        }
      }
    }
    for (final i in items) {
      final cost = num0(i['cost']);
      if (cost <= 0) continue;
      final c = r._costs[i['productId']];
      r._costs[i['productId']] = c == null ? (name: i['name'], from: cost, to: cost, n: 1) : (name: c.name, from: c.from, to: cost, n: c.n + 1);
    }
  }
  final out = by.values.indexed.toList()..sort((a, b) => a.$2.total == b.$2.total ? a.$1.compareTo(b.$1) : b.$2.total.compareTo(a.$2.total));
  return [for (final (_, r) in out) r];
}
