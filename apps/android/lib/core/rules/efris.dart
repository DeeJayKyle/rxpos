// URA EFRIS on this device (src/efris.ts): which sales still need their fiscal receipt and which refunds their credit
// note. The cloud alone talks to URA and writes the `fiscal` records; a device only asks it to.
import 'js.dart';

bool efrisOn(Rec? settings) => truthy(settings?['efrisOn']);

const _again = 6 * 3600000, _check = 15 * 60000;
int _ms(Object? d) => DateTime.tryParse('${d ?? ''}')?.millisecondsSinceEpoch ?? 0;

/// The sales that still need a fiscal receipt: completed (or since refunded) real sales from when EFRIS was switched on.
List<Rec> unfiscalised({required Rec settings, required Iterable<Rec> sales, required Iterable<Rec> fiscal, required int now, int days = 30}) {
  if (!efrisOn(settings)) return const [];
  final on = _ms(settings['efrisFrom']), since = now - days * 86400000, from = on > since ? on : since;
  final have = {for (final f in fiscal) f['id']: f};
  return [
    for (final x in sales)
      if (!truthy(x['training']) && !truthy(x['proforma']) && !truthy(x['returnOf']) && truthy(x['number'])) // a return is a credit note
        if ((DateTime.tryParse('${x['date'] ?? ''}')?.millisecondsSinceEpoch ?? from) >= from)
          if (have[x['id']] case final f when f == null || (f['status'] == 'failed' && now - _ms(f['lastTry']) > _again)) x, // a refusal: again after 6 hours
  ];
}

/// Refunded sales whose fiscal receipt still needs a credit note, and credit notes waiting for URA's approval.
({List<Rec> apply, List<Rec> check}) creditsToDo({required Rec settings, required Iterable<Rec> sales, required Iterable<Rec> fiscal, required int now}) {
  final apply = <Rec>[], check = <Rec>[];
  if (!efrisOn(settings)) return (apply: apply, check: check);
  final byId = {for (final x in sales) x['id']: x}, have = {for (final f in fiscal) f['id']: f};
  void sort(Rec sale, Object? note) {
    final cn = note is Map ? rec(note) : null;
    if (cn == null || (cn['status'] == 'failed' && now - _ms(cn['lastTry']) > _again)) {
      apply.add(sale);
    } else if (cn['status'] == 'pending' && now - _ms(truthy(cn['checked']) ? cn['checked'] : cn['at']) > _check) {
      check.add(sale);
    }
  }

  // returns of part of a fiscalised sale: each its own credit note, kept under the return's id
  for (final r in sales) {
    if (truthy(r['returnOf']) && have[r['returnOf']]?['status'] == 'issued') sort(r, have[r['id']]?['creditNote']);
  }
  for (final f in fiscal) {
    final sale = byId[f['id']];
    if (f['status'] == 'issued' && sale != null && sale['status'] == 'refunded') sort(sale, f['creditNote']);
  }
  return (apply: apply, check: check);
}
