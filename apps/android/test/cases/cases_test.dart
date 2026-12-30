// The shared cases: today's TypeScript rules gave these answers (tool/make-cases.mjs), and Dart must give the same.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/loyalty.dart' as loyalty;
import 'package:rxpos/core/rules/money.dart' as money;
import 'package:rxpos/core/rules/returns.dart' as returns;
import 'package:rxpos/core/rules/tax.dart' as tax;
import 'package:rxpos/core/rules/tenders.dart' as tenders;

typedef Rule = Object? Function(List<Object?> a);

int _i(Object? v) => num0(v).toInt();
Rec? _r(Object? v) => v == null ? null : rec(v);
String _fmt(num n) => 'UGX ${jsText(n)}';
Object? _tender(tenders.Tender t) => {'method': t.method, 'type': t.type, 'amount': t.amount, 'bankId': t.bankId};
({num price, num qty, num discount}) _line(Rec l) => (price: num0(l['price']), qty: num0(l['qty']), discount: num0(l['discount']));
loyalty.LoyaltyRules? _cfg(Object? v) => v == null ? null : (on: rec(v)['on'] == true, spend: num0(rec(v)['spend']), worth: num0(rec(v)['worth']), minRedeem: _i(rec(v)['minRedeem']));
Object? _plan(({String? error, returns.ReturnPlan? plan}) x) => x.plan == null
    ? {'ok': false, 'error': x.error}
    : {
        'ok': true, 'full': x.plan!.full, 'items': x.plan!.items, 'subtotal': x.plan!.subtotal, 'discount': x.plan!.discount, 'tax': x.plan!.tax, 'total': x.plan!.total, 'insurer': x.plan!.insurer,
        'unpaid': x.plan!.unpaid, 'back': x.plan!.back, 'tenders': x.plan!.tenders.map(_tender).toList(), if (x.plan!.taxBreakdown != null) ...{'taxRate': x.plan!.taxRate, 'taxBreakdown': x.plan!.taxBreakdown},
      };
returns.ReturnPlan _planOf(Rec p) => returns.ReturnPlan(
      full: p['full'] == true, items: recs(p['items']), subtotal: num0(p['subtotal']), discount: num0(p['discount']), tax: num0(p['tax']), total: num0(p['total']), insurer: num0(p['insurer']), unpaid: num0(p['unpaid']), back: num0(p['back']),
      tenders: [for (final t in recs(p['tenders'])) (method: '${t['method']}', type: '${t['type']}', amount: num0(t['amount']), bankId: t['bankId'])],
      taxRate: p['taxRate'] == null ? null : num0(p['taxRate']), taxBreakdown: p['taxBreakdown'] == null ? null : recs(p['taxBreakdown']));

