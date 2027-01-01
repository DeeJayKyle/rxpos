// The branch a person works at: asked after signing in when they work at more than one, changed from the top bar. Lists show
// this branch; another one is looked at with "See all branches", and changed only after switching to it
// (core/rules/branch_rights.dart, RecordStore's check on every save).
import '../../madeup/madeup.dart';
import '../../../core/rules/js.dart' show Rec;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/branch_rights.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../auth/application/session_controller.dart';
import '../../sales_pos/application/sale_controller.dart' show saleControllerProvider;

/// Set by a sign-in, cleared once the branch is chosen (kept on the device: closing the app doesn't skip the question).
const askBranchKey = 'ask-branch';

Rec? _me(List<Rec>? users, String? id) => users?.where((u) => u['id'] == id).firstOrNull;

/// The branches the signed-in person may work at.
final myBranchesProvider = Provider<List<Rec>>((ref) {
  final s = ref.watch(sessionControllerProvider).value, branches = ref.watch(tableProvider('branches')).value ?? const [];
  return s == null || s.role == 'admin' ? branches : branchesFor(_me(ref.watch(tableProvider('users')).value, s.userId), branches);
});

/// May they look at other branches? Nothing there can be changed without switching to it.
final seesBranchesProvider = Provider<bool>((ref) =>
    (ref.watch(tableProvider('branches')).value ?? const []).length > 1 && (ref.watch(permissionsProvider).value ?? const {}).contains('branches.view'));

/// Is the question waiting for an answer?
final branchQuestionProvider = Provider<bool>((ref) {
  final s = ref.watch(sessionControllerProvider).value, device = ref.watch(deviceBranchProvider).value;
  final branches = ref.watch(tableProvider('branches')).value, users = ref.watch(tableProvider('users')).value;
  if (s == null || s.madeUp || device == null || branches == null || branches.length < 2) return false;
  final me = _me(users, s.userId);
  if (me == null) return false;
  if (ref.watch(deviceValueProvider(askBranchKey)).value == '1') return mustChooseBranch(me, branches, device);
  // an administrator took this branch away from them (or gave them others) while they were working
  final ticked = s.role == 'admin' ? const <String>[] : tickedBranches(me, branches);
  return ticked.isNotEmpty && !ticked.contains(device);
});

/// Work at [id] from now on. What was being sold or received at the branch before waits there.
Future<void> workAt(WidgetRef ref, String id) async {
  final from = await ref.read(deviceBranchProvider.future), store = ref.read(recordStoreProvider);
  if (from != id) {
    await store.keepForBranch(from: from, to: id);
    await ref.read(deviceBranchProvider.notifier).set(id);
    ref
      ..invalidate(deviceValueProvider)
      ..invalidate(saleControllerProvider);
    final s = ref.read(sessionControllerProvider).value, name = '${(await store.get('branches', id))?['name'] ?? id}';
    await store.update((d) => d.audit(s?.userName ?? '', 'Working branch', name, id));
  }
  await ref.read(deviceValueProvider(askBranchKey).notifier).set(null);
}

/// "Where are you working now?": the person's branches, this device's first.
class BranchChoice extends ConsumerStatefulWidget {
  const BranchChoice({super.key, this.onDone, this.first = false});
  final VoidCallback? onDone;
  final bool first;
  @override
  ConsumerState<BranchChoice> createState() => _BranchChoiceState();
}

