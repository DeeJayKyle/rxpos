// The moving parts of the look (src/prolookhost.tsx): the clock's look, checked each minute while one is set, and the look a
// person (or their role) starts on when they sign in.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/application/session_controller.dart';
import '../data/pharmacy_providers.dart';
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

/// Once for each sign-in: the person's own look, else their role's. Without one the device keeps its look.
final signInLookProvider = Provider<void>((ref) {
  final id = ref.watch(sessionControllerProvider.select((s) => s.value?.userId));
  if (id == null) return;
  var done = false;
  void look() {
    if (done) return;
    final user = ref.read(tableProvider('users')).value?.where((u) => u['id'] == id).firstOrNull;
    if (user == null || !ref.read(pharmacyProvider).hasValue) return;
    done = true;
    final want = lookForUser(user, ref.read(settingsProvider).value?.raw['lookByRole'], mine: true);
    if (want.isEmpty || want == ref.read(lookProvider).value?.theme) return;
    unawaited(Future(() => ref.mounted ? ref.read(lookProvider.notifier).pick(want) : null));
  }

  ref.listen(tableProvider('users'), (_, _) => look(), fireImmediately: true);
  ref.listen(pharmacyProvider, (_, _) => look(), fireImmediately: true);
});
