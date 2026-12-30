// Stock transfers between branches (src/pages/Branches.tsx): sent stock leaves the sending branch first-expiry-first-out
// ("Transfer out"); the receiving branch takes in what arrived into the same batches ("Transfer in"), short noted. A
// request is a transfer that has not left yet (core/rules/branch_requests.dart).
import '../../../core/data/record_store.dart';
import '../../../core/rules/branch_requests.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';

class TransferProblem implements Exception {
  TransferProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

typedef TransferLine = ({String productId, String name, double qty, double stock, List<BatchStock> batches});

String _lines(int n) => '$n lines';

/// Send stock. [request]: the other branch's request this answers; it becomes the transfer, once.
Future<Rec> sendTransfer(RecordStore store, {required String fromId, required String toId, required String toName, required List<TransferLine> lines, required String by, String note = '', Rec? request}) {
  final use = lines.where((l) => l.qty > 0).toList();
  if (toId.isEmpty || toId == fromId) throw TransferProblem('Choose the branch to send to');
  if (use.isEmpty) throw TransferProblem('Add at least one medicine');
  for (final l in use) {
    if (l.qty > l.stock) throw TransferProblem('Only ${formatQty(l.stock)} ${l.name} in stock');
  }
  return store.update((d) async {
    final asked = request == null ? null : await _stillAsked(store, '${request['id']}');
    if (request != null && asked == null) throw TransferProblem('Nothing was sent: this request was already answered');
    final number = asked == null ? await d.number('TR', branchId: fromId) : '${asked['number']}';
    final items = <Rec>[];
    for (final l in use) {
      final alloc = allocate(l.batches, l.qty);
      items.add({'productId': l.productId, 'name': l.name, 'qty': tidy(l.qty), 'alloc': [for (final a in alloc) a.toJson()]});
      for (final a in alloc) {
        d.move(productId: l.productId, qty: -a.qty, type: 'Transfer out', ref: '$number → $toName', user: by, batchId: a.batchId, branchId: fromId);
      }
    }
    final t = d.put('transfers', {
      'id': asked?['id'] ?? uid(), 'number': number, 'date': d.now, 'fromId': fromId, 'toId': toId, 'status': 'In transit', 'sentBy': by, 'note': note, 'items': items,
      if (asked != null) ...{
        'requestedBy': asked['requestedBy'], 'requestedAt': asked['date'], 'answeredBy': by, 'answeredAt': d.now,
        'requestedItems': [for (final i in recs(asked['items'])) {'productId': i['productId'], 'name': i['name'], 'qty': i['qty']}],
      },
    });
    d.audit(by, 'Stock transfer sent', '$number to $toName: ${_lines(use.length)}${asked == null ? '' : ', asked for by ${asked['requestedBy']}'}', fromId);
    return t;
  });
}

/// The request as it is now, when nobody has answered it yet
Future<Rec?> _stillAsked(RecordStore store, String id) async {
  final t = await store.get('transfers', id);
  return t?['status'] == requested ? t : null;
}

/// Ask another branch for stock. No stock moves until it is sent.
Future<Rec> requestStock(RecordStore store, {required String fromId, required String fromName, required String toId, required List<({String productId, String name, double qty})> lines, required String by, String note = ''}) {
  final use = lines.where((l) => l.qty > 0).toList();
  if (use.isEmpty) throw TransferProblem('Add at least one medicine');
  return store.update((d) async {
    final number = await d.number('TR', branchId: toId);
    final t = d.put('transfers', {'id': uid(), 'number': number, 'date': d.now, 'fromId': fromId, 'toId': toId, 'status': requested, 'requestedBy': by, 'note': note,
      'items': [for (final l in use) {'productId': l.productId, 'name': l.name, 'qty': tidy(l.qty), 'alloc': <Object?>[]}]});
    d.audit(by, 'Stock requested', '$number from $fromName: ${_lines(use.length)}', toId);
    return t;
  });
}

/// Decline a request, or take back one's own ([status] Declined or Cancelled). False when it was already answered.
Future<bool> answerRequest(RecordStore store, Rec t, {required String status, required String why, required String by, required String branch}) => store.update((d) async {
      final cur = await _stillAsked(store, '${t['id']}');
      if (cur == null) return false;
      d.put('transfers', {...cur, 'status': status, 'answeredBy': by, 'answeredAt': d.now, 'answer': why});
      d.audit(by, 'Stock request ${status.toLowerCase()}', '${cur['number']}${why.isEmpty ? '' : ': $why'}', branch);
      return true;
    });

/// Receive a transfer: [received] per line (index → quantity that arrived). Once only: false when it was already
/// received, by a second press or on another device (the transfer as it is now decides).
Future<bool> receiveTransfer(RecordStore store, Rec t, {required Map<int, double> received, required String fromName, required String by}) => store.update((d) async {
      final cur = await store.get('transfers', '${t['id']}');
      if (cur == null || cur['status'] != 'In transit') return false;
      final items = recs(cur['items']), toId = '${cur['toId']}';
      var short = 0.0;
      for (final (n, i) in items.indexed) {
        var left = received[n] ?? 0;
        short += num0(i['qty']) - left;
        for (final a in recs(i['alloc'])) {
          final aq = num0(a['qty']).toDouble(), qty = aq < left ? aq : left;
          if (qty > 0) d.move(productId: '${i['productId']}', qty: qty, type: 'Transfer in', ref: '${cur['number']} ← $fromName', user: by, batchId: a['batchId'] as String?, branchId: toId);
          left -= qty;
        }
      }
      d.put('transfers', {...cur, 'status': short > 0 ? 'Received (short)' : 'Received', 'receivedBy': by, 'receivedAt': d.now, 'receivedQty': {for (final (n, _) in items.indexed) '$n': tidy(received[n] ?? 0)}});
      d.audit(by, 'Stock transfer received', '${cur['number']} from $fromName${short > 0 ? ' – ${formatQty(short)} units short' : ''}', toId);
      return true;
    });
