// A branch asking another for stock, ported from src/branchrequests.ts. A request is a transfer that has not left yet:
// Requested → In transit (sent, now with its batches) → Received; or Declined / Cancelled. No stock moves until it is sent.
import 'branch_rules.dart';
import 'js.dart';
import 'kits.dart' show isKitRecord;

const requested = 'Requested';
bool isRequest(Rec t) => const {requested, 'Declined', 'Cancelled'}.contains(t['status']);

/// The requests this branch still has to answer
List<Rec> requestsFor(Iterable<Rec> transfers, String branch) => [for (final t in transfers) if (t['fromId'] == branch && t['status'] == requested) t];

/// The lines to send for a request: what was asked, no more than this branch has
List<Rec> linesToSend(Rec t, double Function(String id) stockOf) => [
      for (final i in recs(t['items']))
        () {
          final want = num0(i['qty']).toDouble(), have = stockOf('${i['productId']}'), qty = want < have ? want : have;
          return {'productId': i['productId'], 'name': i['name'], 'asked': i['qty'], 'qty': tidy(qty < 0 ? 0 : qty)};
        }(),
    ];

/// What is low here and the other branch can spare: up to twice the alert level here, never taking them below theirs
List<Rec> lowHere(Iterable<Rec> products, double Function(String branch, String id) stock, String here, String other) {
  final out = <Rec>[];
  for (final p in products) {
    if (isKitRecord(p)) continue;
    final id = '${p['id']}', level = reorderAt(p, here), have = stock(here, id);
    if (!(level > 0) || have > level) continue;
    final spare = (stock(other, id) - reorderAt(p, other)).floorToDouble(), want = (level * 2 - (have > 0 ? have : 0)).ceilToDouble(), qty = spare < want ? spare : want;
    if (qty > 0) out.add({'productId': id, 'name': p['name'], 'qty': tidy(qty)});
  }
  return out;
}