class _BranchChoiceState extends ConsumerState<BranchChoice> {
  bool _busy = false;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), may = ref.watch(myBranchesProvider), here = ref.watch(deviceBranchProvider).value ?? mainBranch;
    final s = ref.watch(sessionControllerProvider).value;
    final first = suggestedBranch(_me(ref.watch(tableProvider('users')).value, s?.userId), ref.watch(tableProvider('branches')).value ?? const [], here);
    final list = [...may.where((b) => b['id'] == first), ...may.where((b) => b['id'] != first)];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
      Text(widget.first ? 'Sales, stock and cash you record go to this branch.' : 'Sales, stock and cash you record go to the branch you choose. A sale you have started waits at the branch you leave.',
          style: t.textTheme.bodyMedium),
      const SizedBox(height: 12),
      for (final b in list)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: OutlinedButton(
            key: Key('work-at-${b['id']}'),
            style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14), side: b['id'] == first ? BorderSide(color: t.colorScheme.tertiary, width: 2) : null),
            onPressed: _busy
                ? null
                : () async {
                    setState(() => _busy = true);
                    try {
                      await workAt(ref, '${b['id']}');
                      if (!context.mounted) return;
                      say(context, 'You are working at ${b['name']}');
                      widget.onDone?.call();
                    } catch (e) {
                      if (context.mounted) say(context, 'The branch was not changed: $e', error: true);
                    } finally {
                      if (mounted) setState(() => _busy = false);
                    }
                  },
            child: Row(children: [
              const Icon(Icons.store_mall_directory_outlined),
              const SizedBox(width: 12),
              Expanded(child: Text('${b['name']}', style: t.textTheme.titleMedium)),
              if (b['id'] == here) Text('this device now', style: t.textTheme.bodySmall),
            ]),
          ),
        ),
    ]);
  }
}

/// Covers the app after signing in until the branch is chosen.
class BranchQuestion extends ConsumerWidget {
  const BranchQuestion({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(branchQuestionProvider)) return const SizedBox.shrink();
    final t = Theme.of(context), s = ref.watch(sessionControllerProvider).value;
    return Positioned.fill(
      child: Material(
        key: const Key('branch-question'),
        color: t.colorScheme.surface,
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: dialogSm),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (s != null && s.pharmacy.isNotEmpty) Text(s.pharmacy, style: t.textTheme.bodyMedium),
                  Text('Which branch are you working at?', style: t.textTheme.headlineSmall),
                  const SizedBox(height: 8),
                  const BranchChoice(first: true),
                  const SizedBox(height: 8),
                  Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => ref.read(sessionControllerProvider.notifier).signOut(), child: const Text('Sign out'))),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The same choice at any time (the branch at the top of the screen, This Device, Settings).
Future<void> chooseBranch(BuildContext context) => showAppDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Work at another branch'),
        content: SizedBox(width: dialogSm, child: SingleChildScrollView(child: BranchChoice(onDone: () => Navigator.pop(c)))),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel'))],
      ),
    );

/// A list's branch: this one; another, or all of them, for who may see them. Nothing to choose otherwise.
class BranchFilter extends ConsumerWidget {
  const BranchFilter({super.key, required this.value, required this.onChanged});
  final String value;
  final ValueChanged<String> onChanged;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(seesBranchesProvider)) return const SizedBox.shrink();
    return DropdownButton<String>(
      key: const Key('branch-filter'),
      value: value,
      items: [
        const DropdownMenuItem(value: 'all', child: Text('All branches')),
        for (final b in ref.watch(tableProvider('branches')).value ?? const <Rec>[]) DropdownMenuItem(value: '${b['id']}', child: Text('${b['name']}')),
      ],
      onChanged: (v) => onChanged(v ?? value),
    );
  }
}

/// The branch a list shows: what was [picked], for who may see other branches; else the one worked at.
String listBranch(WidgetRef ref, String? picked) => (ref.watch(seesBranchesProvider) ? picked : null) ?? ref.watch(deviceBranchProvider).value ?? mainBranch;
bool inList(Rec r, String branch) => branch == 'all' || branchOf(r) == branch;

/// Why a record of another branch can only be read here, with the way to change it.
class OtherBranchNote extends StatelessWidget {
  const OtherBranchNote(this.name, {super.key});
  final String name;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text('This belongs to $name. To change it, switch to $name first (the branch at the top of the screen).', key: const Key('other-branch'), style: Theme.of(context).textTheme.bodySmall),
      );
}
