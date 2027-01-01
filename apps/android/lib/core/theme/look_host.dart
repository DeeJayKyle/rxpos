// The moving parts of the look (src/prolookhost.tsx): the clock's look, checked each minute while one is set, and the look a
// person (or their role) starts on when they sign in.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/application/session_controller.dart';
import '../data/pharmacy_providers.dart';
import '../data/record_store.dart';
import 'theme_choice.dart';

/// The time the look is worked out for (a test puts its own here).
final lookClockProvider = Provider<DateTime Function()>((ref) => DateTime.now);

/// Ticks each minute while a look goes by the clock; still otherwise.
class LookMinute extends Notifier<DateTime> {
  @override
  DateTime build() {
    final now = ref.watch(lookClockProvider);
    if (ref.watch(lookProvider.select((l) => l.value?.schedule.active ?? false))) {
      final t = Timer.periodic(const Duration(minutes: 1), (_) => state = now());
      ref.onDispose(t.cancel);
    }
    return now();
  }
}

final lookMinuteProvider = NotifierProvider<LookMinute, DateTime>(LookMinute.new);

/// The person's own look, else their role's, once for each sign-in (never in the middle of work). Without one the device
/// keeps its look. While they keep their look, a theme picked here goes on their record, so the next till has it.
final signInLookProvider = Provider<void>((ref) {
  final id = ref.watch(sessionControllerProvider.select((s) => s.value?.userId));
  if (id == null) return;
  String? last; // what their record asked for at sign-in, or what this phone put there since
  Timer? send;
  ref.onDispose(() => send?.cancel());
  Map<String, Object?>? me() => ref.read(tableProvider('users')).value?.where((u) => u['id'] == id).firstOrNull;
  void look() {
    if (last != null) return;
    final user = me();
    if (user == null || !ref.read(pharmacyProvider).hasValue) return;
    final want = last = lookForUser(user, ref.read(settingsProvider).value?.raw['lookByRole'], mine: true);
    if (want.isEmpty || want == ref.read(lookProvider).value?.theme) return;
    unawaited(Future(() => ref.mounted ? ref.read(lookProvider.notifier).pick(want) : null));
  }

  ref.listen(tableProvider('users'), (_, _) => look(), fireImmediately: true);
  ref.listen(pharmacyProvider, (_, _) => look(), fireImmediately: true);
  ref.listen(lookProvider.select((l) => l.value?.theme), (was, theme) {
    send?.cancel();
    if (was == null || theme == null || last == null || theme == last) return;
    send = Timer(const Duration(milliseconds: 1500), () async {
      final user = me();
      if (user == null || user['look'] == null) return;
      last = theme;
      // it is on their record already: sent again later it could only overwrite a newer choice made on another device
      if (lookForUser(user, null, mine: true) == theme) return;
      await ref.read(recordStoreProvider).update((d) async => d.put('users', {...user, 'look': keptLook(theme)}));
    });
  });
});
