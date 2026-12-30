// Stock controls (src/stockcontrol.ts, src/oversold.ts and the part of src/reassign.ts they use): what hand changes lost
// against the cost of what was sold, deliveries against sales, the reminders, and batches sold below zero. It only reads.
import 'js.dart';

const _main = 'main';
String _branch(Rec m) => '${m['branchId'] ?? ''}'.isEmpty ? _main : '${m['branchId']}';
String _date(Rec m) => '${m['date'] ?? ''}';
bool _here(Rec m, String? branch) => branch == null || _branch(m) == branch;

/// Why stock was changed by hand: the code is saved on the movement as `reason`
const stockReasons = {
  'damaged': 'Damaged or broken', 'expired': 'Expired', 'loss': 'Missing or stolen', 'count': 'Count correction',
  'entry': 'Typing mistake', 'sample': 'Sample or own use', 'found': 'Found on the shelf', 'other': 'Other',
};
const reassign = 'reassign';
String reasonLabel(String code) => code == reassign ? 'Sold from another batch' : stockReasons[code] ?? (code.isEmpty ? 'No reason given' : code);

/// The note saved with a hand change: the reason's words, then what was typed
String reasonNote(String code, String? note) => [if (code.isNotEmpty && code != 'other') reasonLabel(code), (note ?? '').trim()].where((x) => x.isNotEmpty).join(': ');

/// A reason is complete when one is picked, and "Other" says why
bool reasonReady(String code, String? note) => code.isNotEmpty && (code != 'other' || (note ?? '').trim().isNotEmpty);

const correctionTypes = {'Adjustment', 'Inventory edit', 'Stock count', 'Expired write-off'};
const _sold = {'Sale', 'Sale edit', 'Refund'}, _bought = {'Purchase', 'Purchase edit'};

/// % of the cost of sales; above it the dashboard shows the figure in red
const shrinkTarget = 2;

double _setting(Rec s, String k, double d) {
  final v = s[k];
  if (v == null || v == '' || !jsNumber(v).isFinite) return d;
  return jsNumber(v) < 0 ? 0 : jsNumber(v);
}

/// Defaults of Settings → Stock controls; 0 turns each one off
double lossLimit(Rec s) => _setting(s, 'stockLossLimit', 50000);
double lossDayLimit(Rec s) => _setting(s, 'stockLossDayLimit', 200000);
double deliveryGapDays(Rec s) => _setting(s, 'deliveryGapDays', 7);

/// Does a hand change that loses [lossValue] (at cost) need a manager? [approver]: the person has "Approve with my PIN"
bool needsApproval(double lossValue, Rec settings, {required bool approver}) => lossLimit(settings) > 0 && lossValue > lossLimit(settings) && !approver;

/// Value lost (0 or more) by planned changes
double lossOf(Iterable<({double qty, double cost})> changes) => changes.fold(0, (a, c) => a + (c.qty < 0 ? -c.qty : 0) * c.cost);

/// This many adjustments by one person within an hour look like a stock take
const burstAdjustments = 10;

typedef CostOf = double Function(Rec m);

/// The cost of one unit a movement moved: its batch's cost, else the medicine's
CostOf costLookup(Map<String, double> productCost, Map<String, double> batchCost) => (m) {
      final b = m['batchId'] == null ? 0.0 : batchCost['${m['batchId']}'] ?? 0;
      return b != 0 ? b : productCost['${m['productId']}'] ?? 0;
    };

String _swapKey(Rec m) => '${m['ref']}|${m['productId']}|${_branch(m)}';

/// References whose "sold from another batch" movements cancel out: nothing lost
Set<String> balancedReassigns(Iterable<Rec> movements) {
  final sum = <String, double>{};
  for (final m in movements) {
    if (m['reason'] == reassign && '${m['ref'] ?? ''}'.isNotEmpty) sum[_swapKey(m)] = (sum[_swapKey(m)] ?? 0) + num0(m['qty']);
  }
  return {for (final e in sum.entries) if (e.value.abs() < 1e-9) e.key};
}

class Shrinkage {
  double lost = 0, found = 0, sold = 0;
  final byType = <String, double>{}, byReason = <String, double>{}, byPerson = <String, double>{};
  double get net => lost - found;
  double? get pct => sold > 0 ? jsRound((net / sold) * 1000) / 10 : null;
}

