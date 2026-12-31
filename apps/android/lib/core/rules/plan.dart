// A pharmacy's RxPOS plan and renewal (src/plan.ts). It comes with the licence record and only ever reminds: a plan
// that is due or overdue never locks anyone out, stops a sale or hides data.
import 'js.dart';
import 'money.dart' show formatMoney;
import 'show_date.dart' show formatDate;

const planPeriods = {'year': 'a year', 'quarter': 'a quarter', 'month': 'a month'};
const graceDays = 14;
final _day = RegExp(r'^\d{4}-\d{2}-\d{2}$');

int daysBetween(String today, String day) => DateTime.parse('${day}T00:00:00Z').difference(DateTime.parse('${today}T00:00:00Z')).inDays;

/// none (no date set), ok, due (within 30 days), grace (up to 14 days overdue), overdue; daysLeft below 0 once it passed
({String state, int? daysLeft}) planState(Rec? plan, String today) {
  final until = '${plan?['paidUntil'] ?? ''}';
  if (!_day.hasMatch(until)) return (state: 'none', daysLeft: null);
  final left = daysBetween(today, until);
  return (state: left > 30 ? 'ok' : left >= 0 ? 'due' : left >= -graceDays ? 'grace' : 'overdue', daysLeft: left);
}

String planMoney(Rec plan) => truthy(plan['price']) ? formatMoney(num0(plan['price']), currency: '${plan['currency']}') : '';
String _when(int left) => left == 0 ? 'today' : left == 1 ? 'tomorrow' : left > 0 ? 'in $left days' : '${-left} day${left == -1 ? '' : 's'} ago';

/// One line for the notice and the plan card
String planLine(Rec plan, String today) {
  final (:state, :daysLeft) = planState(plan, today);
  if (state == 'none' || daysLeft == null) return '';
  final until = formatDate('${plan['paidUntil']}'), name = '${plan['name'] ?? ''}', price = planMoney(plan).isEmpty ? '' : ' (${planMoney(plan)})';
  if (name == 'Free trial') {
    return daysLeft >= 0
        ? 'Your RxPOS free trial ends ${_when(daysLeft)}, on $until.'
        : 'Your RxPOS free trial ended ${_when(daysLeft)}, on $until. Everything keeps working; please choose a plan to keep updates and support.';
  }
  final what = name.isEmpty ? 'Your RxPOS plan' : 'Your RxPOS plan ($name)';
  if (daysLeft >= 0) return '$what is paid until $until: renewal is due ${_when(daysLeft)}$price.';
  return '$what was due for renewal ${_when(daysLeft)}, on $until$price. Everything keeps working; please renew to keep updates and support.';
}
