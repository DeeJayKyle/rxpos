/// A branch's own retail price, alert level and opening hours: ported from src/branchrules.ts. The usual ones hold
/// wherever a branch has none of its own.
library;

import 'js.dart';

double? _own(Object? map, String branchId, {required bool zero}) {
  final raw = map is Map ? map[branchId] : null;
  if (raw == null || raw == '') return null;
  final v = jsNumber(raw);
  return v.isFinite && (zero ? v >= 0 : v > 0) ? v.toDouble() : null;
}

bool branchPricesOn(Rec settings) => settings['branchPrices'] == true;

/// The branch's own retail price for this medicine, if one is set (whether or not the setting is on)
double? branchPriceOf(Rec p, String branchId) => _own(p['branchPrice'], branchId, zero: false);

/// The retail price the till at [branchId] charges for a medicine
double retailAt(Rec p, String branchId, Rec settings) => (branchPricesOn(settings) ? branchPriceOf(p, branchId) : null) ?? num0(p['price']).toDouble();

double? branchReorderOf(Rec p, String branchId) => _own(p['branchReorder'], branchId, zero: true);
double reorderAt(Rec p, String branchId) => branchReorderOf(p, branchId) ?? num0(p['reorder']).toDouble();

Rec _with(Rec p, String key, String branchId, double? v) {
  final next = {...p[key] is Map ? rec(p[key]) : const <String, Object?>{}};
  v == null ? next.remove(branchId) : next[branchId] = tidy(v);
  return next.isEmpty ? ({...p}..remove(key)) : {...p, key: next};
}

/// The medicine with a branch's own price set (above 0) or cleared
Rec withBranchPrice(Rec p, String branchId, Object? price) => _with(p, 'branchPrice', branchId, _own({branchId: price}, branchId, zero: false));

/// The medicine with a branch's own alert level set (0 or more) or cleared
Rec withBranchReorder(Rec p, String branchId, Object? level) => _with(p, 'branchReorder', branchId, _own({branchId: level}, branchId, zero: true));

/// A reorder level typed at a branch: its own level when it has one, else the medicine's usual one. [stored]: the record as saved
Rec setReorderHere(Rec stored, String branchId, num level) =>
    branchReorderOf(stored, branchId) != null ? withBranchReorder(stored, branchId, level) : {...stored, 'reorder': tidy(level)};

final _hhmm = RegExp(r'^([01]\d|2[0-3]):[0-5]\d$');

/// Opening hours: a branch without its own closes at the pharmacy's closing time, with no opening time ('' = not known)
({String open, String close}) hoursOf(Rec settings, String branchId) {
  final all = settings['branchHours'], own = all is Map ? all[branchId] : null;
  String at(String k) => own is Map && _hhmm.hasMatch('${own[k] ?? ''}') ? '${own[k]}' : '';
  final closing = '${settings['closingTime'] ?? ''}';
  return (open: at('open'), close: at('close').isNotEmpty ? at('close') : _hhmm.hasMatch(closing) ? closing : '');
}

/// The settings with this branch's own hours; both empty takes its own hours away
Rec withBranchHours(Rec settings, String branchId, String open, String close) {
  String ok(String t) => _hhmm.hasMatch(t) ? t : '';
  final all = {...?(settings['branchHours'] as Map?)?.cast<String, Object?>()};
  ok(open).isEmpty && ok(close).isEmpty ? all.remove(branchId) : all[branchId] = {'open': ok(open), 'close': ok(close)};
  return {...settings, 'branchHours': all};
}

int _mins(String t) => int.parse(t.substring(0, 2)) * 60 + int.parse(t.substring(3));

/// True or false when both times are set (closing after midnight is allowed), null when the hours are not known
bool? openNow(({String open, String close}) h, DateTime at) {
  if (h.open.isEmpty || h.close.isEmpty || h.open == h.close) return null;
  final n = at.hour * 60 + at.minute, o = _mins(h.open), c = _mins(h.close);
  return o < c ? n >= o && n < c : n >= o || n < c;
}
