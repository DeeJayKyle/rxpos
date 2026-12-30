// Deliveries and their stock lines, ported from src/deliverystock.ts: which stock of a delivery never went in, and the order
// in which everything is sent again, a delivery as ONE action with its batches and stock lines, those first.
import 'js.dart';

const _deliveryMoves = {'Purchase', 'Purchase edit'};
String _t(Object? v) => '${v ?? ''}'.trim();
String _branch(Rec r) => truthy(r['branchId']) ? '${r['branchId']}' : 'main';

/// The refs a delivery's stock lines carry: the invoice number, or the GRN.
Set<String> deliveryRefs(Rec? p) => {for (final x in [_t(p?['invoice']), _t(p?['number'])]) if (x.isNotEmpty) x};

/// The delivery's lines whose stock is not (or not all) in: [{n, productId, name, qty (missing), cost, batch, expiry}].
List<Rec> missingStock(Rec? purchase, List<Rec> movements) {
  if (purchase == null || truthy(purchase['imported']) || truthy(purchase['stockChecked'])) return [];
  final refs = deliveryRefs(purchase), branch = _branch(purchase), items = recs(purchase['items']);
  final lots = {for (final i in items) if (truthy(i['batchId'])) '${i['productId']}|${i['batchId']}'};
  final inStock = <Object?, double>{};
  for (final m in movements) {
    if (!_deliveryMoves.contains(m['type']) || _branch(m) != branch) continue;
    if (!refs.contains(_t(m['ref'])) && !(m['type'] == 'Purchase' && lots.contains('${m['productId']}|${m['batchId']}'))) continue;
    inStock[m['productId']] = (inStock[m['productId']] ?? 0) + num0(m['qty']);
  }
  final out = <Rec>[];
  for (final (k, i) in items.indexed) {
    final want = num0(i['qty']);
    if (!truthy(i['productId']) || want <= 0) continue;
    final got = inStock[i['productId']] ?? 0, have = got > 0 ? got : 0.0;
    final short = jsRound((want - (want < have ? want : have)) * 1e6) / 1e6;
    inStock[i['productId']] = have > want ? have - want : 0;
    if (short > 0) {
      out.add({'n': k, 'productId': i['productId'], 'name': i['name'], 'qty': tidy(short), 'cost': tidy(num0(i['cost'])), 'batch': _t(i['batch']), 'expiry': truthy(i['expiry']) ? i['expiry'] : ''});
    }
  }
  return out;
}

/// The deliveries on this device whose stock never went in: id → lines. With a history window from [w], older ones are not judged.
Map<String, List<Rec>> deliveriesMissing(List<Rec> purchases, List<Rec> movements, [String w = '']) {
  final moves = [for (final m in movements) if (_deliveryMoves.contains(m['type'])) m], out = <String, List<Rec>>{};
  for (final p in purchases) {
    if (w.isNotEmpty && '${p['date'] ?? ''}'.compareTo(w.length > 10 ? w.substring(0, 10) : w) < 0) continue;
    final lines = missingStock(p, moves);
    if (lines.isNotEmpty) out['${p['id']}'] = lines;
  }
  return out;
}

/// The missing medicines whose stock was raised by hand since the delivery: they may be in already.
List<Rec> raisedSince(Rec purchase, List<Rec> lines, List<Rec> movements) {
  const byHand = {'Adjustment', 'Inventory edit', 'Stock count'};
  final from = '${purchase['date'] ?? ''}', branch = _branch(purchase);
  final raised = {
    for (final m in movements)
      if (num0(m['qty']) > 0 && byHand.contains(m['type']) && _branch(m) == branch && '${m['date'] ?? ''}'.compareTo(from) >= 0) m['productId'],
  };
  return [for (final l in lines) if (raised.contains(l['productId'])) l];
}

/// A restored stock line's id: the same on every device, so two tills putting the same stock back add it once
String restoreId(Rec purchase, Rec line) => 'stockback-${purchase['id']}-${line['n']}-${jsText(num0(line['qty']))}';

/// The missing stock's worth at the delivery's costs
double missingValue(List<Rec> lines) => lines.fold(0, (a, l) => a + num0(l['qty']) * num0(l['cost']));

/// When restored stock is recorded: noon (Uganda) of the delivery's own day, or [now] for today's
String restoreTime(String purchaseDate, String now, String today) => !RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(purchaseDate) || purchaseDate.compareTo(today) >= 0
    ? now
    : DateTime.parse('${purchaseDate}T12:00:00+03:00').toUtc().toIso8601String();

/// Everything in [changes] ({t, id, deleted, rec, at}), in the order to send it: (change, action id).
List<(Rec, String)> resendOrder(List<Rec> changes, String Function() txnId) {
  final batch = <String, Rec>{}, lines = <String, List<Rec>>{}, byId = <String, Rec>{};
  for (final ch in changes) {
    if (ch['deleted'] == true) continue;
    final rec = ch['rec'] as Map?;
    if (ch['t'] == 'batches') batch['${ch['id']}'] = ch;
    if (ch['t'] != 'movements' || !_deliveryMoves.contains(rec?['type'])) continue;
    byId['${ch['id']}'] = ch;
    for (final k in {'ref|${_t(rec!['ref'])}', 'lot|${rec['productId']}|${rec['batchId']}'}) {
      (lines[k] ??= []).add(ch);
    }
  }
  final used = Set<Rec>.identity(), out = <(Rec, String)>[];
  for (final p in changes) {
    if (p['t'] != 'purchases' || p['deleted'] == true) continue;
    final mine = <Rec>[], rec = p['rec'] is Map ? (p['rec']! as Map).cast<String, Object?>() : <String, Object?>{}, items = recs(rec['items']);
    void add(Rec? ch) {
      if (ch != null && used.add(ch)) mine.add(ch);
    }

    final moves = [
      for (final id in (rec['stockIds'] as List?) ?? const []) ?byId['$id'],
      for (final r in deliveryRefs(rec)) ...?lines['ref|$r'],
      for (final i in items) if (truthy(i['batchId'])) ...?lines['lot|${i['productId']}|${i['batchId']}'],
    ];
    for (final i in items) {
      if (truthy(i['batchId'])) add(batch['${i['batchId']}']);
    }
    for (final m in moves) {
      add(batch['${(m['rec']! as Map)['batchId']}']);
      add(m);
    }
    add(p);
    final txn = txnId();
    out.addAll([for (final ch in mine) (ch, txn)]);
  }
  for (final ch in changes) {
    if (!used.contains(ch)) out.add((ch, txnId()));
  }
  return out;
}
