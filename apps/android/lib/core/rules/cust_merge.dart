// One person saved twice, ported from src/custmerge.ts: their records are joined by a link, never by rewriting history.
// The record that goes away keeps `mergedInto: <the kept one's id>`; every screen then reads its sales, payments, points,
// prescriptions and vouchers as the kept client's. Old records stay as they were made, and removing the link undoes it.
import 'js.dart';

/// Which field names the client, in every table that has one
const clientField = {'sales': 'customerId', 'payments': 'partyId', 'prescriptions': 'customerId', 'vouchers': 'customerId', 'proformas': 'customerId', 'homeDeliveries': 'customerId'};

String _s(Object? v) => truthy(v) ? '$v' : '';

/// Merged client's id → the id of the client kept (followed to the end; a link to nobody, or a circle, counts as none)
Map<String, String> clientAliases(Iterable<Rec> customers) {
  final link = <String, String>{}, ids = <String>{};
  for (final c in customers) {
    if (!truthy(c['id']) || truthy(c['deleted'])) continue;
    ids.add('${c['id']}');
    if (truthy(c['mergedInto'])) link['${c['id']}'] = '${c['mergedInto']}';
  }
  if (link.isEmpty) return const {};
  final out = <String, String>{};
  for (final id in link.keys) {
    var to = id;
    final seen = <String>{};
    while (link.containsKey(to) && seen.add(to)) {
      to = link[to]!;
    }
    if (!seen.contains(to) && ids.contains(to)) out[id] = to;
  }
  return out;
}

bool _isClientRec(String t, Rec r) => t != 'payments' || r['kind'] == 'customer';

/// These records with a merged client's id read as the kept client's (the same list when there is nothing to change)
List<Rec> asKept(String t, List<Rec> list, Map<String, String> alias) {
  final f = clientField[t];
  if (alias.isEmpty || f == null) return list;
  var any = false;
  final out = [
    for (final r in list)
      () {
        final to = _isClientRec(t, r) ? alias['${r[f] ?? ''}'] : null;
        if (to == null) return r;
        any = true;
        return {...r, f: to};
      }(),
  ];
  return any ? out : list;
}

/// Brought-forward figures by client, added together under the kept client
Map<String, double> foldFigures(Map<String, double> figures, Map<String, String> alias) {
  if (alias.isEmpty) return figures;
  final out = <String, double>{};
  figures.forEach((k, v) => out[alias[k] ?? k] = (out[alias[k] ?? k] ?? 0) + v);
  return out;
}

/// A record a screen read as the kept client's goes back with the id it was made with: a refund or a used voucher must
/// change nothing else (the cloud refuses a refund that also changes the client)
Rec ownClient(String t, Rec? stored, Rec rec, Map<String, String> alias) {
  final f = clientField[t];
  if (f == null || stored == null || !_isClientRec(t, stored) || stored[f] == rec[f] || !truthy(stored[f])) return rec;
  return alias['${stored[f]}'] != null && alias['${stored[f]}'] == rec[f] ? {...rec, f: stored[f]} : rec;
}

String _plain(Object? v) => (_s(v).toLowerCase().replaceAll(RegExp('[^a-z0-9]+'), ' ').trim().split(' ')..sort()).join(' ');
String _digits(Object? v) {
  final d = _s(v).replaceAll(RegExp(r'\D'), '');
  return d.length < 9 ? '' : d.substring(d.length - 9);
}

/// Clients that may be one person ([why]: 'phone' or 'name'), a phone match first. A family can share a phone and two
/// people a name, so a person always decides.
List<({String why, List<Rec> items})> duplicateClients(Iterable<Rec> customers) {
  List<List<Rec>> by(List<String> Function(Rec c) key) {
    final m = <String, List<Rec>>{};
    for (final c in customers) {
      if (c['id'] == 'walk-in' || truthy(c['mergedInto'])) continue;
      for (final k in {...key(c)}) {
        if (k.isNotEmpty) (m[k] ??= []).add(c);
      }
    }
    return [for (final l in m.values) if (l.length > 1) l];
  }

  final out = <({String why, List<Rec> items})>[], seen = <String>{};
  void add(String why, List<Rec> items) {
    if (seen.add(([for (final c in items) '${c['id']}']..sort()).join('|'))) out.add((why: why, items: items));
  }

  by((c) => [_digits(c['phone']), _digits(c['whatsapp'])]).forEach((l) => add('phone', l));
  by((c) => [_plain(c['name'])]).forEach((l) => add('name', l));
  return out;
}

/// What says these may be two people after all
List<String> mergeDoubts(List<Rec> items) {
  bool differ(String Function(Rec c) f) => {for (final c in items) if (f(c).isNotEmpty) f(c)}.length > 1;
  return [
    if (differ((c) => _plain(c['name']))) 'Their names are different',
    if (differ((c) => _digits(c['phone']))) 'Their phone numbers are different',
    if (differ((c) => _s(c['dob']))) 'Their dates of birth are different',
    if (differ((c) => _s(c['insuranceNo']).trim())) 'Their policy numbers are different',
  ];
}

String _lines(Iterable<Object?> list) {
  final seen = <String>{};
  return [for (final x in list) if (_s(x).trim().isNotEmpty && seen.add(_s(x).trim().toLowerCase())) _s(x).trim()].join('\n');
}

/// The kept client: blanks filled from the others, every allergy and note kept, "does not want offers" always respected
Rec keptClient(Rec keep, List<Rec> gone) {
  final out = {...keep};
  for (final k in const ['phone', 'whatsapp', 'email', 'address', 'dob', 'type', 'insurance', 'insuranceNo', 'creditLimit', 'offers']) {
    if (truthy(out[k])) continue;
    final v = gone.map((g) => g[k]).where(truthy).firstOrNull;
    if (v != null) out[k] = v;
  }
  for (final k in const ['allergies', 'notes']) {
    final v = _lines([keep[k], for (final g in gone) g[k]]);
    if (v.isNotEmpty) out[k] = v;
  }
  if (gone.any((g) => g['offers'] == 'Does not want them')) out['offers'] = 'Does not want them';
  return out;
}
