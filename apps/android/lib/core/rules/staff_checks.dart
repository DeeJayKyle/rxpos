// Refunds, discounts and removed items by person, ported from src/staffchecks.ts: each one under whoever did it. Not an
// accusation: the figures are for a manager to look at.
import 'js.dart';

typedef StaffCheck = ({String id, String date, String who, String what, String receipt, double amount, String why, String ok});

class StaffChecks {
  StaffChecks(this.name, this.sold);
  final String name;
  final double sold;
  int refunds = 0, discounts = 0, removed = 0;
  double refundValue = 0, discountValue = 0, removedValue = 0;
  double get given => refundValue + discountValue + removedValue;
  double? get share => sold > 0 ? given / sold : null;
}

String _or(Object? a, [Object? b = '']) => '${truthy(a) ? a : b ?? ''}';
double _d(Object? v) => num0(v).toDouble();

final _line = RegExp(r'(?:^|, )(-?[\d.]+)× (.*?) @ [\d.]+(?=, -?[\d.]+× |$)');

/// The lines of a sale kept with an edit ("2× Panadol 500mg @ 500, 1× …"): name → units
Map<String, double> _linesOf(Object? text) {
  final m = <String, double>{};
  for (final x in _line.allMatches(_or(text))) {
    m[x[2]!] = (m[x[2]!] ?? 0) + _d(x[1]);
  }
  return m;
}

/// What an edit took off a sale: the medicines gone or fewer, in words, and by how much the total fell
({double amount, String text})? removedBy(Rec edit) {
  if (edit['before'] is! Map || edit['after'] is! Map) return null;
  final b = rec(edit['before']), a = rec(edit['after']), left = _linesOf(a['items']);
  final gone = [
    for (final e in _linesOf(b['items']).entries)
      if (e.value - (left[e.key] ?? 0) > 0) '${e.key} ×${jsText(e.value - (left[e.key] ?? 0))}',
  ];
  final fell = _d(b['total']) - _d(a['total']);
  return gone.isEmpty ? null : (amount: fell > 0 ? fell : 0, text: gone.join(', '));
}

/// [sales]: every sale the pharmacy holds; [inPeriod] (an ISO date) and [here] (a sale) choose. The newest first; the
/// person who gave most first.
({List<StaffCheck> list, List<StaffChecks> people}) staffChecks(Iterable<Rec> sales, bool Function(Object? iso) inPeriod, [bool Function(Rec s)? here]) {
  final list = <StaffCheck>[], sold = <String, double>{};
  for (final s in sales) {
    if (here != null && !here(s)) continue;
    final id = '${s['id']}', seller = _or(s['cashier'], 'Unknown'), receipt = _or(s['number']);
    String names() => recs(s['items']).map((i) => '${i['name'] ?? ''}').join(', ');
    if (truthy(s['returnOf'])) {
      if (inPeriod(s['date'])) {
        list.add((id: id, date: '${s['date']}', who: seller, what: 'Return', receipt: receipt, amount: -_d(s['total']), why: _or(s['refundReason'], names()), ok: _or(s['refundApprovedBy'])));
      }
      continue;
    }
    if (inPeriod(s['date'])) {
      sold[seller] = (sold[seller] ?? 0) + _d(s['total']);
      if (_d(s['discount']) > 0) list.add((id: '$id:d', date: '${s['date']}', who: seller, what: 'Discount', receipt: receipt, amount: _d(s['discount']), why: names(), ok: ''));
    }
    final refunded = truthy(s['refundedAt']) ? s['refundedAt'] : s['date'];
    if (s['status'] == 'refunded' && inPeriod(refunded)) {
      list.add((id: '$id:r', date: '$refunded', who: _or(s['refundedBy'], seller), what: 'Refund', receipt: receipt, amount: _d(s['total']), why: _or(s['refundReason']), ok: _or(s['refundApprovedBy'])));
    }
    for (final (n, e) in recs(s['edits']).indexed) {
      if (!inPeriod(e['at'])) continue;
      final r = removedBy(e);
      if (r != null) {
        list.add((id: '$id:e$n', date: '${e['at']}', who: _or(e['by'], seller), what: 'Removed', receipt: receipt, amount: r.amount, why: [r.text, if (truthy(e['reason'])) '${e['reason']}'].join(' · '), ok: ''));
      }
    }
  }
  final sorted = _stable(list, (a, b) => b.date.compareTo(a.date));
  final by = {for (final e in sold.entries) e.key: StaffChecks(e.key, e.value)};
  for (final c in sorted) {
    final r = by[c.who] ??= StaffChecks(c.who, 0);
    if (c.what == 'Discount') {
      r.discounts++;
      r.discountValue += c.amount;
    } else if (c.what == 'Removed') {
      r.removed++;
      r.removedValue += c.amount;
    } else {
      r.refunds++;
      r.refundValue += c.amount;
    }
  }
  return (list: sorted, people: _stable(by.values, (a, b) => a.given == b.given ? b.sold.compareTo(a.sold) : b.given.compareTo(a.given)));
}

/// As JavaScript sorts: equal ones keep their order
List<T> _stable<T>(Iterable<T> xs, int Function(T a, T b) by) => [
      for (final (_, x) in xs.indexed.toList()
        ..sort((a, b) {
          final c = by(a.$2, b.$2);
          return c != 0 ? c : a.$1.compareTo(b.$1);
        })) x,
    ];
