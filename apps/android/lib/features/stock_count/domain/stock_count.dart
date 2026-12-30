// Stock take, ported from src/pages/StockCount.jsx with the same records, so a count can be started on one app and
// finished on the other.
//
// A count is a `stockCounts` record (what is counted, at which branch) plus one `countItems` record per medicine
// counted (id "<countId>:<productId>"), so several people can count different shelves at once without overwriting
// each other. Each counted batch keeps the system quantity and the time it was counted ([CountLine.at]); the difference
// is worked out from the ledger as it is when shown and posted (core/rules/stock_counting.dart), so sales made while
// counting are not lost and none is taken off twice.
import 'dart:math';

import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/entities/settings.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/branch_expiry.dart';
import '../../../core/rules/js.dart' show Rec;
import '../../../core/rules/mini_count.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock_counting.dart';

String countItemId(String countId, String productId) => '$countId:$productId';

double _n(Object? v, [double d = 0]) => v is num ? v.toDouble() : (double.tryParse('${v ?? ''}') ?? d);

/// One batch line of a counted medicine. [skipped]: left blank (not counted: keeps its system quantity).
/// [found]: a batch on the shelf that RxPOS did not know ([batchId] null).
class CountLine {
  const CountLine({required this.key, this.batchId, required this.batch, this.expiry = '', this.cost = 0, required this.sys, required this.qty, this.skipped = false, this.found = false, this.at});
  final String key;
  final String? batchId;

  /// When it was counted (old lines have none): what moved since is worked out from it
  final String? at;
  final String batch, expiry;
  final double cost, sys, qty;
  final bool skipped, found;

  Map<String, Object?> toJson() => {
        'key': key, 'batchId': batchId, 'batch': batch, 'expiry': expiry, 'cost': cost, 'sys': sys, 'qty': qty,
        if (at != null) 'at': at, if (skipped) 'skipped': true, if (found) 'found': true,
      };
  factory CountLine.fromJson(Map<String, Object?> j) => CountLine(
      key: '${j['key'] ?? j['batchId'] ?? j['batch'] ?? ''}', batchId: j['batchId'] as String?, batch: '${j['batch'] ?? ''}', expiry: '${j['expiry'] ?? ''}',
      cost: _n(j['cost']), sys: _n(j['sys']), qty: _n(j['qty']), skipped: j['skipped'] == true, found: j['found'] == true, at: j['at'] as String?);
}

/// A counted medicine (a countItems record).
class CountItem {
  const CountItem({required this.productId, required this.lines, required this.by, this.at = ''});
  final String productId, by, at;
  final List<CountLine> lines;
  factory CountItem.fromRecord(Map<String, Object?> r) => CountItem(productId: '${r['productId']}', by: '${r['by'] ?? ''}', at: '${r['at'] ?? ''}',
      lines: [for (final l in ((r['lines'] as List?) ?? const []).cast<Map>()) CountLine.fromJson(l.cast<String, Object?>())]);
}

/// For a counted line: its batch's stock now, and what really moved on it since it was counted
typedef CountLive = ({double current, double after}) Function(String productId, CountLine l);

/// The live figures of a count from the [movements] after its earliest counted time and the [stock] now
CountLive liveFigures(Iterable<Rec> movements, StockIndex stock, String branch) {
  final later = <String, List<Rec>>{};
  for (final m in movements) {
    if (!corrections.contains(m['type'])) (later[lotKey(m['branchId'], '${m['productId']}', m['batchId'])] ??= []).add(m);
  }
  return (productId, l) {
    if (l.batchId == null) return (current: 0, after: 0); // a batch found on the shelf that RxPOS did not have
    final key = lotKey(branch, productId, l.batchId);
    return (current: stock.ofBatch(branch, l.batchId!), after: movedAfter(later[key] ?? const [], key, l.at ?? ''));
  };
}

typedef LineDiff = ({CountLine l, double diff, double value});

/// What each counted batch changes and its worth at cost. A posted count ([live] null) shows what was counted against
/// the system then.
List<LineDiff> lineDiffs(CountItem? item, Product? p, CountLive? live) => [
      for (final l in item?.lines ?? const <CountLine>[])
        () {
          final now = live == null || l.at == null ? null : live(item!.productId, l);
          final diff = now == null ? l.qty - l.sys : countDiff(counted: l.qty, sys: l.sys, at: l.at, current: now.current, after: now.after);
          return (l: l, diff: diff, value: diff * (l.cost != 0 ? l.cost : p?.cost ?? 0));
        }(),
    ];

