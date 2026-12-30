// What a day looks like on the dashboard (src/proinsight.ts staffBoard, momoCheck, whoIsIn; src/morning.ts; src/deskon.ts
// soldBy): sales by staff, Mobile Money to match, who is in, and the habits not kept yet today.
import 'dates.dart';
import 'js.dart';

String _branch(Rec r) => '${r['branchId'] ?? ''}'.isEmpty ? 'main' : '${r['branchId']}';
bool _set(Object? v) => v != null && v != '' && v != false;

/// Who sold it: the dispenser who sent it to the cashier, else whoever rang it up
String soldBy(Rec s) {
  final by = '${(s['desk'] as Map?)?['by'] ?? ''}';
  return by.isNotEmpty ? by : '${s['cashier'] ?? ''}';
}

typedef StaffRow = ({String name, double total, int n, double share, bool leader});

/// Sales by staff for one day (refunds left out), best first, each with its share of the leader's total
List<StaffRow> staffBoard(Iterable<Rec> sales, String day, {String? branch}) {
  final m = <String, (double, int)>{};
  for (final s in sales) {
    if (s['status'] == 'refunded' || _set(s['returnOf']) || dayOf('${s['date'] ?? ''}') != day || (branch != null && _branch(s) != branch)) continue;
    final who = soldBy(s).isEmpty ? 'Unknown' : soldBy(s);
    final (t, n) = m[who] ?? (0.0, 0);
    m[who] = (t + num0(s['total']), n + 1);
  }
  final rows = [for (final (i, e) in m.entries.indexed) (i, e)]..sort((a, b) => a.$2.value.$1 == b.$2.value.$1 ? a.$1 - b.$1 : b.$2.value.$1.compareTo(a.$2.value.$1));
  final top = rows.isEmpty ? 0.0 : rows.first.$2.value.$1;
  return [for (final (i, (_, e)) in rows.indexed) (name: e.key, total: e.value.$1, n: e.value.$2, share: top != 0 ? e.value.$1 / top : 0, leader: i == 0 && top > 0)];
}

final _momo = RegExp('momo|mobile|airtel', caseSensitive: false);
bool isMomo(Rec s) => _set(s['momo']) || [for (final p in (s['payments'] as List?) ?? const []) p as Map].any((p) => p['type'] == 'momo' || _momo.hasMatch('${p['method'] ?? ''}')) || _momo.hasMatch('${s['payment'] ?? ''}');

typedef MomoCheck = ({int n, double total, int confirmed, int typed, int noRef, List<Rec> toCheck});

/// The day's Mobile Money sales, sorted for matching against the network's statement
MomoCheck momoCheck(Iterable<Rec> sales, String day) {
  final list = [for (final s in sales) if (s['status'] != 'refunded' && dayOf('${s['date'] ?? ''}') == day && isMomo(s)) s];
  bool ok(Rec s) => _set((s['momo'] as Map?)?['confirmed']);
  bool ref(Rec s) => _set((s['momo'] as Map?)?['txid']);
  final typed = [for (final s in list) if (!ok(s) && ref(s)) s], none = [for (final s in list) if (!ref(s)) s];
  return (n: list.length, total: list.fold(0, (a, s) => a + num0(s['total'])), confirmed: list.where(ok).length, typed: typed.length, noRef: none.length, toCheck: [...typed, ...none]);
}

typedef StaffIn = ({String name, String since, bool isIn, String? left});

/// Who opened a shift today: still in, or gone home
List<StaffIn> whoIsIn(Iterable<Rec> shifts, String day, {String? branch}) {
  final mine = [for (final s in shifts) if (dayOf('${s['openedAt'] ?? ''}') == day && (branch == null || _branch(s) == branch)) s];
  final list = [for (final (i, s) in mine.indexed) (i, s)]..sort((a, b) => switch ('${a.$2['openedAt']}'.compareTo('${b.$2['openedAt']}')) { 0 => a.$1 - b.$1, final c => c });
  final seen = <String, StaffIn>{};
  for (final (_, s) in list) {
    final name = '${s['user'] ?? ''}'.isEmpty ? '?' : '${s['user']}', left = _set(s['closedAt']) ? '${s['closedAt']}' : null;
    seen[name] = (name: name, since: '${s['openedAt']}', isIn: left == null, left: left);
  }
  final out = [for (final (i, x) in seen.values.indexed) (i, x)]
    ..sort((a, b) => a.$2.isIn != b.$2.isIn ? (a.$2.isIn ? -1 : 1) : switch (a.$2.since.compareTo(b.$2.since)) { 0 => a.$1 - b.$1, final c => c });
  return [for (final (_, x) in out) x];
}

/// No fridge or room reading today, for a branch that has logged readings before
bool tempsMissing(Iterable<Rec> logs, String branch, String day) {
  final mine = logs.where((r) => _branch(r) == branch);
  return mine.isNotEmpty && !mine.any((r) => dayOf('${r['at'] ?? ''}') == day);
}

/// Yesterday had sales but is not closed, for a branch that closes its days
bool yesterdayOpen(Iterable<Rec> closes, Iterable<Rec> sales, String branch, String yesterday) {
  final mine = closes.where((c) => _branch(c) == branch);
  if (mine.isEmpty || mine.any((c) => (c['day'] == yesterday || c['day'] == yesterday.substring(0, 7)) && c['open'] == false)) return false;
  return sales.any((s) => _branch(s) == branch && s['status'] != 'refunded' && dayOf('${s['date'] ?? ''}') == yesterday);
}
