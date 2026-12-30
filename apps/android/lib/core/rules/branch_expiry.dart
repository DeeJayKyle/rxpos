// What sells at each branch (src/branchexpiry.ts soldByBranch).
import 'dates.dart' show daysUntil;
import 'js.dart';
import 'kits.dart';

/// 'branch|medicine' → units sold there in the last [days]; a kit counts as the medicines in it
Map<String, double> soldByBranch(Iterable<Rec> sales, {int days = 60, required DateTime now}) {
  final since = now.toUtc().subtract(Duration(days: days)).toIso8601String(), m = <String, double>{};
  for (final s in sales) {
    if (s['status'] == 'refunded' || '${s['date']}'.compareTo(since) < 0) continue;
    for (final (id, qty) in rawSaleItems(s).expand(unitsUsed)) {
      final k = '${truthy(s['branchId']) ? s['branchId'] : 'main'}|$id';
      m[k] = (m[k] ?? 0) + qty;
    }
  }
  return m;
}

/// Batches expiring within this many days are looked at
const lookDays = 120;
const _travel = 7; // days to send it and put it on the other shelf

typedef MoveIdea = ({Rec p, String toId, double qty, double spare, String expiry, int days, double here, double there});

/// Stock that will expire on this branch's shelf but would sell at another, the most money first (src/branchexpiry.ts).
/// Only a suggestion: a person opens the transfer, changes it and sends it.
List<MoveIdea> moveBeforeExpiry({required Iterable<Rec> products, required double Function(String id) stockOf, required List<({double qty, String expiry})> Function(String id) batchesOf,
    required String branch, required Iterable<String> others, required double Function(String branch, String id) stockAt, required Map<String, double> sold, int days = 60, required DateTime now}) {
  final out = <(int, MoveIdea)>[];
  for (final p in products) {
    final id = '${p['id']}';
    if (!(stockOf(id) > 0)) continue;
    final soon = [
      for (final b in batchesOf(id))
        if (b.qty > 0 && b.expiry.isNotEmpty) (qty: b.qty, expiry: b.expiry, d: daysUntil(b.expiry, now: now)),
    ].where((b) => b.d > _travel && b.d <= lookDays).indexed.toList()
      ..sort((a, b) => a.$2.d == b.$2.d ? a.$1.compareTo(b.$1) : a.$2.d.compareTo(b.$2.d));
    if (soon.isEmpty) continue;
    final here = (sold['$branch|$id'] ?? 0) / days, first = soon.first.$2;
    // the first batches sell first here too: what is left of each when it expires
    var used = 0.0, spare = 0.0;
    for (final (_, b) in soon) {
      final can = (here * b.d).floorToDouble() - used, sells = can <= 0 ? 0.0 : can < b.qty ? can : b.qty;
      used += sells;
      spare += b.qty - sells;
    }
    if (spare < 1) continue;
    ({String id, double there, double room})? best;
    for (final o in others) {
      final there = (sold['$o|$id'] ?? 0) / days, have = stockAt(o, id), room = (there * (first.d - _travel)).floorToDouble() - (have > 0 ? have : 0);
      if (room > 0 && (best == null || room > best.room)) best = (id: o, there: there, room: room);
    }
    if (best == null) continue;
    final left = spare.floorToDouble(), qty = left < best.room ? left : best.room;
    if (qty > 0) out.add((out.length, (p: p, toId: best.id, qty: qty, spare: left, expiry: first.expiry, days: first.d, here: here, there: best.there)));
  }
  double worth(MoveIdea x) => x.qty * num0(truthy(x.p['cost']) ? x.p['cost'] : x.p['price']);
  out.sort((a, b) => worth(a.$2) == worth(b.$2) ? a.$1.compareTo(b.$1) : worth(b.$2).compareTo(worth(a.$2)));
  return [for (final (_, x) in out) x];
}