/// What hand changes lost from [from] on (up to, not including, [to]; ISO text), against the cost of what was sold
Shrinkage shrinkage(Iterable<Rec> movements, {String from = '', String to = '\uffff', required CostOf costOf, String? branch}) {
  final out = Shrinkage(), swaps = balancedReassigns(movements);
  void add(Map<String, double> m, String k, double v) => m[k] = (m[k] ?? 0) + v;
  for (final m in movements) {
    final d = _date(m), type = '${m['type']}', reason = '${m['reason'] ?? ''}';
    if (d.compareTo(from) < 0 || d.compareTo(to) >= 0 || !_here(m, branch)) continue;
    if (reason == reassign && swaps.contains(_swapKey(m))) continue;
    final v = num0(m['qty']) * costOf(m);
    if (correctionTypes.contains(type)) {
      v < 0 ? out.lost -= v : out.found += v;
      add(out.byType, type, v);
      add(out.byReason, type == 'Expired write-off' ? 'expired' : type == 'Stock count' ? 'count' : reason.isEmpty ? 'none' : reason, v);
      add(out.byPerson, '${m['user'] ?? ''}'.isEmpty ? '—' : '${m['user']}', v);
    } else if (_sold.contains(type)) {
      out.sold -= v;
    }
  }
  return out;
}

DateTime? _utcDay(String iso) => iso.length < 10 ? null : DateTime.tryParse('${iso.substring(0, 10)}T00:00:00Z');
String _iso(DateTime d) => d.toIso8601String().substring(0, 10);

/// Monday of the week of an ISO date
String weekStart(String iso) {
  final d = _utcDay(iso);
  return d == null ? '' : _iso(DateTime.utc(d.year, d.month, d.day - (d.weekday - 1)));
}

/// Deliveries against the cost of sales, week by week, oldest first
List<({String week, double bought, double sold})> weeklyBuySell(Iterable<Rec> movements, {required CostOf costOf, required String today, int weeks = 8, String? branch}) {
  final last = _utcDay(weekStart(today))!;
  final keys = [for (var i = weeks - 1; i >= 0; i--) _iso(DateTime.utc(last.year, last.month, last.day - 7 * i))];
  final bought = {for (final k in keys) k: 0.0}, sold = {for (final k in keys) k: 0.0};
  for (final m in movements) {
    if (!_here(m, branch)) continue;
    final buy = _bought.contains(m['type']);
    if (!buy && !_sold.contains(m['type'])) continue;
    final w = weekStart(_date(m));
    if (!bought.containsKey(w)) continue;
    final v = num0(m['qty']) * costOf(m);
    buy ? bought[w] = bought[w]! + v : sold[w] = sold[w]! - v;
  }
  return [for (final k in keys) (week: k, bought: jsRound(bought[k]!), sold: jsRound(sold[k]!))];
}

typedef DeliveryGap = ({int days, String since, int sales, bool never});

/// Selling with no delivery recorded for [minDays] or more. From three facts the database gives: the branch's last
/// delivery ([lastIn], '' when none), its first movement ([first]), and how many sold lines came after that moment.
DeliveryGap? deliveryGapOf({required String lastIn, required String first, required int sales, required String today, double minDays = 7}) {
  final since = lastIn.isNotEmpty ? lastIn : first, a = _utcDay(since), b = _utcDay(today);
  if (!(minDays > 0) || a == null || b == null) return null;
  final days = b.difference(a).inDays;
  return days >= minDays && sales > 0 ? (days: days, since: since.substring(0, 10), sales: sales, never: lastIn.isEmpty) : null;
}

/// The same from a list of movements
DeliveryGap? deliveryGap(Iterable<Rec> movements, {required String today, String? branch, double minDays = 7}) {
  var lastIn = '', first = '', sales = 0;
  for (final m in movements) {
    if (!_here(m, branch)) continue;
    final d = _date(m);
    if (first.isEmpty || d.compareTo(first) < 0) first = d;
    if (m['type'] == 'Purchase' && num0(m['qty']) > 0 && d.compareTo(lastIn) > 0) lastIn = d;
  }
  final since = lastIn.isNotEmpty ? lastIn : first;
  for (final m in movements) {
    if (_here(m, branch) && m['type'] == 'Sale' && _date(m).compareTo(since) > 0) sales++;
  }
  return deliveryGapOf(lastIn: lastIn, first: first, sales: sales, today: today, minDays: minDays);
}

