// The call screen on phones and tablets, and the one-time set-up card in Chat. Fictional people.
import 'package:flutter/services.dart' show SystemChannels, rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/notify/os_notifications.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/auth/domain/session.dart';
import 'package:rxpos/features/calls/application/call_controller.dart';
import 'package:rxpos/features/calls/data/phone_calls.dart';
import 'package:rxpos/features/calls/domain/rtc_peer.dart';
import 'package:rxpos/features/calls/presentation/call_setup.dart';

import '../app_on_screen.dart';
import '../shots.dart';

class _Calls extends CallController {
  @override
  CallState? build() => null;
  // ignore: use_setters_to_change_properties
  void put(CallState? c) => state = c;
  @override
  void hangup() => state = null;
}

class _Phone extends PhoneCalls {
  final asked = <String>[];
  @override
  bool get here => true;
  @override
  Future<bool> canFullScreen() async => false;
  @override
  Future<void> askFullScreen() async => asked.add('full screen');
  @override
  Future<void> askHeadset() async => asked.add('headset');
}

class _Notify implements OsNotify {
  _Notify(this.asked);
  final List<String> asked;
  @override
  Future<String> permission() async => 'default';
  @override
  Future<String> ask() async {
    asked.add('notifications');
    return 'granted';
  }

  @override
  Stream<String> get tapped => const Stream.empty();
  @override
  Future<void> show(int id, String title, String body, {int? count, String? to}) async {}
  @override
  Future<void> clear() async {}
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  const sizes = {'phone': Size(360, 640), 'wide': Size(640, 360), 'tablet': Size(1180, 820)};
  const places = ['earpiece', 'speaker', 'wired-headset', 'bluetooth'];

  for (final size in sizes.entries) {
    testWidgets('the call screen fits: ${size.key}', (t) async {
      final app = AppOnScreen(t), calls = _Calls();
      await app.open('/chat', size: size.value, overrides: [callProvider.overrideWith(() => calls)]);
      const c = CallState(id: 'c', peerId: 'mu-u2', peerName: 'Benjamin Okello Sample', dir: 'in', status: 'ringing');
      final states = {
        'ringing': c,
        'live': CallState(id: 'c', peerId: 'mu-u2', peerName: 'Benjamin Okello Sample', dir: 'out', status: 'live', muted: true, startedAt: DateTime.now(), output: 'speaker', outputs: places),
        'failed': c.copyWith(status: 'failed', reason: failReason(relay: false, started: false)),
      };
      for (final big in [false, true]) {
        t.platformDispatcher.textScaleFactorTestValue = big ? 2 : 1;
        addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
        for (final s in states.entries) {
          calls.put(s.value);
          await app.settle(3);
          expect(t.takeException(), isNull, reason: '${s.key}, large text $big');
          expect(find.byKey(const Key('call-screen')), findsOneWidget);
          if (!big) await shot(t, 'call-${s.key}-${size.key}');
          if (!big && s.key == 'failed') {
            String? copied;
            t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
              if (m.method == 'Clipboard.setData') copied = '${(m.arguments as Map)['text']}';
              return null;
            });
            await t.ensureVisible(find.byKey(const Key('call-report')));
            await t.tap(find.byKey(const Key('call-report')));
            await app.settle(6);
            expect(copied, allOf(contains('RxPOS call report'), isNot(contains('Benjamin'))));
          }
        }
      }
      t.platformDispatcher.clearTextScaleFactorTestValue();
      // small, to use RxPOS meanwhile; the call goes on
      calls.put(states['live']);
      await app.settle(3);
      await t.ensureVisible(find.byKey(const Key('call-make-small')));
      await t.tap(find.byKey(const Key('call-make-small')));
      await app.settle(3);
      expect([find.byKey(const Key('call-screen')).evaluate().length, find.byKey(const Key('call-small')).evaluate().length], [0, 1]);
      expect(t.takeException(), isNull);
      await shot(t, 'call-small-${size.key}');
      await t.tap(find.textContaining('Benjamin Okello Sample,'));
      await app.settle(3);
      expect(find.byKey(const Key('call-screen')), findsOneWidget);
      // answered on a locked phone: no way into the pharmacy from the call
      calls.put(states['live']!.copyWith(locked: true));
      await app.settle(3);
      expect(find.byKey(const Key('call-make-small')), findsNothing);
      calls.put(null);
      await app.close();
    });
  }

  testWidgets('"Set up calls on this phone" asks for everything once, and then goes away', (t) async {
    final app = AppOnScreen(t), phone = _Phone();
    await app.open('/chat', size: const Size(360, 640), overrides: [
      callProvider.overrideWith(_Calls.new),
      phoneCallsProvider.overrideWithValue(phone),
      osNotifyProvider.overrideWithValue(_Notify(phone.asked)),
      askMicrophoneProvider.overrideWithValue(() async {
        phone.asked.add('microphone');
        return true;
      }),
    ]);
    expect(find.byKey(const Key('call-setup')), findsNothing, reason: 'made-up data has no calls');
    final s = app.container.read(sessionControllerProvider).value!;
    (app.container.read(sessionControllerProvider.notifier) as dynamic).state = AsyncData<Session?>(Session.fromJson({...s.toJson(), 'token': 'u.x', 'madeUp': false}));
    await app.until(find.byKey(const Key('call-setup')));
    await shot(t, 'call-setup');
    await t.tap(find.byKey(const Key('call-setup-go')));
    await app.settle();
    expect(phone.asked, ['notifications', 'microphone', 'headset', 'full screen']);
    expect(find.byKey(const Key('call-setup')), findsNothing);
    expect(app.container.read(deviceValueProvider(callSetupKey)).value, 'done');
    await app.close();
  });
}
