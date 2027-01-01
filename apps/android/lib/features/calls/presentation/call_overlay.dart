// The call screen (src/calls.tsx), over everything the app shows, so a locked phone shows the call and nothing else of
// the pharmacy. It says who, and "Ringing…" or the call's length; Answer and Decline for an incoming call; Mute, where
// the sound goes and Hang up during one. A call going on can be made small, to use the till meanwhile. One that failed
// stays with its reason and the other ways to reach the person.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../extras/domain/extras.dart';
import '../application/call_controller.dart';
import '../domain/rtc_peer.dart';

class CallOverlay extends ConsumerStatefulWidget {
  const CallOverlay({super.key, required this.child});
  final Widget child;

  @override
  ConsumerState<CallOverlay> createState() => _CallOverlayState();
}

class _CallOverlayState extends ConsumerState<CallOverlay> {
  Timer? _tick;
  StreamSubscription<CallNotice>? _notices;
  /// the call made small
  String _small = '';

  @override
  void initState() {
    super.initState();
    _notices = ref.read(callProvider.notifier).notices.listen((n) {
      if (!mounted) return;
      final scheme = Theme.of(context).colorScheme;
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(SnackBar(content: Text(n.text), backgroundColor: n.warn ? scheme.error : null));
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    _notices?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = ref.watch(callProvider);
    final live = c?.status == 'live';
    if (live && _tick == null) {
      _tick = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
    } else if (!live && _tick != null) {
      _tick!.cancel();
      _tick = null;
    }
    final secs = c?.startedAt == null ? 0 : DateTime.now().difference(c!.startedAt!).inSeconds;
    final small = c != null && c.active && c.status != 'ringing' && !c.locked && _small == c.id;
    return Column(children: [
      if (small) _SmallCall(call: c, secs: secs, onOpen: () => setState(() => _small = ''), onHangUp: ref.read(callProvider.notifier).hangup),
      Expanded(
        child: Stack(children: [
          // under a full call screen nothing can be pressed or read out
          ExcludeSemantics(excluding: c != null && !small, child: widget.child),
          if (c != null && !small) Positioned.fill(child: _CallPage(call: c, secs: secs, onSmall: () => setState(() => _small = c.id))),
        ]),
      ),
    ]);
  }
}

class _SmallCall extends StatelessWidget {
  const _SmallCall({required this.call, required this.secs, required this.onOpen, required this.onHangUp});
  final CallState call;
  final int secs;
  final VoidCallback onOpen, onHangUp;

  @override
  Widget build(BuildContext context) => Material(
        key: const Key('call-small'),
        color: context.tones.ok,
        child: Row(children: [
          Expanded(
            child: InkWell(
              onTap: onOpen,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                child: Text('${call.peerName}, ${callLabel(call, secs)}', maxLines: 1, overflow: TextOverflow.ellipsis,
                    semanticsLabel: 'On a call with ${call.peerName}. Open the call', style: TextStyle(color: context.tones.surface, fontWeight: FontWeight.w700)),
              ),
            ),
          ),
          TextButton.icon(
            key: const Key('call-small-end'),
            style: TextButton.styleFrom(foregroundColor: context.tones.surface, minimumSize: const Size(48, 48)),
            onPressed: onHangUp,
            icon: const Icon(Icons.call_end),
            label: const Text('Hang up'),
          ),
          const SizedBox(width: 8),
        ]),
      );
}

class _CallPage extends ConsumerWidget {
  const _CallPage({required this.call, required this.secs, required this.onSmall});
  final CallState call;
  final int secs;
  final VoidCallback onSmall;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = call, t = Theme.of(context), scheme = t.colorScheme, tones = context.tones, calls = ref.read(callProvider.notifier);
    final initials = c.peerName.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0]).join().toUpperCase();
    final ringingIn = c.dir == 'in' && c.status == 'ringing';
    // no tooltips or menus here: the screen is outside the pages, so it has nothing to hang them on
    Widget btn(String label, IconData icon, VoidCallback onTap, {Color? color, bool on = false}) => MergeSemantics(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            SizedBox.square(
              dimension: 68,
              child: FilledButton(
                key: Key('call-$label'),
                style: FilledButton.styleFrom(
                  shape: const CircleBorder(),
                  padding: EdgeInsets.zero,
                  backgroundColor: color ?? (on ? scheme.primary : scheme.surfaceContainerHighest),
                  foregroundColor: color != null ? Colors.white : on ? scheme.onPrimary : scheme.onSurface,
                ),
                onPressed: onTap,
                child: Icon(icon, size: 28),
              ),
            ),
            const SizedBox(height: 8),
            Text(label, style: t.textTheme.labelLarge),
          ]),
        );
    final talking = c.active && !ringingIn;
    return Material(
      key: const Key('call-screen'),
      color: scheme.surface,
      child: SafeArea(
        child: LayoutBuilder(
          builder: (_, box) => SingleChildScrollView(
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight, minWidth: box.maxWidth),
              child: Column(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  Align(
                    alignment: Alignment.centerLeft,
                    child: SizedBox(
                      height: 56,
                      child: talking && !c.locked
                          ? TextButton.icon(key: const Key('call-make-small'), onPressed: onSmall, icon: const Icon(Icons.expand_more), label: const Text('Back to RxPOS'))
                          : null,
                    ),
                  ),
                  Column(children: [
                  // a phone held sideways: the buttons matter more
                  if (box.maxHeight >= 460) ...[
                    CircleAvatar(
                      radius: 56,
                      backgroundColor: scheme.primaryContainer,
                      child: Text(initials, textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 38, fontWeight: FontWeight.w700, color: scheme.onPrimaryContainer)),
                    ),
                    const SizedBox(height: 20),
                  ],
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Text(c.peerName, textAlign: TextAlign.center, style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
                  ),
                  const SizedBox(height: 6),
                  Text(callLabel(c, secs), key: const Key('call-status'), textAlign: TextAlign.center, style: t.textTheme.titleMedium?.copyWith(color: c.weak || c.held ? tones.warn : null)),
                  if (c.muted && c.active) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Muted', style: TextStyle(color: tones.danger, fontWeight: FontWeight.w600))),
                  if (c.status == 'calling' && c.offline && !c.pushed)
                    _Words('${c.peerName} is not online in RxPOS right now: the call reaches them only if they open the app.'),
                  if (c.reason.isNotEmpty) ...[Semantics(liveRegion: true, child: _Words(c.reason)), _OtherWays(peerId: c.peerId, onClose: calls.close)],
                  ]),
                  Column(children: [
                  if (talking && c.outputs.length > 1)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                      child: Wrap(
                        alignment: WrapAlignment.center,
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final o in c.outputs)
                            ChoiceChip(
                              key: Key('call-out-$o'),
                              avatar: Icon(switch (o) { 'speaker' => Icons.volume_up, 'bluetooth' => Icons.bluetooth_audio, 'wired-headset' => Icons.headset, _ => Icons.phone_in_talk }, size: 18),
                              showCheckmark: false,
                              label: Text(outputNames[o] ?? o),
                              selected: c.output == o,
                              onSelected: (_) => calls.sound(o),
                            ),
                        ],
                      ),
                    ),
                  if (ringingIn || talking)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 24, 16, 32),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: ringingIn
                            ? [btn('Decline', Icons.call_end, calls.decline, color: tones.danger), const SizedBox(width: 72), btn('Answer', Icons.call, calls.accept, color: tones.ok)]
                            : [btn(c.muted ? 'Unmute' : 'Mute', c.muted ? Icons.mic_off : Icons.mic, calls.mute, on: c.muted), const SizedBox(width: 72), btn('Hang up', Icons.call_end, calls.hangup, color: tones.danger)],
                      ),
                    ),
                  ]),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

