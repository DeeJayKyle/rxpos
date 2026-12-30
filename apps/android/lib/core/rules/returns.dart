// Returning part of a sale, ported from src/returns.ts. A return is a record of its own in `sales` (a credit note):
// `returnOf`, the lines given back with NEGATIVE quantities, and negative money. The sale itself is never changed.
//  - a line sold in packs is returned in whole packs, a kit in whole kits;
//  - stock goes back to the batches the line was taken from, the last batch first, never more than each gave;
//  - money is worked out on everything returned so far, so returning the rest later brings the sale to exactly zero:
//    the insurer's share comes off its bill, the client's share first cancels what they still owe on the sale, and only
//    the rest is paid back, the way the sale was paid.
import 'dart:math' as math;

import 'js.dart';
import 'loyalty.dart' show rewardOf;
import 'money.dart';
import 'tax.dart';
import 'tenders.dart';

const _tiny = 1e-9;

/// The returns made of [sale], from a list of sale records.
List<Rec> returnsOf(Rec sale, Iterable<Rec> sales) => [for (final s in sales) if (truthy(s['returnOf']) && s['returnOf'] == sale['id'] && !truthy(s['deleted'])) s];

/// What has been given back of each line so far (positive).
Map<int, double> returnedByLine(Iterable<Rec> returns) {
  final m = <int, double>{};
  for (final r in returns) {
    for (final i in recs(r['items'])) {
      if (wholeOf(i['line']) case final line?) m[line] = (m[line] ?? 0) - num0(i['qty']);
    }
  }
  return m;
}

/// The step a line is returned in: its pack size (whole packs), else 1.
double lineStep(Rec item) => num0(rec(item['pack'])['size']) > 1 ? num0(rec(item['pack'])['size']) : 1;

typedef OpenLine = ({int line, Rec item, double sold, double returned, double left, double step});

/// The lines that can still be returned.
List<OpenLine> returnable(Rec sale, Iterable<Rec> returns) {
  final done = returnedByLine(returns);
  return [
    for (final (line, item) in recs(sale['items']).indexed)
      if (num0(item['qty']) - (done[line] ?? 0) > _tiny)
        (line: line, item: item, sold: num0(item['qty']), returned: done[line] ?? 0, left: num0(item['qty']) - (done[line] ?? 0), step: lineStep(item)),
  ];
}

/// Has everything been returned (by returns, or the whole sale refunded)?
bool fullyReturned(Rec sale, List<Rec> returns) => sale['status'] == 'refunded' || (returns.isNotEmpty && returnable(sale, returns).isEmpty);

typedef _Source = ({Object? batchId, Object? batch, Object? expiry, double left});

/// The batches a line took stock from, less what earlier returns already put back ([back] is used up).
List<_Source> _sources(Object? allocs, String productId, Map<String, double> back) {
  final list = recs(allocs);
  return [
    for (final a in list.isEmpty ? const [<String, Object?>{'batchId': null, 'qty': 0}] : list)
      () {
        final key = '$productId|${a['batchId'] ?? ''}', gave = num0(a['qty']), b = math.min(gave, back[key] ?? 0.0);
        back[key] = (back[key] ?? 0) - b;
        return (batchId: a['batchId'], batch: a['batch'], expiry: a['expiry'], left: gave - b);
      }(),
  ];
}

/// Takes [qty] from the sources, the last batch first, as the return line's negative allocations.
List<Rec> _giveBack(List<_Source> list, double qty) {
  final out = <Rec>[];
  var need = qty;
  for (final s in list.reversed) {
    if (need <= _tiny) break;
    final q = math.min(need, s.left);
    if (q > _tiny) {
      out.add({'batchId': s.batchId, if (truthy(s.batch)) 'batch': s.batch, if (truthy(s.expiry)) 'expiry': s.expiry, 'qty': -q});
      need -= q;
    }
  }
  // a line with no batch record (stock from before batches): back as plain stock
  if (need > _tiny) out.add({'batchId': list.lastOrNull?.batchId, 'qty': -need});
  return out;
}

/// What earlier returns put back per product|batch, for one line (and, for a kit, per component).
Map<String, double> _backByBatch(Iterable<Rec> returns, int line) {
  final m = <String, double>{};
  void add(String productId, Object? allocs) {
    for (final a in recs(allocs)) {
      final k = '$productId|${a['batchId'] ?? ''}';
      m[k] = (m[k] ?? 0) - num0(a['qty']);
    }
  }

  for (final r in returns) {
    for (final i in recs(r['items'])) {
      if (wholeOf(i['line']) != line) continue;
      final parts = rec(i['kit'])['components'];
      if (parts is List) {
        for (final c in recs(parts)) {
          add('${c['id']}', c['alloc']);
        }
      } else {
        add('${i['id']}', i['alloc']);
      }
    }
  }
  return m;
}

