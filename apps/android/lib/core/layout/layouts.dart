// How each person has arranged their tables and tabs (src/layoutsync.tsx, src/tablekit.tsx, useSort in src/ui.tsx): the
// columns' order, widths and which are hidden, what each list is sorted by, and the tabs' order. Kept on this phone for
// each person, and copied to their own record prefs "u:<user id>", so it follows them to today's app and back. The
// newest layout wins. The names are today's: "sales", "inventory", "purchases", "crud:<table>", "t:<table>", "hub:<name>".
import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' show immutable;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/application/session_controller.dart';
import '../data/device_settings.dart';
import '../data/pharmacy_providers.dart';
import '../data/record_store.dart';
import '../rules/js.dart';

const layoutParts = ['columns', 'sorts', 'tabs'];
/// 1.62: the pages on the phone's bottom bar (core/rules/landing.dart chosenTabs), beside them in the same record
const barPart = 'bottomBar';

@immutable
class Layouts {
  const Layouts([this.all = const {}]);
  /// {columns, sorts, tabs, layoutAt}, everything in it kept as it came: another app may know tables this one doesn't
  final Rec all;

  Rec of(String part, String key) => rec(rec(all[part])[key]);
  num get at => num0(all['layoutAt']);
  /// the chosen pages of the bottom bar; empty: the standard one
  List<String> get bar => [for (final p in all[barPart] is List ? all[barPart] as List : const []) if (p is String && p.isNotEmpty) p];
  bool get empty => bar.isEmpty && layoutParts.every((p) => rec(all[p]).isEmpty);
  Rec get parts => {for (final p in layoutParts) p: rec(all[p]), barPart: bar.isEmpty ? null : bar};
  /// a record kept by an older version has no word of the bottom bar: this phone's stays
  Layouts knowing(Layouts here) => all.containsKey(barPart) ? this : Layouts({...all, barPart: here.all[barPart]});
  Layouts withBar(List<String> v, {required int now}) => Layouts({...all, barPart: v.isEmpty ? null : v, 'layoutAt': now > at ? now : at + 1});
  bool same(Layouts o) => _same(parts, o.parts);

  /// a change is always newer than what it changes, even when this phone's clock is behind
  Layouts put(String part, String key, Rec value, {required int now}) => Layouts({
        ...all,
        part: {...rec(all[part]), key: value},
        'layoutAt': now > at ? now : at + 1,
      });

  static bool _same(Object? a, Object? b) => switch ((a, b)) {
        (final Map<Object?, Object?> x, final Map<Object?, Object?> y) => x.length == y.length && x.entries.every((e) => y.containsKey(e.key) && _same(e.value, y[e.key])),
        (final List<Object?> x, final List<Object?> y) => x.length == y.length && x.indexed.every((e) => _same(e.$2, y[e.$1])),
        _ => a == b,
      };
}

enum LayoutStep { nothing, take, send }

/// This phone's layout beside the one kept with the person: take theirs, send this one, or leave both
LayoutStep layoutStep(Layouts here, Layouts? kept) {
  if (kept == null) return here.empty ? LayoutStep.nothing : LayoutStep.send;
  if (here.same(kept.knowing(here))) return LayoutStep.nothing;
  return here.at > kept.at ? LayoutStep.send : LayoutStep.take;
}

class LayoutsNotifier extends AsyncNotifier<Layouts> {
  @override
  Future<Layouts> build() async {
    final who = await ref.watch(sessionControllerProvider.selectAsync((s) => s?.userId ?? ''));
    if (!ref.mounted) return const Layouts();
    _key = 'layouts:$who';
    try {
      return await _withOldBar(Layouts(rec(jsonDecode(await ref.read(deviceValueProvider(_key).future) ?? '{}'))));
    } on FormatException {
      return const Layouts();
    }
  }

  /// until Build 33 the bottom bar was kept with the phone: what was chosen there stays
  Future<Layouts> _withOldBar(Layouts l) async {
    if (l.all.containsKey(barPart)) return l;
    final old = (await ref.read(deviceValueProvider(barPart).future) ?? '').split(',').where((p) => p.trim().isNotEmpty).toList();
    return old.isEmpty ? l : Layouts({...l.all, barPart: old});
  }

  String _key = '';

