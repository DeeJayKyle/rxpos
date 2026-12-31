// What the AI said about medicines, kept on this phone so the same question is answered at once and without internet
// (src/ai/druginfo.ts). Medicine names only: no patient, no sale. An answer from a Google search (sources given) is
// shown but never kept, as Google's terms ask.
import 'dart:convert';

import '../../../core/database/app_database.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/rules/js.dart';

const _keep = Duration(days: 180);

String infoKey(String mode, Iterable<String> drugs) => 'ai:drug:$mode:${(<String>{
      for (final d in drugs) d.toLowerCase().replaceAll(RegExp(r'\s+'), ' ').trim(),
    }..remove('')).toList().sorted().join('+')}';

extension on List<String> {
  List<String> sorted() => this..sort();
}

Future<Rec> askDrugs(AppDatabase db, CloudApi api, String mode, List<String> drugs) async {
  final key = infoKey(mode, drugs), row = await (db.select(db.kv)..where((x) => x.k.equals(key))).getSingleOrNull();
  if (row != null) {
    final kept = rec(jsonDecode(row.v)), at = DateTime.fromMillisecondsSinceEpoch(num0(kept['at']).toInt());
    if (DateTime.now().difference(at) < _keep) return rec(kept['v']);
    await (db.delete(db.kv)..where((x) => x.k.equals(key))).go();
  }
  final v = await api.aiDrugs(mode, drugs);
  if (recs(v['sources']).isEmpty) await db.into(db.kv).insertOnConflictUpdate(KvCompanion.insert(k: key, v: jsonEncode({'at': DateTime.now().millisecondsSinceEpoch, 'v': v})));
  return v;
}