/// What a return is worth, in POSITIVE amounts; [returnRecord] makes the stored, negative record. [full]: nothing is left
/// to return after it.
class ReturnPlan {
  const ReturnPlan({required this.full, required this.items, required this.subtotal, required this.discount, required this.tax, required this.total, required this.insurer, required this.unpaid, required this.back, required this.tenders, this.taxRate, this.taxBreakdown});
  final bool full;
  final List<Rec> items;
  final double subtotal, discount, tax, total, insurer, unpaid, back;
  final List<Tender> tenders;
  final double? taxRate;
  final List<Rec>? taxBreakdown;
}

typedef _Vat = Map<String, ({double net, double tax})>;
typedef _Sums = ({double sub, double disc, double tax, double total, double ins, double unpaid, double back, List<double> by, _Vat? vat});

/// Plans a return of [picks] (quantities in stock units, a multiple of the line's step) after the [returns] already made.
({String? error, ReturnPlan? plan}) planReturn(Rec sale, List<Rec> returns, List<({int line, num qty})> picks, [int decimals = 0]) {
  double r(num x) => round(x, decimals);
  ({String? error, ReturnPlan? plan}) fail(String error) => (error: error, plan: null);
  final items = recs(sale['items']);
  final open = {for (final x in returnable(sale, returns)) x.line: x};
  final want = <int, double>{};
  for (final p in picks) {
    final q = p.qty.toDouble();
    if (q == 0 || q.isNaN) continue;
    final x = open[p.line];
    if (x == null) return fail('That line has nothing left to return');
    if (q < 0) return fail('A quantity to return is less than 0');
    if (q > x.left + _tiny) return fail('${x.item['name']}: only ${jsText(x.left)} left to return');
    if ((q / x.step - jsRound(q / x.step)).abs() > 1e-6) {
      final name = rec(x.item['pack'])['name'];
      return fail('${x.item['name']} was sold by the ${(truthy(name) ? '$name' : 'pack').toLowerCase()} of ${jsText(x.step)}: return whole ones');
    }
    want[p.line] = (want[p.line] ?? 0) + q;
  }
  if (want.isEmpty) return fail('Choose what is returned');
  if (sale['status'] == 'refunded') return fail('This sale was already refunded');

  // the share of the sale returned so far (before) and with this return (after), by line value
  final done = returnedByLine(returns);
  double qBefore(int n) => done[n] ?? 0;
  double qAfter(int n) => (done[n] ?? 0) + (want[n] ?? 0);
  double part(int n, double Function(int) qtyOf) => num0(items[n]['qty']) != 0 ? math.min(1, qtyOf(n) / num0(items[n]['qty'])) : 0;
  double value(double Function(int) qtyOf) {
    var a = 0.0;
    for (final (n, i) in items.indexed) {
      if (num0(i['qty']) != 0) a += (num0(i['price']) * num0(i['qty']) - num0(i['discount'])) * part(n, qtyOf);
    }
    return a;
  }

  final full = items.indexed.every((x) => qAfter(x.$1) >= num0(x.$2['qty']) - _tiny);
  // loyalty points and a voucher came off like a discount: a return gives back its share net of them
  final subtotal = num0(sale['subtotal']), discount = num0(sale['discount']) + rewardOf(sale), tax = num0(sale['tax']), total = num0(sale['total']);
  final share = truthy(sale['insurance']) ? math.max(0.0, num0(rec(sale['insurance'])['share'])) : 0.0;
  final paid = num0(sale['paid'] ?? sale['total']), owed = math.max(0.0, total - paid - share);
  final tenders = tendersOf(sale);
  // VAT per item: each returned line gives back its own VAT, by category
  final saleRows = recs(sale['taxBreakdown']), perItem = saleRows.isNotEmpty;
  final vatLines = perItem ? saleTax(items, discount: discount, standardRate: sale['taxRate'], decimals: decimals).lines : null;
  _Vat vatAt(double Function(int) qtyOf) {
    final rows = <String, ({double net, double tax})>{};
    for (var n = 0; n < items.length; n++) {
      final f = part(n, qtyOf), l = vatLines![n], row = rows[l.taxCategory] ?? (net: 0.0, tax: 0.0);
      rows[l.taxCategory] = (net: r(row.net + r(l.taxable * f)), tax: r(row.tax + r(l.tax * f)));
    }
    return rows;
  }

  // the figures of everything returned up to a line value v (all of the sale once everything is back)
  _Sums sums(double v, bool all, double Function(int) qtyOf) {
    if (all) {
      return (sub: subtotal, disc: discount, tax: tax, total: total, ins: share, unpaid: owed, back: paid, by: [for (final t in tenders) t.amount],
          vat: perItem ? {for (final x in saleRows) '${x['category']}': (net: num0(x['net']), tax: num0(x['tax']))} : null);
    }
    final f = subtotal > 0 ? v / subtotal : 0.0, vat = perItem ? vatAt(qtyOf) : null;
    final sub = r(v), disc = r(discount * f), tx = vat != null ? r(vat.values.fold(0.0, (a, x) => a + x.tax)) : r(tax * f), tot = r(sub - disc + tx);
    final ins = total > 0 ? math.min(share, r(share * (tot / total))) : 0.0;
    final client = math.max(0.0, tot - ins), unpaid = math.min(owed, client), back = r(client - unpaid);
    // paid back the way it was paid, in proportion; the last tender takes the rounding
    final by = [for (final t in tenders) paid != 0 ? r((t.amount * back) / paid) : 0.0];
    if (by.isNotEmpty) by[by.length - 1] = r(back - by.take(by.length - 1).fold(0.0, (a, x) => a + x));
    return (sub: sub, disc: disc, tax: tx, total: tot, ins: ins, unpaid: unpaid, back: back, by: by, vat: vat);
  }

  final a = sums(value(qBefore), false, qBefore), b = sums(value(qAfter), full, qAfter);

  // the lines, with the batches their stock goes back to
  final out = <Rec>[];
  for (final MapEntry(key: line, value: q) in want.entries) {
    final item = items[line], sold = num0(item['qty']), back = _backByBatch(returns, line);
    final base = <String, Object?>{...item, 'line': line, 'qty': -q}..remove('alloc');
    if (perItem) base['tax'] = -r(vatLines![line].tax * (sold != 0 ? q / sold : 0));
    if (truthy(item['pack'])) base['pack'] = {...rec(item['pack']), 'count': -(q / num0(rec(item['pack'])['size']))};
    final parts = rec(item['kit'])['components'];
    if (parts is List) {
      base['kit'] = {
        ...rec(item['kit']),
        'components': [
          for (final c in recs(parts))
            () {
              final per = num0(c['per']) != 0 ? num0(c['per']) : (sold != 0 ? num0(c['qty']) / sold : 0.0), cq = per * q;
              return <String, Object?>{...c, 'qty': -cq, 'alloc': _giveBack(_sources(c['alloc'], '${c['id']}', back), cq)};
            }(),
        ],
      };
      base['alloc'] = <Rec>[];
    } else {
      base['alloc'] = _giveBack(_sources(item['alloc'], '${item['id']}', back), q);
    }
    out.add(base);
  }
  out.sort((x, y) => (x['line']! as int).compareTo(y['line']! as int));
  return (
    error: null,
    plan: ReturnPlan(
      full: full, items: out,
      subtotal: r(b.sub - a.sub), discount: r(b.disc - a.disc), tax: r(b.tax - a.tax), total: r(b.total - a.total), insurer: r(b.ins - a.ins), unpaid: r(b.unpaid - a.unpaid), back: r(b.back - a.back),
      tenders: [
        for (final (i, t) in tenders.indexed)
          if (r(b.by[i] - a.by[i]) != 0) (method: t.method, type: t.type, amount: r(b.by[i] - a.by[i]), bankId: t.bankId),
      ],
      taxRate: perItem ? num0(sale['taxRate']) : null,
      taxBreakdown: !perItem
          ? null
          : [
              for (final c in taxCategories)
                if (b.vat![c.id] case final after?)
                  () {
                    final before = a.vat![c.id] ?? (net: 0.0, tax: 0.0);
                    return <String, Object?>{'category': c.id, 'efris': c.efris, 'rate': saleRows.where((y) => y['category'] == c.id).firstOrNull?['rate'] ?? 0, 'net': r(after.net - before.net), 'tax': r(after.tax - before.tax)};
                  }(),
            ].where((x) => x['net'] != 0 || x['tax'] != 0).toList(),
    ),
  );
}

