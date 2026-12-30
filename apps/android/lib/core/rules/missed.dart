/// "Asked for, we had none": ported from src/missed.ts. One tap at the till notes a lost sale (`missedSales`); Reorder
/// shows that demand beside what sold. Nothing is ordered from it by itself.
library;

import 'js.dart';
import 'stock.dart' show mainBranch;

class NothingAsked implements Exception {
  @override
  String toString() => 'Type what the customer asked for';
}

/// A note: a medicine we have ([productId]) or a name typed for one we don't stock
Rec missedNote({required String id, required String date, String? productId, String name = '', Object? qty = 1, String user = '', String branchId = mainBranch, String reason = 'out'}) {
  var n = name.trim();
  if (n.length > 120) n = n.substring(0, 120);
  final pid = (productId ?? '').isEmpty ? null : productId;
  if (pid == null && n.isEmpty) throw NothingAsked();
  final q = num0(qty) == 0 ? 1 : num0(qty);
  return {'id': id, 'productId': pid, 'name': n, 'qty': q < 1 ? 1 : q, 'user': user, 'branchId': branchId, 'reason': reason, 'date': date};
}

typedef Asked = ({String? productId, String name, int times, num qty, String last});

/// Lost demand per medicine since [since] (an ISO time) at a branch (null: every branch); the key is the medicine's id
/// or `name:<typed name>`
Map<String, Asked> lostDemand(Iterable<Rec> notes, {String since = '', String? branchId}) {
  final out = <String, Asked>{};
  for (final m in notes) {
    final date = '${m['date'] ?? ''}', br = '${m['branchId'] ?? ''}';
    if (m['deleted'] == true || date.compareTo(since) < 0) continue;
    if (branchId != null && (br.isEmpty ? mainBranch : br) != branchId) continue;
    final pid = '${m['productId'] ?? ''}', name = '${m['name'] ?? ''}';
    final k = pid.isNotEmpty ? pid : 'name:${name.trim().toLowerCase()}';
    final cur = out[k] ?? (productId: pid.isEmpty ? null : pid, name: name, times: 0, qty: 0, last: '');
    final q = num0(m['qty']);
    out[k] = (productId: cur.productId, name: cur.name, times: cur.times + 1, qty: cur.qty + (q == 0 ? 1 : q), last: date.compareTo(cur.last) > 0 ? date : cur.last);
  }
  return out;
}

/// Asked-for medicines we don't stock at all (typed names), most asked first
List<Asked> unstockedAsks(Iterable<Rec> notes, {String since = '', String? branchId}) {
  final list = lostDemand(notes, since: since, branchId: branchId).values.where((x) => x.productId == null).indexed.toList()
    ..sort((a, b) => b.$2.times != a.$2.times ? b.$2.times - a.$2.times : b.$2.qty != a.$2.qty ? b.$2.qty.compareTo(a.$2.qty) : a.$1 - b.$1);
  return [for (final x in list) x.$2];
}