final Map<String, Map<String, Rule>> rules = {
  'money': {
    'round': (a) => money.round(num0(a[0]), _i(a[1])),
    'lineTotal': (a) => money.lineTotal(price: _line(rec(a[0])).price, qty: _line(rec(a[0])).qty, discount: _line(rec(a[0])).discount, decimals: _i(a[1])),
    'cartSubtotal': (a) => money.cartSubtotal(recs(a[0]).map(_line), _i(a[1])),
    'taxOf': (a) => money.taxOf(num0(a[0]), num0(a[1]), inclusive: a[2] == true, decimals: _i(a[3])),
    'unitPrice': (a) => money.unitPrice(num0(a[0]), num0(a[1]), _i(a[2])),
    'formatQty': (a) => money.formatQty(jsNumber(a[0]), '${a[1]}'),
    'formatMoney': (a) => money.formatMoney(num0(a[0]), currency: '${rec(a[1])['currency'] ?? ''}', decimals: _i(rec(a[1])['decimals']), locale: '${rec(a[1])['locale'] ?? 'en-UG'}'),
    'shortMoney': (a) => money.formatMoneyShort(num0(a[0]), currency: '${rec(a[1])['currency'] ?? ''}', decimals: _i(rec(a[1])['decimals']), locale: '${rec(a[1])['locale'] ?? 'en-UG'}'),
  },
  'tax': {
    'categoryOf': (a) => tax.categoryOf(_r(a[0]), rec(a[1])),
    'rateOf': (a) => tax.rateOf(a[0], a[1]),
    'shareDiscount': (a) => tax.shareDiscount([for (final n in a[0]! as List) num0(n)], num0(a[1]), _i(a[2])),
    'saleTax': (a) {
      final o = rec(a[1]), t = tax.saleTax(recs(a[0]), discount: num0(o['discount']), standardRate: o['standardRate'], decimals: _i(o['decimals']));
      return {'lines': [for (final l in t.lines) {'taxCategory': l.taxCategory, 'taxable': l.taxable, 'tax': l.tax}], 'tax': t.tax, 'breakdown': t.breakdown};
    },
    'breakdownOf': (a) => tax.breakdownOf(_r(a[0])),
    'receiptVatRows': (a) => [for (final (l, v) in tax.receiptVatRows(_r(a[0]), _fmt)) [l, v]],
    'lineMarks': (a) => [for (final i in recs(rec(a[0])['items'])) tax.lineMark(rec(a[0]), i)],
    'sumBreakdowns': (a) => tax.sumBreakdowns([for (final e in a[0]! as List) (_r((e as List)[0]), num0(e[1]))]),
  },
  'tenders': {
    'tendersOf': (a) => tenders.tendersOf(_r(a[0])).map(_tender).toList(),
    'cashOf': (a) => tenders.cashOf(_r(a[0])),
    'totalByMethod': (a) => [for (final e in tenders.totalByMethod(_r(a[0])).entries) [e.key, e.value]],
    'payLabel': (a) => tenders.payLabel(_r(a[0])),
    'isSplit': (a) => tenders.isSplit(_r(a[0])),
    'isReturn': (a) => tenders.isReturn(_r(a[0])),
    'paidWith': (a) => tenders.paidWith(_r(a[0]), '${a[1]}'),
    'byMethod': (a) => tenders.byMethod(recs(a[0])),
    'settleSplit': (a) {
      final s = tenders.settleSplit(recs(a[0]), num0(a[1]), decimals: _i(a[2]), fmt: _fmt);
      return {'ok': s.error == null, if (s.error != null) 'error': s.error, 'payments': s.payments, 'paid': s.paid, 'tendered': s.tendered, 'change': s.change, 'credit': s.credit};
    },
  },
  'loyalty': {
    'loyaltyOf': (a) { final c = loyalty.loyaltyOf(_r(a[0])); return {'on': c.on, 'spend': c.spend, 'worth': c.worth, 'minRedeem': c.minRedeem}; },
    'pointsFor': (a) => loyalty.pointsFor(num0(a[0]), _cfg(a[1]), a[2]),
    'pointsValue': (a) => loyalty.pointsValue(num0(a[0]), _cfg(a[1])!, _i(a[2])),
    'maxRedeem': (a) => loyalty.maxRedeem(num0(a[0]), num0(a[1]), _cfg(a[2])),
    'applyRewards': (a) {
      final o = rec(a[0]), x = loyalty.applyRewards(amount: num0(o['amount']), points: num0(o['points']), voucher: _r(o['voucher']), cfg: _cfg(o['cfg']), decimals: _i(o['decimals']));
      return {'points': x.points, 'pointsValue': x.pointsValue, 'voucherValue': x.voucherValue, 'total': x.total};
    },
    'normCode': (a) => loyalty.normCode(a[0]),
    'checkVoucher': (a) { final x = loyalty.checkVoucher(recs(a[0]), a[1], '${a[2]}'); return {'ok': x.error == null, if (x.voucher != null) 'voucher': x.voucher, if (x.error != null) 'error': x.error}; },
    'voucherState': (a) => loyalty.voucherState(rec(a[0]), '${a[1]}').name,
    'isUseOnly': (a) => loyalty.isUseOnly(_r(a[0]), _r(a[1])),
    'pointsEntries': (a) => loyalty.pointsEntries(_r(a[0])),
    'rewardLines': (a) => [for (final (l, v) in loyalty.rewardLines(_r(a[0]))) [l, v]],
    'pointsLine': (a) => loyalty.pointsLine(_r(a[0])),
    'rewardOf': (a) => loyalty.rewardOf(_r(a[0])),
  },
  'returns': {
    'returnsOf': (a) => returns.returnsOf(rec(a[0]), recs(a[1])),
    'returnable': (a) => [for (final x in returns.returnable(rec(a[0]), recs(a[1]))) {'line': x.line, 'item': x.item, 'sold': x.sold, 'returned': x.returned, 'left': x.left, 'step': x.step}],
    'fullyReturned': (a) => returns.fullyReturned(rec(a[0]), recs(a[1])),
    'planReturn': (a) => _plan(returns.planReturn(rec(a[0]), recs(a[1]), [for (final p in recs(a[2])) (line: _i(p['line']), qty: num0(p['qty']))], _i(a[3]))),
    'returnRecord': (a) => returns.returnRecord(rec(a[0]), _planOf(rec(a[1])), reason: '${rec(a[2])['reason'] ?? ''}', approvedBy: rec(a[2])['approvedBy']),
  },
};

/// As it would be saved: whole numbers without ".0", in one order of fields. A field that is null counts as missing, as
/// JavaScript's `undefined` is not saved.
Object? _saved(Object? v) => switch (v) {
      num() => tidy(v),
      Map() => {for (final k in v.keys.toList()..sort()) if (v[k] != null) k: _saved(v[k])},
      List() => [for (final x in v) _saved(x)],
      _ => v,
    };

void main() {
  final files = Directory('cases').listSync().whereType<File>().toList()..sort((a, b) => a.path.compareTo(b.path));
  test('every area has its Dart rules', () => expect({for (final f in files) f.uri.pathSegments.last.replaceFirst('.json', '')}, rules.keys.toSet()));
  for (final f in files) {
    final area = f.uri.pathSegments.last.replaceFirst('.json', ''), byRule = <String, List<Rec>>{};
    for (final c in recs(jsonDecode(f.readAsStringSync()))) {
      (byRule['${c['f']}'] ??= []).add(c);
    }
    for (final MapEntry(key: name, value: cases) in byRule.entries) {
      test('$area: $name, ${cases.length} cases', () {
        final rule = rules[area]![name]!, wrong = <String>[];
        for (final c in cases) {
          final want = jsonEncode(_saved(c['r'])), got = jsonEncode(_saved(rule(c['a']! as List)));
          if (want != got) wrong.add('${jsonEncode(c['a'])}\n  today: $want\n  Dart:  $got');
        }
        expect(wrong, isEmpty, reason: '${wrong.length} of ${cases.length} differ');
      });
    }
  }
}
