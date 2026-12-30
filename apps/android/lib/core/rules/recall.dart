// Batch recall, ported from src/recall.ts: which sales took stock from a batch, and the people to call.
import 'js.dart';
import 'kits.dart' show rawSaleItems;

String _t(Object? v) => '${v ?? ''}'.trim().toLowerCase();

/// The batches with this number, and medicines that carry it without a batch record (`lb-<medicine>`)
List<Rec> recalledBatches(Iterable<Rec> batches, Iterable<Rec> products, String code) {
  final c = _t(code);
  if (c.length < 2) return const [];
  final found = [for (final b in batches) if (_t(b['batch']) == c) b], have = {for (final b in found) b['productId']};
  return [
    ...found,
    for (final p in products)
      if (_t(p['batch']) == c && !have.contains(p['id'])) {'id': 'lb-${p['id']}', 'productId': p['id'], 'batch': p['batch'], 'expiry': truthy(p['expiry']) ? p['expiry'] : '', 'legacy': true},
  ];
}

typedef RecallRow = ({Rec sale, Rec item, double qty});

/// One row per sale line that took stock from these batches, newest first; returned quantities come as minus rows
List<RecallRow> recallRows(Iterable<Rec> sales, Iterable<Rec> batches) {
  final ids = {for (final b in batches) if (!truthy(b['legacy'])) b['id']}, legacy = {for (final b in batches) if (truthy(b['legacy'])) b['productId']};
  final rows = <RecallRow>[];
  for (final s in sales) {
    if (s['status'] == 'refunded') continue;
    for (final i in rawSaleItems(s)) {
      final kit = i['kit'];
      final parts = kit is Map
          ? [for (final c in recs(kit['components'])) for (final a in recs(c['alloc'])) (a, c['id'])]
          : [for (final a in recs(i['alloc'])) (a, i['id'])];
      for (final (a, pid) in parts) {
        if (truthy(a['batchId']) ? ids.contains(a['batchId']) : legacy.contains(pid)) rows.add((sale: s, item: i, qty: num0(a['qty']).toDouble()));
      }
    }
  }
  return _sorted(rows, (a, b) => '${b.sale['date']}'.compareTo('${a.sale['date']}'));
}

class RecallPerson {
  RecallPerson({required this.key, required this.name, required this.phone, required this.idNo});
  final String key, name, phone, idNo;
  double qty = 0;
  final receipts = <String>[];
  String last = '';
}

/// The people to call: one per client (or per receipt when the client is not known), those with a phone number first
List<RecallPerson> callList(Iterable<RecallRow> rows, Iterable<Rec> customers) {
  final byId = {for (final c in customers) c['id']: c}, people = <String, RecallPerson>{};
  String first(List<Object?> of, [String other = '']) => '${of.where(truthy).firstOrNull ?? other}';
  for (final r in rows) {
    final s = r.sale, known = truthy(s['customerId']) && s['customerId'] != 'walk-in' ? '${s['customerId']}' : '';
    final key = known.isEmpty ? 's:${first([s['returnOf'], s['id']])}' : 'c:$known', c = known.isEmpty ? null : byId[known], drug = s['controlled'] as Map?;
    final p = people[key] ??= RecallPerson(key: key, name: first([drug?['patient'], c?['name'], s['customerName']], 'Walk-in'), phone: first([c?['phone'], s['customerPhone']]), idNo: first([drug?['idNo']]));
    p.qty += r.qty;
    if (!truthy(s['returnOf']) && !p.receipts.contains('${s['number']}')) p.receipts.add('${s['number']}');
    if ('${s['date']}'.compareTo(p.last) > 0) p.last = '${s['date']}';
  }
  return _sorted([for (final p in people.values) if (p.qty > 0) p],
      (a, b) => a.phone.isNotEmpty == b.phone.isNotEmpty ? b.last.compareTo(a.last) : a.phone.isNotEmpty ? -1 : 1);
}

/// Sorted, and rows that compare the same stay in their order (as in the browser)
List<T> _sorted<T>(List<T> list, int Function(T, T) by) {
  final at = list.indexed.toList()
    ..sort((a, b) {
      final c = by(a.$2, b.$2);
      return c != 0 ? c : a.$1.compareTo(b.$1);
    });
  return [for (final (_, x) in at) x];
}
