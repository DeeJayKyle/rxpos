/// Questions about unusual figures: ported from src/entrychecks.ts. Nothing is refused; a person is asked once.
library;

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
