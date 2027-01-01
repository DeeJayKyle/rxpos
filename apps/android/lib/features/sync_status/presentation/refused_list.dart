// The changes that were not accepted, in plain words: what it was, when, and why (Sync & storage, This device).
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:drift/drift.dart' show BooleanExpressionOperators;
import 'package:material_ui/material_ui.dart';

import '../../../core/database/app_database.dart';
import '../../../core/presentation/widgets.dart' show confirmAction;
import '../../../core/rules/show_date.dart';
import '../../../core/sync/closed_days.dart' show recordWords;

typedef Refused = ({String what, String when, String why});

/// Newest first; the names are looked up in the records as they are now
final refusedProvider = StreamProvider.autoDispose<List<Refused>>((ref) {
  final db = ref.watch(appDatabaseProvider);
  return db.select(db.rejectedOps).watch().asyncMap((rows) async => [
        for (final r in rows.reversed)
          () {
            return (r, (db.select(db.records)..where((x) => x.t.equals(r.t) & x.id.equals(r.id))).getSingleOrNull());
          }(),
      ]).asyncMap((l) async {
        final out = <Refused>[];
        for (final (r, rec) in l) {
          final row = await rec, name = recordWords(r.t, row == null ? null : (jsonDecode(row.json) as Map).cast<String, Object?>());
          final why = (r.reason ?? '').replaceFirst('Refused by the cloud: no permission for this change, or it is too large.', 'Not accepted: your role may not make this change, or it is too large.')
              .replaceFirst('record not found on this device', 'It is no longer on this device, so there was nothing to send.');
          out.add((what: name, when: showDateTime(r.at), why: why.replaceFirst('$name: ', '')));
        }
        return out;
      });
});

class RefusedList extends ConsumerWidget {
  const RefusedList({super.key, this.most = 50});
  final int most;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rows = ref.watch(refusedProvider).value ?? const <Refused>[];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final r in rows.take(most))
        ListTile(key: const Key('refused-row'), contentPadding: EdgeInsets.zero, title: Text(r.what, style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text('${r.when}\n${r.why}')),
      if (rows.length > most) Text('and ${rows.length - most} more'),
      if (rows.isNotEmpty)
        TextButton(
          onPressed: () async {
            if (!await confirmAction(context, 'Clear this list?', 'Clear it once someone has looked at each change and made it again where it is needed.', 'Clear')) return;
            final db = ref.read(appDatabaseProvider);
            await db.delete(db.rejectedOps).go();
          },
          child: const Text('Reviewed: clear the list'),
        ),
    ]);
  }
}
