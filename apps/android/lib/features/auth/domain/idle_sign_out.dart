// The pharmacy's idle sign-out (src/idlesignout.ts, the owner's choice of 29 Nov 2026): a shared till signs itself out
// after the time an administrator picked (Off until then). A full sign-out, never a lock screen.
const idleSignOutChoices = [(0, 'Off'), (15, 'After 15 minutes'), (30, 'After 30 minutes'), (60, 'After 1 hour'), (120, 'After 2 hours'), (240, 'After 4 hours')];

/// Seconds of warning on screen before it signs out.
const idleCountdown = 10;

/// The pharmacy's idle sign-out in minutes: 0 = off (the default), else one of the choices.
int idleSignOutMinutes(Object? setting) {
  final m = num.tryParse('${setting ?? ''}') ?? 0;
  return idleSignOutChoices.any((c) => c.$1 == m) ? m.toInt() : 0;
}

/// Whether to sign out now: on, idle for the whole time, and nothing in progress.
bool shouldSignOut({required int minutes, required Duration idle, required bool busy}) => minutes > 0 && idle >= Duration(minutes: minutes) && !busy;
