// "Set up calls on this phone": the permissions a call needs, asked once and beforehand. A locked phone can't ask, so a
// call answered there without the microphone would fail. Shown on top of Chat until the person has chosen.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:record/record.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/notify/os_notifications.dart';
import '../../auth/application/session_controller.dart';
import '../data/phone_calls.dart';

const callSetupKey = 'calls-setup';

/// Android's microphone question; true when RxPOS may use it.
final askMicrophoneProvider = Provider<Future<bool> Function()>((_) => () async {
      final r = AudioRecorder();
      try {
        return await r.hasPermission();
      } finally {
        await r.dispose();
      }
    });

Future<void> setUpCalls(BuildContext context, WidgetRef ref) async {
  final phone = ref.read(phoneCallsProvider), done = ref.read(deviceValueProvider(callSetupKey).notifier);
  final tell = ScaffoldMessenger.maybeOf(context);
  final notices = await ref.read(osNotifyProvider).ask().catchError((Object _) => 'denied');
  final microphone = await ref.read(askMicrophoneProvider)().catchError((Object _) => false);
  await phone.askHeadset();
  await done.set('done');
  if (!microphone || notices != 'granted') {
    tell?.showSnackBar(SnackBar(content: Text('Calls need ${[if (!microphone) 'the microphone', if (notices != 'granted') 'notifications'].join(' and ')}: phone Settings → Apps → RxPOS → Permissions.')));
  }
  // Android's own page, last: without it a call still rings loudly as a notification with the same two buttons
  if (!await phone.canFullScreen()) await phone.askFullScreen();
}

class CallSetupCard extends ConsumerWidget {
  const CallSetupCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(sessionControllerProvider).value, asked = ref.watch(deviceValueProvider(callSetupKey));
    if (s == null || !s.token.startsWith('u.') || !ref.watch(phoneCallsProvider).here || !asked.hasValue || asked.value != null) return const SizedBox.shrink();
    return Container(
      key: const Key('call-setup'),
      color: Theme.of(context).colorScheme.secondaryContainer,
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Set up calls on this phone', style: Theme.of(context).textTheme.titleSmall),
        const SizedBox(height: 4),
        const Text('Allow notifications and the microphone, and let a call fill the screen when the phone is locked.'),
        Row(mainAxisAlignment: MainAxisAlignment.end, children: [
          TextButton(onPressed: () => ref.read(deviceValueProvider(callSetupKey).notifier).set('later'), child: const Text('Not now')),
          TextButton(key: const Key('call-setup-go'), onPressed: () => setUpCalls(context, ref), child: const Text('Set up')),
        ]),
      ]),
    );
  }
}
