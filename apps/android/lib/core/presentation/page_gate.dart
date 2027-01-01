// A page this person may not open says so, wherever the link came from (NotForYou in src/App.tsx, the audit of
// Dec 2026): the menu leaves such pages out, and a link, a notification or a shortcut stops here.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../features/auth/application/session_controller.dart' show permissionsProvider;
import '../data/pharmacy_providers.dart';
import 'nav.dart';
import 'widgets.dart';

class PageGate extends ConsumerWidget {
  const PageGate({super.key, required this.screen, required this.child});
  final Screen screen;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (screen.permission == null && screen.feature == null) return child;
    final can = ref.watch(permissionsProvider).value;
    if (can == null) return const PageSkeleton(); // the role is still being read: nothing of the page yet
    final d = ref.watch(pharmacyProvider).value;
    final features = d == null ? const {'cashierDesk': false, 'homeDeliveries': false} : menuFeatures(d.features, d.settings.raw, d.branch);
    if (screen.allowed(can, features)) return child;
    if (d == null && screen.allowed(can, const {})) return const PageSkeleton(); // its switch is still being read
    // switched off here, and this person can switch it on: say where instead of "ask your administrator"
    final off = can.contains('settings.manage') && (screen.path == '/deliveries' ? d?.settings.raw['homeDeliveries'] != true : screen.path == '/cashier' && d?.features['cashierDesk'] == true);
    return PageFrame(
      title: screen.label,
      scroll: true,
      child: Card(
        key: const Key('no-access'),
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(screen.path == '/cashier' && d?.features['cashierDesk'] != true
                ? 'The cashier desk is not part of this pharmacy’s plan yet. The RxPOS owner ticks Cashier desk for it in the Owner Console; then an administrator switches it on here for each branch, in Settings under Quick switches.'
                : off
                ? 'This page is switched off. You can switch it on in Settings, under Quick switches.'
                : 'Your role can’t open this page, or it is switched off for this pharmacy. If you need it, ask your administrator (Users & Roles).'),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: [
              if (off) FilledButton(onPressed: () => context.go('/settings'), child: const Text('Open Settings')),
              off ? OutlinedButton(onPressed: () => context.go('/'), child: const Text('Go to the dashboard')) : FilledButton(onPressed: () => context.go('/'), child: const Text('Go to the dashboard')),
            ]),
          ]),
        ),
      ),
    );
  }
}