/// The earliest time a line was counted, '' when none has one
String countedFrom(Iterable<CountItem> items) => items.expand((i) => i.lines).map((l) => l.at ?? '').where((x) => x.isNotEmpty).fold('', (a, b) => a.isEmpty || b.compareTo(a) < 0 ? b : a);

class CountSummary {
  const CountSummary({this.counted = 0, this.matched = 0, this.short = 0, this.over = 0, this.shortValue = 0, this.overValue = 0, this.scope = 0, this.zeroed, this.netValue});
  final int counted, matched, short, over, scope;
  /// uncounted batches set to 0 when it was posted (null: not posted)
  final int? zeroed;
  final double shortValue, overValue;
  /// the net change when it differs from overValue − shortValue (uncounted batches set to 0)
  final double? netValue;
  double get net => netValue ?? overValue - shortValue;
  Map<String, Object?> toJson() => {'counted': counted, 'matched': matched, 'short': short, 'over': over, 'shortValue': shortValue, 'overValue': overValue,
    'net': net, 'scope': scope, 'zeroed': ?zeroed};
  factory CountSummary.fromJson(Map<String, Object?> j) => CountSummary(counted: _n(j['counted']).round(), matched: _n(j['matched']).round(), short: _n(j['short']).round(),
      over: _n(j['over']).round(), shortValue: _n(j['shortValue']), overValue: _n(j['overValue']), scope: _n(j['scope']).round(), zeroed: j['zeroed'] == null ? null : _n(j['zeroed']).round(), netValue: _n(j['net']));
}

CountSummary summarise(int scope, Iterable<CountItem> items, Map<String, Product> byId, [CountLive? live]) {
  var counted = 0, matched = 0, short = 0, over = 0;
  var shortValue = 0.0, overValue = 0.0;
  for (final it in items) {
    counted++;
    final ls = lineDiffs(it, byId[it.productId], live);
    final d = ls.fold<double>(0, (a, l) => a + l.diff), v = ls.fold<double>(0, (a, l) => a + l.value);
    if (ls.every((l) => l.diff == 0)) {
      matched++;
    } else if (d < 0 || v < 0) {
      short++;
    } else {
      over++;
    }
    for (final l in ls) {
      if (l.value < 0) {
        shortValue += -l.value;
      } else {
        overValue += l.value;
      }
    }
  }
  return CountSummary(counted: counted, matched: matched, short: short, over: over, shortValue: shortValue, overValue: overValue, scope: scope);
}

/// Shelf order, medicines without a shelf last
int byShelf(Product a, Product b) {
  String key(Product p) => shelfOf(p).isEmpty ? '~' : shelfOf(p).toLowerCase();
  final c = key(a).compareTo(key(b));
  return c != 0 ? c : a.name.toLowerCase().compareTo(b.name.toLowerCase());
}

/// What a new count covers.
enum CountScope { all, shelf, form, expiring, value, random, empty }

String shelfOf(Product p) => '${p.raw['shelf'] ?? ''}'.trim();

/// The medicines a new count covers, in shelf order (random stays random), and its label.
({List<Product> list, String label}) countScope(CountScope scope, List<Product> stocked, List<BatchStock> Function(String) batchesOf,
    {String shelf = '', String form = '', int size = 20, int warn = 90, Random? rnd, DateTime? now}) {
  double value(Product p) => batchesOf(p.id).fold<double>(0, (a, b) => a + (b.qty > 0 ? b.qty : 0) * (b.cost != 0 ? b.cost : p.cost));
  final n = size < 1 ? 1 : size;
  final list = switch (scope) {
    CountScope.shelf => stocked.where((p) => shelfOf(p) == shelf).toList(),
    CountScope.form => stocked.where((p) => p.form == form).toList(),
    CountScope.expiring => stocked.where((p) => batchesOf(p.id).any((b) => b.qty > 0 && b.expiry.isNotEmpty && daysUntil(b.expiry, now: now) <= warn)).toList(),
    CountScope.value => ([...stocked]..sort((a, b) => value(b).compareTo(value(a)))).take(n).toList(),
    CountScope.random => ([...stocked]..shuffle(rnd)).take(n).toList(),
    CountScope.empty => <Product>[],
    CountScope.all => stocked,
  };
  final label = switch (scope) {
    CountScope.all => 'All medicines in stock', CountScope.shelf => 'Shelf $shelf', CountScope.form => form, CountScope.expiring => 'Expiring within $warn days',
    CountScope.value => 'Top $n by value', CountScope.random => 'Spot check of $n', CountScope.empty => 'Scan as you go',
  };
  return (list: scope == CountScope.random ? list : ([...list]..sort(byShelf)), label: label);
}

