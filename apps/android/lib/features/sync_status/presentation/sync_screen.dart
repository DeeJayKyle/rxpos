import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/presentation/widgets.dart' show PageHead;
import '../../../core/data/pharmacy_providers.dart' show roleLabel;
import '../../../core/rules/show_date.dart';
import '../../auth/application/session_controller.dart';
import '../application/sync_controller.dart';
import 'refused_list.dart';
import '../../../widgets/ai_system_doctor_card.dart';

/// Sync & storage: the status, changes waiting, changes the cloud refused (kept for review), "Download everything
/// again" and signing out.
class SyncScreen extends ConsumerWidget {
  const SyncScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(syncControllerProvider);
    final session = ref.watch(sessionControllerProvider).value;
    final rejected = ref.watch(refusedProvider).value ?? const [];
    final th = Theme.of(context);
    return ListView(padding: const EdgeInsets.all(16), children: [
      const PageHead(title: 'Sync & storage', inset: true),
      const AiSystemDoctorCard(),
      const SizedBox(height: 12),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(s.label, style: th.textTheme.titleLarge),
            // no internet is not an error: nothing is lost and nothing needs doing
            if (s.state == SyncState.offline)
              const Text('You can keep working. Everything is saved on this device and is sent by itself when the internet is back.')
            else if (s.error != null)
              Text(s.error!, style: TextStyle(color: th.colorScheme.error)),
            Text('Last synced: ${s.lastSync == null ? 'not yet' : showDateTime(s.lastSync!)}'),
            Text('Changes waiting to be sent: ${s.pending}'),
            if (session != null) Text('Signed in as ${session.userName} (${roleLabel(ref, session.role)}) at ${session.pharmacy}'),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: [
              FilledButton.icon(onPressed: () => ref.read(syncControllerProvider.notifier).runNow(), icon: const Icon(Icons.sync), label: const Text('Sync now')),
              OutlinedButton.icon(
                onPressed: () => ref.read(syncControllerProvider.notifier).downloadEverything(),
                icon: const Icon(Icons.cloud_download_outlined), label: const Text('Download everything again'),
              ),
              TextButton.icon(onPressed: () => ref.read(sessionControllerProvider.notifier).signOut(), icon: const Icon(Icons.logout), label: const Text('Sign out')),
            ]),
          ]),
        ),
      ),
      const SizedBox(height: 12),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Changes that were not accepted (${rejected.length})', style: th.textTheme.titleMedium),
            Text(rejected.isEmpty ? 'None: everything sent was accepted.' : 'Look at each one, and make it again where it is needed.'),
            const RefusedList(),
          ]),
        ),
      ),
    ]);
  }
}