class _Words extends StatelessWidget {
  const _Words(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 0),
        child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 420), child: Text(text, textAlign: TextAlign.center)),
      );
}

/// WhatsApp, a phone call, or Close, after a call that could not be made
class _OtherWays extends ConsumerWidget {
  const _OtherWays({required this.peerId, required this.onClose});
  final String peerId;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final who = (ref.watch(tableProvider('users')).value ?? const []).where((u) => u['id'] == peerId).firstOrNull ?? const <String, Object?>{};
    String of(String k) => '${who[k] ?? ''}'.trim();
    final phone = of('phone').isNotEmpty ? of('phone') : of('whatsapp');
    final wa = normalizePhone(of('whatsapp').isNotEmpty ? of('whatsapp') : phone);
    void go(Uri to, {bool outside = false}) {
      unawaited(launchUrl(to, mode: outside ? LaunchMode.externalApplication : LaunchMode.platformDefault).catchError((Object _) => false));
      onClose();
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
      child: Wrap(alignment: WrapAlignment.center, spacing: 8, runSpacing: 8, children: [
        if (wa.length >= 12) OutlinedButton.icon(onPressed: () => go(Uri.parse(whatsappLink(wa, '')), outside: true), icon: const Icon(Icons.chat_outlined), label: const Text('WhatsApp')),
        if (phone.isNotEmpty) OutlinedButton.icon(onPressed: () => go(Uri.parse('tel:${phone.replaceAll(RegExp(r'[^\d+]'), '')}')), icon: const Icon(Icons.phone), label: const Text('Phone call')),
        TextButton(
          key: const Key('call-report'),
          onPressed: () async {
            final v = await PackageInfo.fromPlatform().then((p) => '${p.version} (${p.buildNumber})', onError: (Object _) => '');
            await Clipboard.setData(ClipboardData(text: ref.read(callProvider.notifier).report.text(v)));
            if (context.mounted) ScaffoldMessenger.maybeOf(context)?.showSnackBar(const SnackBar(content: Text('Call report copied. Paste it in a message to your RxPOS provider.')));
          },
          child: const Text('Copy report'),
        ),
        TextButton(key: const Key('call-close'), onPressed: onClose, child: const Text('Close')),
      ]),
    );
  }
}
