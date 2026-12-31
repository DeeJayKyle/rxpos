// "Deleted · Undo" in place of a question, for the everyday lists where nothing hangs on one row (src/components/CrudPage.tsx,
// 1.46): formulations and expense categories. The row leaves the list at once; it is deleted, on every device, only when
// the message has gone.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data/record_store.dart';

/// The rows taken off a list whose message still offers Undo
final leavingRowsProvider = NotifierProvider<LeavingRows, Set<String>>(LeavingRows.new);

class LeavingRows extends Notifier<Set<String>> {
  @override
  Set<String> build() => const {};
  void add(String id) => state = {...state, id};
  void drop(String id) => state = {...state}..remove(id);
}

/// Hides row [id] and says "[what] deleted" with Undo; [forGood] deletes it once the message has gone unanswered
void deleteWithUndo(BuildContext context, String id, String what, Future<void> Function(Edit d) forGood) {
  final all = ProviderScope.containerOf(context, listen: false), rows = all.read(leavingRowsProvider.notifier), store = all.read(recordStoreProvider);
  rows.add(id);
  final shown = (ScaffoldMessenger.of(context)..hideCurrentSnackBar()).showSnackBar(SnackBar(
    key: const Key('undo-delete'),
    content: Text('$what deleted'),
    duration: const Duration(seconds: 6),
    persist: false,
    action: SnackBarAction(label: 'Undo', onPressed: () {}),
  ));
  shown.closed.then((why) async {
    if (why != SnackBarClosedReason.action) await store.update(forGood);
    rows.drop(id);
  });
}
