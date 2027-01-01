// Top bar pieces (src/App.jsx): the live clock with where this device's work stands, the "No internet connection"
// banner, and the branch this device works as. The search is features/search.
import 'package:rxpos/core/theme/themes.dart' show TonesOfContext;
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/branches/presentation/working_branch.dart';
import '../../features/sync_status/application/sync_controller.dart';
import '../data/pharmacy_providers.dart';

String _hms(DateTime d) => [d.hour, d.minute, d.second].map((v) => v.toString().padLeft(2, '0')).join(':');
const _wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], _mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// Live clock plus where this device's work stands: Offline (with how many changes are waiting), Syncing, a count of
/// changes waiting, Synced, or Needs attention. The tooltip says why; tapping tries again (or opens Sync & storage).
class ClockPill extends ConsumerStatefulWidget {
  const ClockPill({super.key, this.compact = false, this.date = true});
  final bool compact, date;
  @override
  ConsumerState<ClockPill> createState() => _ClockPillState();
}

class _ClockPillState extends ConsumerState<ClockPill> {
  late Timer _t;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _now = DateTime.now()));
  }

  @override
  void dispose() {
    _t.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(syncControllerProvider);
    final attention = s.state == SyncState.needsAttention || s.state == SyncState.signInAgain || s.rejected > 0;
    final color = attention
        ? Theme.of(context).colorScheme.error
        : s.state == SyncState.offline
            ? context.tones.warn
            : s.state == SyncState.syncing || s.pending > 0
                ? Theme.of(context).colorScheme.primary
                : context.tones.ok;
    String time(String? iso) {
      final d = DateTime.tryParse(iso ?? '')?.toLocal();
      return d == null ? '' : _hms(d);
    }

    final tip = s.state == SyncState.signInAgain
        ? 'Signed out of the cloud: sign in again'
        : s.rejected > 0
            ? '${s.rejected} change${s.rejected == 1 ? ' was' : 's were'} not accepted. Tap to see which, and why'
            : s.state == SyncState.needsAttention
                ? '${s.error ?? 'Sync needs attention'}${s.pending > 0 ? ' · ${s.pending} change(s) waiting, kept on this device' : ''}'
                : s.state == SyncState.offline
                    ? 'Offline: your work is saved on this device${s.pending > 0 ? ' (${s.pending} change(s) waiting)' : ''} and goes up when the internet is back'
                    : s.lastSync != null
                        ? '${s.pending > 0 ? '${s.pending} change(s) on their way · ' : ''}Up to date ${time(s.lastSync)}'
                        : 'Connecting…';
    // the owner's request (17 Nov 2026): no sync button while all is well; it shows when the device is offline or
    // something needs the person (refused changes, sign in again). F5 and the account menu's Sync now still sync.
    if (!attention && s.state != SyncState.offline) {
      // since 27 Nov 2026 (the owner's pick): quietly in sight where there is room, "Synced 14:05", never with seconds
      final at = DateTime.tryParse(s.lastSync ?? '')?.toLocal();
      if (widget.compact || at == null || s.state == SyncState.signedOut) return const SizedBox.shrink(key: Key('clock-pill-hidden'));
      String two(int n) => '$n'.padLeft(2, '0');
      return Tooltip(
        message: tip,
        child: Row(key: const Key('synced-at'), mainAxisSize: MainAxisSize.min, children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: context.tones.ok, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Text('Synced ${two(at.hour)}:${two(at.minute)}', style: Theme.of(context).textTheme.bodySmall),
        ]),
      );
    }
    final label = s.rejected > 0 ? 'Needs attention' : s.label;
    // on a phone the dot alone (its colour says it; the words are in the tooltip and read out), so the pharmacy name fits
    final dotOnly = widget.compact && MediaQuery.sizeOf(context).width < 480;
    return Semantics(
      label: 'Sync: $label',
      child: Tooltip(
      message: dotOnly ? '$label · $tip' : tip,
      child: InkWell(
        key: const Key('clock-pill'),
        borderRadius: BorderRadius.circular(20),
        onTap: () => attention ? context.go('/sync') : ref.read(syncControllerProvider.notifier).runNow(),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(20), border: Border.all(color: color.withValues(alpha: .5))),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Container(width: dotOnly ? 10 : 8, height: dotOnly ? 10 : 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
            if (!dotOnly) ...[
              const SizedBox(width: 6),
              Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12)),
            ],
            if (!widget.compact) ...[
              const SizedBox(width: 8),
              Text(_hms(_now), style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()], fontSize: 12)),
              if (widget.date) ...[
                const SizedBox(width: 6),
                Text('${_wd[_now.weekday - 1]} ${_now.day} ${_mo[_now.month - 1]}', style: Theme.of(context).textTheme.bodySmall),
              ],
            ],
          ]),
        ),
      ),
      ),
    );
  }
}

/// A strip under the top bar while the internet is down: the work is saved here and goes up later. Back online, it
/// says "All sent" for 3 s once everything has gone (UI batch 3, F4, as src/App.jsx OfflineBanner).
class OfflineBanner extends ConsumerStatefulWidget {
  const OfflineBanner({super.key});
  @override
  ConsumerState<OfflineBanner> createState() => _OfflineBannerState();
}