/// How many adjustments this person made in the last [minutes] (a stock take typed as adjustments)
int adjustmentBurst(Iterable<Rec> movements, String user, String nowIso, {int minutes = 60}) {
  final from = DateTime.parse(nowIso).toUtc().subtract(Duration(minutes: minutes)).toIso8601String();
  return movements.where((m) => m['type'] == 'Adjustment' && m['user'] == user && _date(m).compareTo(from) >= 0).length;
}

/// The weekly order (Settings → Stock controls → order day, 0 = Sunday … 6 = Saturday): the order day's date from that
/// day until an order is drafted, else null
String? orderDue(Rec settings, String today, Iterable<Rec> orders) {
  final v = settings['orderDay'];
  if (v == null || v == '' || !(jsNumber(v) >= 0 && jsNumber(v) <= 6)) return null;
  final t = _utcDay(today)!;
  final since = _iso(DateTime.utc(t.year, t.month, t.day - (t.weekday % 7 - jsNumber(v).toInt() + 7) % 7));
  String at(Rec o) => '${o['date'] ?? ''}'.isNotEmpty ? '${o['date']}' : '${o['createdAt'] ?? ''}';
  return orders.any((o) => (at(o).length > 10 ? at(o).substring(0, 10) : at(o)).compareTo(since) >= 0) ? null : since;
}

typedef SoldLine = ({String ref, String user, String date, double qty});
typedef Oversold = ({String productId, String? batchId, double balance, String at, List<SoldLine> sales});
String batchKeyOf(Rec m) => '${m['batchId'] ?? ''}'.isEmpty ? 'lb-${m['productId']}' : '${m['batchId']}';

/// Batches below zero now that went below zero through a sale on or after [since]; [balance] gives a batch key's stock
/// today. Most short first, each with the sales that took it there.
List<Oversold> oversold(Iterable<Rec> movements, {String branch = _main, String since = '', required double Function(String key) balance}) {
  final byKey = <String, List<Rec>>{};
  for (final m in movements) {
    if (_branch(m) == branch && balance(batchKeyOf(m)) < -1e-9) (byKey[batchKeyOf(m)] ??= []).add(m);
  }
  final out = <Oversold>[];
  for (final e in byKey.entries) {
    // by date, keeping the stored order of equal dates (Dart's own sort may not)
    final list = [for (final (i, m) in e.value.indexed) (i, m)]..sort((a, b) => switch (_date(a.$2).compareTo(_date(b.$2))) { 0 => a.$1 - b.$1, final c => c });
    var bal = balance(e.key), cross = -1;
    for (var i = list.length - 1; i >= 0; i--) {
      final before = bal - num0(list[i].$2['qty']);
      if (before >= -1e-9) {
        cross = i;
        break;
      }
      bal = before;
    }
    if (cross < 0) continue;
    final m = list[cross].$2;
    if (m['type'] != 'Sale' || _date(m).compareTo(since) < 0) continue;
    bool isSale((int, Rec) x) => x.$2['type'] == 'Sale';
    final sales = [...[...list.take(cross).where(isSale)].reversed.take(1), ...list.skip(cross).where(isSale)].take(6);
    out.add((
      productId: '${m['productId']}', batchId: '${m['batchId'] ?? ''}'.isEmpty ? null : '${m['batchId']}', balance: balance(e.key), at: _date(m),
      sales: [for (final (_, x) in sales) (ref: '${x['ref'] ?? ''}', user: '${x['user'] ?? ''}', date: _date(x), qty: 0 - num0(x['qty']))],
    ));
  }
  final order = [for (final (i, o) in out.indexed) (i, o)]..sort((a, b) => switch (a.$2.balance.compareTo(b.$2.balance)) { 0 => a.$1 - b.$1, final c => c });
  return [for (final (_, o) in order) o];
}

/// One line for a person: "Jane (S-12) and Tom (S-40)"
String soldByText(List<SoldLine> sales) {
  final parts = [for (final s in sales) '${s.user.isEmpty ? 'someone' : s.user}${s.ref.isEmpty ? '' : ' (${s.ref})'}'];
  return parts.length <= 1 ? parts.join() : '${parts.take(parts.length - 1).join(', ')} and ${parts.last}';
}
