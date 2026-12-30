// Mobile money at cash-up, ported from src/cashup.ts: the cashier types each network's total from the till's phones before
// seeing what the sales say; the difference is kept on the shift ({ momo: { mtn: { expected, counted, variance }, … } }).
import 'cash_moves.dart' show Tables;
import 'js.dart';
import 'tenders.dart';

const momoNetworks = [('mtn', 'MTN MoMo'), ('airtel', 'Airtel Money')];

/// Does this pharmacy take mobile money at all?
bool takesMomo(Rec? settings) => recs(settings?['paymentMethods']).isEmpty || recs(settings!['paymentMethods']).any((m) => m['type'] == 'momo');

final _airtel = RegExp('airtel', caseSensitive: false), _mtn = RegExp('mtn', caseSensitive: false), _anyMomo = RegExp('mobile money|momo|airtel', caseSensitive: false);

String _networkOf(Rec sale, String method) {
  final p = '${rec(sale['momo'])['provider'] ?? ''}'.toLowerCase();
  if (p == 'mtn' || p == 'airtel') return p;
  return _airtel.hasMatch(method) ? 'airtel' : _mtn.hasMatch(method) ? 'mtn' : 'unknown';
}

typedef MomoSums = ({double mtn, double airtel, double unknown});

/// The mobile money of one sale by network (negative for a return).
MomoSums momoOf(Rec sale, Rec? settings) {
  String type(String name) {
    final own = recs(settings?['paymentMethods']).where((m) => m['name'] == name).firstOrNull?['type'];
    return truthy(own) ? '$own' : (_anyMomo.hasMatch(name) ? 'momo' : 'other');
  }

  final out = {'mtn': 0.0, 'airtel': 0.0, 'unknown': 0.0};
  for (final t in tendersOf(sale)) {
    if ((isSplit(sale) && t.type == 'momo') || type(t.method) == 'momo') out.update(_networkOf(sale, t.method), (a) => a + t.amount);
  }
  return (mtn: out['mtn']!, airtel: out['airtel']!, unknown: out['unknown']!);
}

/// What each network should show for a shift until [end]: its sales, less what was refunded or returned in it.
MomoSums momoExpected(Tables db, Rec? settings, Rec shift, String end) {
  String branch(Object? b) => truthy(b) ? '$b' : 'main';
  bool inTime(Object? d) => '${d ?? ''}'.compareTo('${shift['openedAt']}') >= 0 && '${d ?? ''}'.compareTo(end) <= 0;
  var sum = (mtn: 0.0, airtel: 0.0, unknown: 0.0);
  void add(Rec s, int sign) {
    final m = momoOf(s, settings);
    sum = (mtn: sum.mtn + sign * m.mtn, airtel: sum.airtel + sign * m.airtel, unknown: sum.unknown + sign * m.unknown);
  }

  for (final s in db['sales'] ?? const <Rec>[]) {
    if (branch(s['branchId']) != branch(shift['branchId'])) continue;
    if (s['cashier'] == shift['user'] && inTime(s['date'])) add(s, 1); // a return is a sale with negative amounts
    if (s['status'] == 'refunded' && s['refundedBy'] == shift['user'] && inTime(s['refundedAt'])) add(s, -1);
  }
  return sum;
}

/// The mobile money part of a closed shift. [mtn], [airtel]: as typed; an empty box is "not counted", never 0.
Rec momoCashup(MomoSums expected, {Object? mtn, Object? airtel}) {
  Rec part(double want, Object? typed) {
    final counted = typed == null || '$typed'.trim().isEmpty ? null : num0(typed);
    return {'expected': tidy(want), 'counted': counted == null ? null : tidy(counted), 'variance': counted == null ? null : tidy(counted - want)};
  }

  return {'mtn': part(expected.mtn, mtn), 'airtel': part(expected.airtel, airtel), if (expected.unknown != 0) 'unknown': tidy(expected.unknown)};
}

/// Is there anything to say about mobile money on this shift?
bool hasMomo(Object? momo) => momo is Map && (momoNetworks.any((n) => truthy(rec(momo[n.$1])['expected']) || rec(momo[n.$1])['counted'] != null) || truthy(momo['unknown']));

/// "MTN MoMo: expected …, counted …, short …" for the audit log.
String momoAudit(Object? momo, String Function(num) fmt) => [
      for (final (k, label) in momoNetworks)
        if (rec(rec(momo)[k]) case final p when truthy(p['expected']) || p['counted'] != null)
          '$label: expected ${fmt(tidy(num0(p['expected'])))}, ${p['counted'] == null ? 'not counted' : 'counted ${fmt(tidy(num0(p['counted'])))}, ${num0(p['variance']) == 0 ? 'balanced' : '${num0(p['variance']) > 0 ? 'over' : 'short'} ${fmt(tidy(num0(p['variance']).abs()))}'}'}',
    ].join('; ');

/// The lines of the shift report. [showMoney] false: only what was counted (as with the cash).
List<(String, String)> momoRows(Object? momo, String Function(num) fmt, {required bool showMoney}) {
  if (!hasMomo(momo)) return [];
  String money(Object? v) => fmt(tidy(num0(v)));
  final rows = <(String, String)>[];
  for (final (k, label) in momoNetworks) {
    final p = rec(rec(momo)[k]), counted = p['counted'] == null ? 'not counted' : money(p['counted']);
    if (p.isEmpty || (!truthy(p['expected']) && p['counted'] == null)) continue;
    if (!showMoney) {
      rows.add(('Counted $label', counted));
      continue;
    }
    rows.addAll([('Expected $label', money(p['expected'])), ('Counted $label', counted)]);
    final v = num0(p['variance']);
    if (p['counted'] != null) rows.add(('$label ${v == 0 ? 'balanced' : v > 0 ? 'over' : 'short'}', money(v.abs())));
  }
  if (showMoney && truthy(rec(momo)['unknown'])) rows.add(('Mobile money, network not recorded', money(rec(momo)['unknown'])));
  return rows;
}