class CountProblem implements Exception {
  CountProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

Future<Map<String, Object?>> startCount(RecordStore store, {required String name, required CountScope scope, required String label,
    required List<String> productIds, required String user, bool blind = true, String branchId = mainBranch}) {
  if (scope != CountScope.empty && productIds.isEmpty) throw CountProblem('Nothing to count in that choice');
  return store.update((d) async {
    final rec = d.put('stockCounts', {
      'id': uid(), 'number': await d.number('SC', branchId: branchId),
      'name': name.trim().isEmpty ? 'Stock count' : name.trim(), 'date': d.now, 'branchId': branchId, 'scope': scope.name, 'scopeLabel': label,
      'productIds': productIds, 'blind': blind, 'status': 'open', 'startedBy': user, 'startedAt': d.now,
    });
    d.audit(user, 'Stock count started', '${rec['name']} ($label, ${productIds.length} items)', branchId);
    return rec;
  });
}

/// A medicine not on the count's list yet (scanned or searched while counting).
Future<void> addToCount(RecordStore store, Map<String, Object?> count, String productId) async {
  final ids = ((count['productIds'] as List?) ?? const []).cast<String>();
  if (ids.contains(productId)) return;
  await store.update((d) async {
    final cur = await store.get('stockCounts', count['id'] as String) ?? count;
    final now = ((cur['productIds'] as List?) ?? const []).cast<String>();
    if (!now.contains(productId)) d.put('stockCounts', {...cur, 'productIds': [...now, productId]});
  });
}

/// The batch lines shown for a medicine on the count: every system batch here (with what was saved for it), plus
/// batches found on the shelf.
List<({String key, String? batchId, String batch, String expiry, double cost, double sysNow, CountLine? saved})> countRows(Product p, List<BatchStock> batches, CountItem? item) {
  final out = [
    for (final b in batches.where((b) => b.qty != 0))
      (key: b.id, batchId: b.id as String?, batch: b.batch, expiry: b.expiry, cost: b.cost != 0 ? b.cost : p.cost, sysNow: b.qty,
        saved: item?.lines.where((l) => l.batchId == b.id).firstOrNull),
  ];
  for (final l in item?.lines ?? const <CountLine>[]) {
    if (!out.any((o) => l.batchId != null && o.batchId == l.batchId)) out.add((key: l.key, batchId: l.batchId, batch: l.batch, expiry: l.expiry, cost: l.cost, sysNow: 0, saved: l));
  }
  return out;
}

/// Save what was typed for a medicine ([typed]: line key → text; blank = not counted). All blank (and nothing found)
/// clears the medicine's count. A batch counted now records the system quantity now; one already counted with the
/// same figure keeps what it had then.
Future<void> saveCount(RecordStore store, {required Map<String, Object?> count, required Product product, required List<BatchStock> batches,
    required CountItem? item, required Map<String, String> typed, List<CountLine> extra = const [], required String by, String branchId = mainBranch}) async {
  final rows = countRows(product, batches, item);
  String valOf(String key, CountLine? saved) => typed[key] ?? (saved == null || saved.skipped ? '' : _fmt(saved.qty));
  if (extra.isEmpty && rows.every((r) => valOf(r.key, r.saved).trim().isEmpty)) {
    if (item != null) await store.update((d) => d.del('countItems', countItemId(count['id'] as String, product.id)));
    return;
  }
  final at = DateTime.now().toUtc().toIso8601String();
  final lines = [
    for (final r in rows)
      () {
        final t = valOf(r.key, r.saved).trim();
        final skipped = t.isEmpty;
        final qty = skipped ? r.sysNow : max(0, _n(t).round()).toDouble();
        final before = item?.lines.where((x) => (x.batchId != null && x.batchId == r.batchId) || (x.batchId == null && x.key == r.key)).firstOrNull;
        final sysAt = before != null && !before.skipped && !skipped && before.qty == qty ? before.sys : r.sysNow;
        return CountLine(key: r.key, batchId: r.batchId, batch: r.batch, expiry: r.expiry, cost: r.cost, sys: sysAt, qty: qty, skipped: skipped,
            found: r.saved?.found ?? false, at: skipped ? null : before != null && !before.skipped && before.qty == qty ? before.at : at);
      }(),
    ...extra,
  ];
  await _put(store, count, product, lines, by, branchId);
}

Future<void> _put(RecordStore store, Map<String, Object?> count, Product p, List<CountLine> lines, String by, String branchId) =>
    store.update((d) => d.put('countItems', {
          'id': countItemId(count['id'] as String, p.id), 'countId': count['id'], 'productId': p.id, 'name': p.name, 'branchId': branchId,
          'lines': [for (final l in lines) l.toJson()], 'total': lines.fold<double>(0, (a, l) => a + l.qty), 'by': by, 'at': d.now,
        }));

String _fmt(double v) => v == v.roundToDouble() ? '${v.toInt()}' : '$v';

/// A batch found on the shelf that RxPOS did not know (the expiry on the pack is needed).
CountLine foundBatch({required String batch, required String expiry, required double qty, required double cost}) {
  if (expiry.trim().isEmpty) throw CountProblem('Enter the expiry date on the pack');
  return CountLine(key: 'found-${uid()}', batch: batch.trim(), expiry: expiry.trim(), cost: cost, sys: 0, qty: qty < 0 ? 0 : qty.roundToDouble(), found: true,
      at: DateTime.now().toUtc().toIso8601String());
}

/// Scan & count: one more pack of this medicine, on its earliest-expiry batch. Returns what to show.
Future<String> tallyOne(RecordStore store, {required Map<String, Object?> count, required Product p, required List<BatchStock> batches, required CountItem? item,
    required String by, String branchId = mainBranch}) async {
  final bs = batches.where((b) => b.qty != 0).toList();
  if (bs.isEmpty) return '${p.name}: no batch recorded here. Add the batch you find on its card';
  final step = scanStep(p), k = step > 1 ? mainPack(p) : null, at = DateTime.now().toUtc().toIso8601String();
  final lines = <CountLine>[];
  for (var i = 0; i < bs.length; i++) {
    final b = bs[i];
    final saved = item?.lines.where((l) => l.batchId == b.id).firstOrNull;
    final cost = b.cost != 0 ? b.cost : p.cost;
    if (i > 0) {
      lines.add(saved ?? CountLine(key: b.id, batchId: b.id, batch: b.batch, expiry: b.expiry, cost: cost, sys: b.qty, qty: b.qty, skipped: true));
      continue;
    }
    final counted = saved != null && !saved.skipped ? saved.qty : 0.0;
    lines.add(CountLine(key: b.id, batchId: b.id, batch: b.batch, expiry: b.expiry, cost: cost, sys: saved != null && !saved.skipped ? saved.sys : b.qty, qty: counted + step,
        at: saved != null && !saved.skipped ? saved.at ?? at : at));
  }
  for (final l in item?.lines ?? const <CountLine>[]) {
    if (!lines.any((x) => x.batchId != null && x.batchId == l.batchId)) lines.add(l);
  }
  await _put(store, count, p, lines, by, branchId);
  final unit = (p.unit.isEmpty ? 'unit' : p.unit).toLowerCase();
  return '${p.name}: ${_fmt(lines.first.qty)} counted (batch ${lines.first.batch}), +${k == null ? '1 $unit' : '1 ${k.name} of ${_fmt(step)} ${unit}s'}';
}

Future<void> clearCount(RecordStore store, Map<String, Object?> count, String productId) => store.update((d) => d.del('countItems', countItemId(count['id'] as String, productId)));

Future<void> cancelCount(RecordStore store, Map<String, Object?> count, CountSummary sum, {required String user, String branchId = mainBranch}) => store.update((d) async {
      d.put('stockCounts', {...await store.get('stockCounts', '${count['id']}') ?? count, 'status': 'cancelled', 'postedBy': user, 'postedAt': d.now, 'summary': sum.toJson()});
      d.audit(user, 'Stock count cancelled', '${count['name']}', branchId);
    });

/// A difference to post (one batch line).
typedef DiffRow = ({Product p, CountLine l, double diff, double value, String by});

List<DiffRow> differences(Iterable<CountItem> items, Map<String, Product> byId, [CountLive? live]) => [
      for (final it in items)
        if (byId[it.productId] case final p?)
          for (final x in lineDiffs(it, p, live))
            if (x.diff != 0) (p: p, l: x.l, diff: x.diff, value: x.value, by: it.by),
    ]..sort((a, b) => a.value.compareTo(b.value));

/// Batches with stock of the medicines on the list nobody counted (to set to 0 when not found).
List<({Product p, BatchStock b})> zeroable(List<Product> all, Iterable<CountItem> items, List<BatchStock> Function(String) batchesOf) {
  final counted = {for (final i in items) i.productId};
  return [for (final p in all.where((p) => !counted.contains(p.id))) for (final b in batchesOf(p.id).where((b) => b.qty > 0)) (p: p, b: b)];
}

double zeroCost(Iterable<({Product p, BatchStock b})> zero) => zero.fold(0, (a, z) => a + z.b.qty * (z.b.cost != 0 ? z.b.cost : z.p.cost));

/// Post the count: stock becomes what was counted. [recounted]: big lines counted again first. Returns the summary
/// saved on the count, or null when it was already posted or cancelled (a second press, or another device).
Future<CountSummary?> postCount(RecordStore store, {required Rec count, required List<DiffRow> diffs, required CountSummary sum, List<({Product p, BatchStock b})> zero = const [],
    required PharmacySettings settings, required String user, String branchId = mainBranch, String? approvedBy, int recounted = 0}) {
  final lost = zeroCost(zero);
  final summary = CountSummary(counted: sum.counted, matched: sum.matched, short: sum.short, over: sum.over, shortValue: sum.shortValue + lost,
      overValue: sum.overValue, scope: sum.scope, zeroed: zero.length, netValue: sum.net - lost);
  return store.update((d) async {
    final cur = await store.get('stockCounts', '${count['id']}');
    if (cur == null || cur['status'] != 'open') return null;
    final ref = '${'${cur['number'] ?? ''}'.isEmpty ? cur['name'] : cur['number']}', by = {'approvedBy': ?approvedBy};
    for (final r in diffs) {
      var batchId = r.l.batchId != null && !r.l.batchId!.startsWith('lb-') ? r.l.batchId : null;
      if (r.l.batchId == null && r.l.found) {
        batchId = '${(await d.addBatch(productId: r.p.id, batch: r.l.batch, expiry: r.l.expiry, cost: r.l.cost != 0 ? r.l.cost : r.p.cost))['id']}';
      }
      d.move(productId: r.p.id, qty: r.diff, type: 'Stock count', ref: ref, note: '${cur['name']}', user: user, batchId: batchId, branchId: branchId, extra: by);
    }
    for (final z in zero) {
      d.move(productId: z.p.id, qty: -z.b.qty, type: 'Stock count', ref: ref, note: '${cur['name']} (not found)', user: user, batchId: z.b.legacy ? null : z.b.id, branchId: branchId, extra: by);
    }
    d.put('stockCounts', {...cur, 'status': 'posted', 'postedBy': user, 'postedAt': d.now, 'postedOn': today(), 'summary': summary.toJson(), ...by, if (recounted > 0) 'recounted': recounted});
    d.audit(user, 'Stock count posted', [
      '${cur['name']}: ${sum.counted} counted, ${sum.matched} matched, ${sum.short} short (${settings.money(summary.shortValue)}), ${sum.over} extra (${settings.money(sum.overValue)})',
      if (zero.isNotEmpty) ', ${zero.length} uncounted batches set to 0',
      if (recounted > 0) ', $recounted big lines recounted',
      if (approvedBy != null) ' · approved by $approvedBy',
    ].join(), branchId);
    return summary;
  });
}

/// Today's mini count at this branch, started once whichever device asks first. Returns its id, or null when nothing is
/// in stock to count.
Future<String?> startMini(RecordStore store, PharmacyData d, {required String user, DateTime? now}) async {
  final day = today(), id = miniId(d.branch, day), at = now ?? DateTime.now();
  if (await store.get('stockCounts', id) != null) return id;
  final sold = soldByBranch(await store.salesFrom(at.toUtc().subtract(const Duration(days: 30)).toIso8601String()), days: 30, now: at);
  double worth(Product p) => d.stock.batchesOf(p.id).fold(0, (a, b) => a + max(0, b.qty) * (b.cost != 0 ? b.cost : p.cost));
  final ids = pickMini([
    for (final p in d.products)
      if (d.stockOf(p.id) > 0) (id: p.id, name: p.name, stock: d.stockOf(p.id), sold: sold['${d.branch}|${p.id}'] ?? 0, value: worth(p)),
  ], counted: lastCounted(await store.rows('countItems'), d.branch), today: day, size: miniSize(d.settings.raw));
  if (ids.isEmpty) return null;
  final list = [for (final x in ids) d.byId[x]!]..sort(byShelf);
  await store.update((e) async {
    if (await store.get('stockCounts', id) != null) return; // another device started it a moment ago
    final number = await e.number('SC', branchId: d.branch);
    e.put('stockCounts', {
      'id': id, 'number': number, 'name': 'Mini count ${showDate(day)}', 'date': e.now, 'branchId': d.branch, 'scope': 'mini', 'scopeLabel': "Today's ${list.length} to check",
      'productIds': [for (final p in list) p.id], 'blind': true, 'status': 'open', 'startedBy': user, 'startedAt': e.now,
    });
    e.audit(user, 'Stock count started', 'Mini count (${list.length} items)', d.branch);
  });
  return id;
}
