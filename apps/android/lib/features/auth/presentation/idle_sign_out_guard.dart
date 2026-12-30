// Watches for touches and keys, and signs the person out after the pharmacy's idle time (../domain/idle_sign_out.dart).
// It never signs out over a sale with items in it or an open window: it looks again a minute later. The shift stays
// open and held sales stay saved. A phone that slept signs out as it wakes when the time passed meanwhile.
import 'dart:async';

import 'package:clock/clock.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../sales_pos/application/sale_controller.dart';
import '../../shifts/presentation/shift_prompts.dart' show forgetShiftQuestion;
import '../application/session_controller.dart';
import '../domain/idle_sign_out.dart';

class IdleSignOutGuard extends ConsumerStatefulWidget {
  const IdleSignOutGuard({super.key, required this.location, required this.child});
  final String location;
  final Widget child;
  @override
  ConsumerState<IdleSignOutGuard> createState() => _IdleSignOutGuardState();
}

class _IdleSignOutGuardState extends ConsumerState<IdleSignOutGuard> with WidgetsBindingObserver {
  Timer? _check, _tick;
  DateTime _last = clock.now();
  int _minutes = 0, _left = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    HardwareKeyboard.instance.addHandler(_key);
    GestureBinding.instance.pointerRouter.addGlobalRoute(_pointer); // also touches on windows above the page
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    HardwareKeyboard.instance.removeHandler(_key);
    GestureBinding.instance.pointerRouter.removeGlobalRoute(_pointer);
    _check?.cancel();
    _tick?.cancel();
    super.dispose();
  }

  bool _key(KeyEvent e) {
    _touched();
    return false;
  }

  void _pointer(PointerEvent e) {
    if (e is PointerDownEvent || e is PointerScrollEvent) _touched();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _look();
  }

  void _touched() {
    _last = clock.now();
    if (_left > 0) _stopCountdown();
    _arm();
  }

  void _arm([Duration? wait]) {
    _check?.cancel();
    if (_minutes > 0) _check = Timer(wait ?? Duration(minutes: _minutes), _look);
  }

  void _stopCountdown() {
    _tick?.cancel();
    if (mounted) setState(() => _left = 0);
  }

  /// A sale being rung up, or a window (a payment, a question) over the page.
  bool get _busy {
    if (ModalRoute.of(context)?.isCurrent == false) return true;
    if (!widget.location.startsWith('/pos')) return false;
    return ref.read(saleControllerProvider(widget.location.contains('wholesale'))).lines.isNotEmpty;
  }

  Duration get _idle => clock.now().difference(_last);

  void _look() {
    if (!mounted || _minutes == 0 || _left > 0) return;
    if (shouldSignOut(minutes: _minutes, idle: _idle, busy: _busy)) {
      setState(() => _left = idleCountdown);
      _tick?.cancel();
      _tick = Timer.periodic(const Duration(seconds: 1), (_) => _count());
      return;
    }
    final left = Duration(minutes: _minutes) - _idle;
    _arm(left > Duration.zero ? left : const Duration(minutes: 1));
  }

  Future<void> _count() async {
    if (_left > 1) return setState(() => _left--);
    _stopCountdown();
    if (!shouldSignOut(minutes: _minutes, idle: _idle, busy: _busy)) return _look();
    _check?.cancel();
    final me = ref.read(sessionControllerProvider).value;
    if (me == null) return;
    final messenger = ScaffoldMessenger.of(context);
    forgetShiftQuestion(me.userId);
    await ref.read(sessionControllerProvider.notifier).signOut();
    messenger.showSnackBar(SnackBar(content: Text('${me.userName} was signed out: nobody used the till for a while.')));
  }

  @override
  Widget build(BuildContext context) {
    final m = idleSignOutMinutes(ref.watch(settingsProvider).value?.raw['idleSignOut']);
    if (m != _minutes) {
      _minutes = m;
      _arm();
    }
    final t = Theme.of(context);
    return Stack(children: [
      widget.child,
      if (_left > 0)
        Positioned(
          left: 12,
          right: 12,
          top: MediaQuery.paddingOf(context).top + 8,
          child: Semantics(
            liveRegion: true,
            child: Material(
              key: const Key('idle-countdown'),
              color: t.colorScheme.inverseSurface,
              borderRadius: BorderRadius.circular(14),
              elevation: 6,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(children: [
                  Icon(Icons.logout, size: 18, color: t.colorScheme.onInverseSurface),
                  const SizedBox(width: 10),
                  Expanded(child: Text('Signing out in $_left s: nobody has used the till for a while. Touch anything to stay signed in.', style: TextStyle(color: t.colorScheme.onInverseSurface))),
                ]),
              ),
            ),
          ),
        ),
    ]);
  }
}
