// How a sale was paid, ported from src/tenders.ts. One way: `payment` and `paid`. Several ways: `payment: 'Split'` and
// `payments`: [{ method, type, amount, bankId }]; a credit part is owed, so it takes no money. A return (returns.dart)
// has negative amounts, and the same helpers give its tenders as money going back.
import 'dart:math' as math;

import 'js.dart';

typedef Tender = ({String method, String type, double amount, Object? bankId});

const split = 'Split';
bool _credit(Object? name) => '${name ?? ''}'.toLowerCase() == 'credit';
bool _cash(Object? name) => '${name ?? ''}'.toLowerCase() == 'cash';
String _name(Object? v) => truthy(v) ? '$v' : 'Other';

bool isSplit(Rec? s) => s?['payments'] is List && (s!['payments'] as List).isNotEmpty;

/// A return of part of a sale.
bool isReturn(Rec? s) => truthy(s?['returnOf']);

/// The money taken, per tender. Credit parts are left out; a credit sale's "paid now" is taken in cash.
List<Tender> tendersOf(Rec? s) {
  if (s == null) return [];
  if (isSplit(s)) {
    return [
      for (final p in recs(s['payments']))
        if (p['type'] != 'credit' && num0(p['amount']) != 0)
          (method: _name(p['method']), type: truthy(p['type']) ? '${p['type']}' : (_cash(p['method']) ? 'cash' : 'other'), amount: num0(p['amount']), bankId: p['bankId'] ?? s['bankId']),
    ];
  }
  final paid = num0(s['paid'] ?? s['total']);
  if (paid == 0) return [];
  final method = truthy(s['payment']) ? '${s['payment']}' : 'Cash', credit = _credit(method);
  return [(method: credit ? 'Cash' : method, type: credit || _cash(method) ? 'cash' : 'other', amount: paid, bankId: s['bankId'])];
}

/// Cash taken into the drawer by this sale (negative for a return paid back in cash).
double cashOf(Rec? s) => tendersOf(s).where((t) => t.type == 'cash').fold(0.0, (a, t) => a + t.amount);

/// The money taken per method.
Map<String, double> byMethod(Iterable<Rec?> sales) {
  final m = <String, double>{};
  for (final s in sales) {
    for (final t in tendersOf(s)) {
      m[t.method] = (m[t.method] ?? 0) + t.amount;
    }
  }
  return m;
}

/// The sale's TOTAL shared out by method, for reports: credit included, and the insurer's share under its name.
Map<String, double> totalByMethod(Rec? s) {
  if (!isSplit(s)) return {truthy(s?['payment']) ? '${s!['payment']}' : 'Cash': num0(s?['total'])};
  final out = <String, double>{}, parts = recs(s!['payments']);
  for (final p in parts) {
    out[_name(p['method'])] = (out[_name(p['method'])] ?? 0) + num0(p['amount']);
  }
  final rest = num0(s['total']) - parts.fold(0.0, (a, p) => a + num0(p['amount']));
  if (rest.abs() > 0.005) {
    final insurer = rec(s['insurance'])['insurer'], k = truthy(insurer) ? '$insurer' : 'Insurance';
    out[k] = (out[k] ?? 0) + rest;
  }
  return out;
}

/// "Cash + Card" for a split sale, else its method.
String payLabel(Rec? s) => isSplit(s) ? {for (final p in recs(s!['payments'])) '${p['method']}'}.join(' + ') : (truthy(s?['payment']) ? '${s!['payment']}' : '');

/// Does this sale use this method? A split sale is found under each of its methods.
bool paidWith(Rec? s, String method) => isSplit(s) ? recs(s!['payments']).any((p) => p['method'] == method) : s?['payment'] == method;

/// A checked split payment: [error] says why it can't be taken.
typedef Settled = ({String? error, List<Rec> payments, double paid, double tendered, double change, double credit});

/// The parts of a split payment at the till, checked against what the client pays now ([due]). Only cash can be more than
/// is due (the change comes from it, the last cash part first); every other part is taken exactly.
Settled settleSplit(List<Rec> parts, num due, {int decimals = 0, String Function(num) fmt = jsText}) {
  final f = math.pow(10, math.max(0, decimals)).toDouble();
  double r(Object? x) => jsRound(num0(x) * f) / f;
  Settled fail(String error) => (error: error, payments: const [], paid: 0, tendered: 0, change: 0, credit: 0);
  double sum(Iterable<Rec> l) => l.fold(0.0, (a, p) => a + num0(p['amount']));
  final list = [for (final p in parts) if (r(p['amount']) != 0) {...p, 'amount': r(p['amount'])}];
  if (list.any((p) => num0(p['amount']) < 0)) return fail('A part of the payment is less than 0');
  if (list.length < 2) return fail('Enter at least two parts, or choose one payment method');
  final given = r(sum(list)), cashGiven = r(sum(list.where((p) => p['type'] == 'cash'))), target = r(due);
  if (given < target - 0.5 / f) return fail('${fmt(tidy(r(target - given)))} still to pay');
  final change = r(given - target);
  if (change > 0 && change > cashGiven + 1e-9) return fail('Only cash can be more than what is due (the change comes from it)');
  var left = change;
  for (final p in list.reversed) {
    if (p['type'] != 'cash' || !(left > 0)) continue;
    final off = math.min(left, num0(p['amount']));
    left = r(left - off);
    p['amount'] = r(num0(p['amount']) - off);
  }
  final payments = <Rec>[
    for (final p in list)
      if (num0(p['amount']) > 0)
        {
          'method': p['method'], 'type': truthy(p['type']) ? p['type'] : 'other', 'amount': tidy(num0(p['amount'])),
          if (p['type'] != 'credit' && p['bankId'] != null) 'bankId': p['bankId'],
          if (truthy(p['ref'])) 'ref': firstOf(p['ref'], 60),
        },
  ];
  final credit = r(sum(payments.where((p) => p['type'] == 'credit'))), paid = r(target - credit);
  return (error: null, payments: payments, paid: paid, tendered: r(paid + change), change: change, credit: credit);
}