/// The stored return (a credit note) from a plan. The caller adds id, number, date, cashier and branchId.
Rec returnRecord(Rec sale, ReturnPlan plan, {String reason = '', Object? approvedBy}) {
  final many = isSplit(sale) || plan.tenders.length > 1, rows = plan.taxBreakdown;
  return tidyRec({
    'returnOf': sale['id'], 'returnOfNumber': sale['number'], 'type': truthy(sale['type']) ? sale['type'] : 'retail',
    'customerId': sale['customerId'], 'customerName': sale['customerName'],
    'items': plan.items, 'subtotal': -plan.subtotal, 'discount': -plan.discount, 'tax': -plan.tax, 'total': -plan.total,
    if (rows != null) ...{'taxRate': plan.taxRate, 'taxBreakdown': [for (final x in rows) {...x, 'net': -num0(x['net']), 'tax': -num0(x['tax'])}]},
    'paid': -plan.back, 'tendered': -plan.back,
    'payment': many ? split : sale['payment'],
    if (many)
      'payments': [
        for (final t in plan.tenders) {'method': t.method, 'type': t.type, 'amount': -t.amount, if (t.bankId != null) 'bankId': t.bankId},
        if (plan.unpaid != 0) {'method': 'Credit', 'type': 'credit', 'amount': -plan.unpaid},
      ],
    'bankId': plan.tenders.firstOrNull?.bankId ?? sale['bankId'],
    if (truthy(sale['insurance'])) 'insurance': {...rec(sale['insurance']), 'share': -plan.insurer},
    'status': 'completed',
    if (reason.isNotEmpty) 'refundReason': firstOf(reason, 240),
    if (truthy(approvedBy)) 'refundApprovedBy': approvedBy,
  })! as Rec;
}
