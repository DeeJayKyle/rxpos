/// Questions about unusual figures: ported from src/entrychecks.ts. Nothing is refused; a person is asked once.
library;

import 'dates.dart' show today;
import 'js.dart';

/// A cash sale to confirm when no cash amount was typed: at or above the pharmacy's amount (0 = never)
const largeCashFrom = 5000000;
bool largeCash(num total, Rec settings) {
  final set = settings['cashConfirmAbove'], line = num0(set ?? largeCashFrom);
  return line > 0 && total >= line;
}

String _plain(Object? v) => '${v ?? ''}'.toLowerCase().replaceAll(RegExp('[^a-z0-9]+'), ' ').trim();

/// The record this one repeats: the same name whatever its capitals, spaces and dots; null when none
String? sameName(Object? name, Object? id, Iterable<Rec> list, String what) {
  final n = _plain(name), hit = n.isEmpty ? null : list.where((x) => x['id'] != id && _plain(x['name']) == n).firstOrNull;
  return hit == null ? null : '$what “${hit['name']}” is already in the list.';
}

/// The last nine digits, so that 0772 123 456 and +256 772 123456 are the same phone
String _digits(Object? v) {
  final t = '${v ?? ''}'.replaceAll(RegExp(r'\D'), '');
  return t.length > 9 ? t.substring(t.length - 9) : t;
}

/// Who already has this phone number; null when nobody
String? samePhone(Object? phone, Object? id, Iterable<Rec> list) {
  final n = _digits(phone), hit = n.length != 9 ? null : list.where((x) => x['id'] != id && _digits(x['phone']) == n).firstOrNull;
  return hit == null ? null : '${hit['name']} already has this phone number.';
}

/// Money already spent or received: a date to look at again, or null. Nothing is refused: a real one can be unusual.
String? dateWarning(Object? v, [String? now]) {
  final d = '${v ?? ''}'.padRight(10).substring(0, 10), t = now ?? today();
  if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(d)) return null;
  if (d.compareTo(t) > 0) return 'The date is in the future.';
  return d.compareTo('${int.parse(t.substring(0, 4)) - 1}${t.substring(4)}') < 0 ? 'The date is more than a year ago.' : null;
}

/// An amount to look at again: a billion, or over 20 times the largest of at least five recorded before ([others]).
String? amountWarning(Object? v, Iterable<Object?> others, String Function(num n) fmt) {
  final n = num0('${v ?? ''}'.replaceAll(',', ''));
  if (n >= 1e9) return '${fmt(n)} is a very large amount.';
  final seen = [for (final x in others) if (num0(x) > 0) num0(x)], most = seen.fold<num>(0, (a, x) => x > a ? x : a);
  return seen.length >= 5 && n > most * 20 ? '${fmt(n)} is far above the largest recorded before (${fmt(most)}).' : null;
}

/// The part of a payment above what is owed.
double overpaid(num amount, num owed) {
  final over = amount - (owed > 0 ? owed : 0);
  return over > 0 ? over.toDouble() : 0;
}
