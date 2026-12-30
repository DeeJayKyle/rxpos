// Cash in the till drawer, ported from src/cashmoves.ts:
//   expected = float + cash taken on sales − cash given back (refunds and returns) + debts paid in cash + cash paid in
//              − cash paid out (expenses, suppliers and loans paid from "Cash at hand", and the till's own pay-outs)
// A pay-in or pay-out is a `cashMoves` record: { id, date, branchId, shiftId, user, kind: 'in' | 'out', amount, reason,
// note }. Cash moved to the safe leaves the drawer but stays the pharmacy's cash.
import 'dates.dart' as dates;
import 'js.dart';
import 'tenders.dart';

const cashDrawerAccount = 'cash-drawer';
const payInReasons = ['Float top-up', 'Change brought in', 'Owner put cash in', 'Delivery fee', 'Other'];
const payOutReasons = ['Petty expense', 'Supplier paid in cash', 'Cash taken to the bank', 'Staff advance', 'Other'];
const movedToSafe = 'Moved to the safe';
bool isSafeMove(Rec? m) => m?['kind'] == 'out' && m!['reason'] == movedToSafe;

/// The most cash a drawer should hold (Settings → Alerts); 0: no reminder.
double drawerLimit(Rec? settings) {
  final v = num0(settings?['drawerLimit']);
  return v > 0 ? v : 0;
}

/// The records these rules look through, by table (missing tables count as empty).
typedef Tables = Map<String, Iterable<Rec>>;
typedef DayOf = String Function(String? date);

/// The parts of a drawer's cash; [net] is what they come to, without the float.
class CashParts {
  const CashParts({this.sales = 0, this.refunds = 0, this.returns = 0, this.debts = 0, this.paidIn = 0, this.paidOut = 0, this.spent = 0});
  final double sales, refunds, returns, debts, paidIn, paidOut, spent;
  double get net => expected(0);

  /// What the drawer should hold on top of [float].
  double expected(double float) => float + sales - refunds - returns + debts + paidIn - paidOut - spent;

  Rec toRecord() => tidyRec({'sales': sales, 'refunds': refunds, 'returns': returns, 'debts': debts, 'paidIn': paidIn, 'paidOut': paidOut, 'spent': spent, 'net': net})! as Rec;
}

final _day = RegExp(r'^\d{4}-\d{2}-\d{2}$');
bool _isDay(Object? d) => _day.hasMatch('${d ?? ''}');
String _branch(Object? b) => truthy(b) ? '$b' : 'main';
bool _cashAccount(Rec r) => (truthy(r['bankId']) ? r['bankId'] : cashDrawerAccount) == cashDrawerAccount;
double _cash(Iterable<Rec> sales) => sales.fold(0.0, (a, s) => a + cashOf(s));

CashParts _parts(Tables db, {required Iterable<Rec> sales, required Iterable<Rec> refunded, required bool Function(Rec) payment, required bool Function(Rec) expense, required bool Function(Rec) move}) {
  var debts = 0.0, spent = 0.0, paidIn = 0.0, paidOut = 0.0;
  for (final p in db['payments'] ?? const <Rec>[]) {
    if (!_cashAccount(p) || !payment(p)) continue;
    if (p['kind'] == 'customer' || p['kind'] == 'insurer') {
      debts += num0(p['amount']);
    } else {
      spent += num0(p['amount']);
    }
  }
  for (final e in db['expenses'] ?? const <Rec>[]) {
    if (_cashAccount(e) && expense(e)) spent += num0(e['amount']);
  }
  for (final m in db['cashMoves'] ?? const <Rec>[]) {
    if (!move(m)) continue;
    if (m['kind'] == 'out') {
      paidOut += num0(m['amount']);
    } else {
      paidIn += num0(m['amount']);
    }
  }
  return CashParts(
    // every sale's cash came in, even one refunded since: the refund gives it back
    sales: _cash(sales.where((s) => !isReturn(s))), returns: -_cash(sales.where(isReturn)), refunds: _cash(refunded),
    debts: debts, spent: spent, paidIn: paidIn, paidOut: paidOut,
  );
}

/// The cash flows of one person's shift ({ id, user, branchId, openedAt, float }) until [end] (an ISO time). Records dated
/// by day only, like payments and expenses, count on the shift's days.
CashParts shiftCash(Tables db, Rec shift, String end, {DayOf dayOf = dates.dayOf}) {
  final branch = _branch(shift['branchId']), opened = '${shift['openedAt']}', user = shift['user'];
  bool at(Rec r) => _branch(r['branchId']) == branch;
  bool inTime(Object? d) => '${d ?? ''}'.compareTo(opened) >= 0 && '${d ?? ''}'.compareTo(end) <= 0;
  final from = dayOf(opened), to = dayOf(end);
  bool when(Object? d) => _isDay(d) ? '$d'.compareTo(from) >= 0 && '$d'.compareTo(to) <= 0 : inTime(d);
  final all = db['sales'] ?? const <Rec>[];
  return _parts(
    db,
    sales: all.where((s) => at(s) && s['cashier'] == user && inTime(s['date'])),
    refunded: all.where((s) => at(s) && s['status'] == 'refunded' && s['refundedBy'] == user && inTime(s['refundedAt'])),
    payment: (p) => p['by'] == user && when(p['date']) && (!truthy(p['branchId']) || at(p)),
    expense: (e) => e['recordedBy'] == user && when(e['date']) && (!truthy(e['branchId']) || at(e)),
    move: (m) => truthy(m['shiftId']) ? m['shiftId'] == shift['id'] : m['user'] == user && at(m) && inTime(m['date']),
  );
}

/// A day's cash flows at a branch (Close the day): the same parts, for everyone, without the floats.
CashParts dayCash(Tables db, String? branchId, String day, {DayOf dayOf = dates.dayOf}) {
  bool at(Rec r) => _branch(r['branchId']) == _branch(branchId);
  bool on(Object? d) => _isDay(d) ? d == day : truthy(d) && dayOf('$d') == day;
  final all = db['sales'] ?? const <Rec>[];
  return _parts(
    db,
    sales: all.where((s) => at(s) && on(s['date'])),
    // a sale refunded since still took its cash on its day; the refund gives it back on the refund's day
    refunded: all.where((s) => at(s) && s['status'] == 'refunded' && on(truthy(s['refundedAt']) ? s['refundedAt'] : s['date'])),
    payment: (p) => on(p['date']) && (!truthy(p['branchId']) || at(p)),
    expense: (e) => on(e['date']) && (!truthy(e['branchId']) || at(e)),
    move: (m) => at(m) && on(m['date']),
  );
}