class _OfflineBannerState extends ConsumerState<OfflineBanner> {
  bool _wasOff = false, _back = false;
  Timer? _hide;
  @override
  void dispose() {
    _hide?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(syncControllerProvider);
    if (s.state == SyncState.offline) {
      _wasOff = true;
      _back = false;
    } else if (_wasOff) {
      _wasOff = false;
      _back = true;
    }
    if (s.state != SyncState.offline) {
      if (!_back) return const SizedBox.shrink();
      final sent = s.state == SyncState.synced && s.pending == 0;
      if (sent && _hide == null) {
        _hide = Timer(const Duration(seconds: 3), () {
          _hide = null;
          if (mounted) setState(() => _back = false);
        });
      }
      return Material(
        key: const Key('all-sent-banner'),
        color: (sent ? context.tones.ok : context.tones.info).withValues(alpha: .14),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          child: Text(sent ? 'All sent' : 'Back online · sending ${s.pending} change${s.pending == 1 ? '' : 's'}…',
              textAlign: TextAlign.center, style: TextStyle(fontWeight: FontWeight.w700, color: sent ? context.tones.ok : null)),
        ),
      );
    }
    return Material(
      key: const Key('offline-banner'),
      color: context.tones.warnSoft,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        child: Row(children: [
          Icon(Icons.wifi_off, size: 18, color: context.tones.warn),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              'No internet connection. Keep working: everything is saved on this device${s.pending > 0 ? ' (${s.pending} change${s.pending == 1 ? '' : 's'} waiting)' : ''} and goes up when the internet is back.',
              style: TextStyle(color: context.tones.warn),
            ),
          ),
          TextButton(onPressed: s.trying ? null : () => ref.read(syncControllerProvider.notifier).runNow(), child: Text(s.trying ? 'Trying…' : 'Try again')),
        ]),
      ),
    );
  }
}

/// A change made here was not accepted (a closed day, say): said on every page until it is looked at or put away.
class RefusedNotice extends ConsumerStatefulWidget {
  const RefusedNotice({super.key});
  @override
  ConsumerState<RefusedNotice> createState() => _RefusedNoticeState();
}

class _RefusedNoticeState extends ConsumerState<RefusedNotice> {
  int _seen = 0;
  @override
  Widget build(BuildContext context) {
    final n = ref.watch(syncControllerProvider.select((s) => s.rejected));
    if (n < _seen) _seen = n;
    if (n <= _seen || GoRouterState.of(context).uri.path == '/sync') return const SizedBox.shrink();
    return Material(
      key: const Key('refused-notice'),
      color: context.tones.warnSoft,
      child: Padding(
        padding: const EdgeInsets.only(left: 16),
        child: Row(children: [
          Icon(Icons.report_outlined, size: 18, color: context.tones.warn),
          const SizedBox(width: 10),
          Expanded(child: Text('$n change${n == 1 ? ' was' : 's were'} not accepted.', style: TextStyle(color: context.tones.warn, fontWeight: FontWeight.w700))),
          TextButton(onPressed: () => context.go('/sync'), child: const Text('See why')),
          IconButton(tooltip: 'Put away', onPressed: () => setState(() => _seen = n), icon: const Icon(Icons.close, size: 18)),
        ]),
      ),
    );
  }
}

/// The branch this device works as, when the pharmacy has more than one (opens Branches & Transfers).
class BranchPill extends ConsumerWidget {
  const BranchPill({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final branches = ref.watch(tableProvider('branches')).value ?? const [];
    final d = ref.watch(pharmacyProvider).value;
    if (d == null || branches.length < 2) return const SizedBox.shrink();
    final name = '${branches.where((b) => b['id'] == d.branch).firstOrNull?['name'] ?? (d.branch == 'main' ? 'Main' : d.branch)}';
    return Tooltip(
      message: 'The branch you are working at: tap to change',
      child: ActionChip(key: const Key('branch-pill'), avatar: const Icon(Icons.store_mall_directory_outlined, size: 16), label: Text(name), onPressed: () => chooseBranch(context)),
    );
  }
}

/// The first sign-in on a device downloads the whole pharmacy: progress instead of empty screens (src/App.jsx
/// FirstDownload). Shown while that first download runs and the medicine list is still small.
class FirstDownload extends ConsumerWidget {
  const FirstDownload({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(syncControllerProvider);
    final d = ref.watch(pharmacyProvider).value;
    // stage 2 of the faster sync: once the core (medicines, stock, clients, staff) is in, the app is ready to use
    if (!(s.first && s.state == SyncState.syncing) || s.history || (d != null && d.products.length > 50)) {
      return const SizedBox.shrink();
    }
    final name = d == null || d.settings.name == 'My Pharmacy' ? 'your pharmacy' : d.settings.name;
    final t = Theme.of(context);
    return Positioned.fill(
      child: ColoredBox(
        key: const Key('first-download'),
        color: t.colorScheme.surface.withValues(alpha: .96),
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const CircularProgressIndicator(),
              const SizedBox(height: 16),
              Text('Setting up $name on this device…', textAlign: TextAlign.center, style: t.textTheme.titleLarge),
              const SizedBox(height: 8),
              Text(s.progress ?? 'Downloading medicines, stock and staff. This happens only once.', textAlign: TextAlign.center, style: t.textTheme.bodyMedium),
            ]),
          ),
        ),
      ),
    );
  }
}

/// While a full download brings the older records (stage 2 of the faster sync): say that reports may still grow
/// (src/App.jsx HistoryLoading).
class HistoryLoading extends ConsumerWidget {
  const HistoryLoading({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(syncControllerProvider);
    if (!(s.history && s.state == SyncState.syncing)) return const SizedBox.shrink();
    final t = Theme.of(context);
    return Positioned(
      left: 16, right: 16, bottom: 12,
      child: IgnorePointer(
        child: Center(
          child: Material(
            key: const Key('history-loading'),
            elevation: 3,
            color: t.colorScheme.surfaceContainerHigh,
            shape: const StadiumBorder(),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: Semantics(
                liveRegion: true,
                child: Text('${s.progress ?? 'Downloading older records…'} · sales history and reports fill in as they arrive; selling and stock are ready',
                    textAlign: TextAlign.center, style: t.textTheme.bodySmall),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