  Future<void> _keep(Layouts l) async {
    state = AsyncData(l);
    await ref.read(deviceValueProvider(_key).notifier).set(jsonEncode(l.all));
  }

  Future<void> change(String part, String key, Rec value) async => _keep((await future).put(part, key, value, now: DateTime.now().millisecondsSinceEpoch));

  Future<void> setBar(List<String> v) async => _keep((await future).withBar(v, now: DateTime.now().millisecondsSinceEpoch));

  /// the person's layout from another device
  Future<void> take(Layouts l) async => _keep(Layouts({...l.knowing(await future).parts, 'layoutAt': l.at}));
}

final layoutsProvider = AsyncNotifierProvider<LayoutsNotifier, Layouts>(LayoutsNotifier.new);

/// One table's columns, one list's sort or one strip of tabs; {} until something was changed
final layoutProvider = Provider.family<Rec, (String, String)>((ref, k) => (ref.watch(layoutsProvider).value ?? const Layouts()).of(k.$1, k.$2));

/// Keeps the person's layout the same here and in their record while they are signed in (the app shell watches it).
/// Sent a moment after the last change, so moving several columns is one write.
final layoutSyncProvider = Provider<void>((ref) {
  final who = ref.watch(sessionControllerProvider.select((s) => s.value?.userId ?? ''));
  if (who.isEmpty) return;
  final id = 'u:$who';
  Timer? timer;
  ref.onDispose(() => timer?.cancel());
  Layouts? here() => ref.read(layoutsProvider).value;
  (bool, Layouts?) kept() {
    final rows = ref.read(tableProvider('prefs')).value;
    final r = rows?.where((x) => x['id'] == id).firstOrNull;
    return (rows != null, r == null ? null : Layouts(r));
  }

  void look() {
    final (known, theirs) = kept();
    final mine = here();
    timer?.cancel();
    if (!known || mine == null) return;
    switch (layoutStep(mine, theirs)) {
      case LayoutStep.nothing:
        break;
      case LayoutStep.take:
        unawaited(ref.read(layoutsProvider.notifier).take(theirs!));
      case LayoutStep.send:
        timer = Timer(Duration(milliseconds: theirs == null ? 3000 : 1500), () async {
          final now = here();
          if (now == null || layoutStep(now, kept().$2) != LayoutStep.send) return;
          await ref.read(recordStoreProvider).update((d) async => d.put('prefs', {'id': id, 'userId': who, ...now.parts, 'layoutAt': now.at}));
        });
    }
  }

  ref.listen(layoutsProvider, (_, _) => look(), fireImmediately: true);
  ref.listen(tableProvider('prefs'), (_, _) => look(), fireImmediately: true);
});

/// What a list is sorted by: a column's id ('' for the list's own order) and which way
typedef TableSort = ({String by, bool down});

TableSort tableSort(WidgetRef ref, String key, {String by = '', bool down = false}) {
  final r = ref.watch(layoutProvider(('sorts', key)));
  if (r.isEmpty) return (by: by, down: down);
  return (by: '${r['by'] ?? ''}', down: num0(r['dir']) == -1);
}

void setTableSort(WidgetRef ref, String key, String by, {required bool down}) =>
    unawaited(ref.read(layoutsProvider.notifier).change('sorts', key, {'by': by.isEmpty ? null : by, 'dir': down ? -1 : 1}));

/// [keys] in the person's order, without the ones they hid; [open] always shows
({List<String> shown, int hidden, bool changed}) orderedTabs(Rec saved, List<String> keys, String open) {
  final order = [for (final x in (saved['order'] as List?) ?? const []) '$x'], hidden = {for (final x in (saved['hidden'] as List?) ?? const []) '$x'};
  final all = [...order.where(keys.contains), ...keys.where((k) => !order.contains(k))];
  final shown = [for (final k in all) if (k == open || !hidden.contains(k)) k];
  return (shown: shown, hidden: all.length - shown.length, changed: order.isNotEmpty || hidden.isNotEmpty);
}

/// The saved order after moving [key] to where [to] stands (dropped on it)
List<String> moved(List<String> order, String key, String to) {
  if (key == to || !order.contains(key) || !order.contains(to)) return order;
  final from = order.indexOf(key), at = order.indexOf(to), rest = [...order]..remove(key);
  return rest..insert(rest.indexOf(to) + (from < at ? 1 : 0), key);
}
