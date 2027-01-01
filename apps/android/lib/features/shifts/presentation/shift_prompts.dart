// The shift questions (the owner's rules, 2026-11-20; src/App.jsx and src/pages/Shifts.jsx):
//  - on signing in, someone who works shifts and has none open here is asked whether to start one;
//  - on signing out, someone with a shift open closes it (counting the cash), holds it, or stays signed in;
//  - the owner sees past sales made outside any shift and may turn them into shifts, only once approved.
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/device_settings.dart' show deviceBranchProvider, deviceValueProvider;
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../branches/presentation/working_branch.dart' show askBranchKey, branchQuestionProvider;
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/entities/shift.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../auth/application/session_controller.dart';
import '../domain/shifts.dart';
import '../../../core/rules/show_date.dart';
import '../../cashier_desk/application/desk.dart' show deskOnAt;
import 'shift_dialogs.dart' show askFloat, closeShiftFlow;

/// Ask the questions? Always for people; widget tests only when a test switches them on (so the other tests aren't
/// stopped by a question on every sign-in).
bool shiftQuestions = kIsWeb || !Platform.environment.containsKey('FLUTTER_TEST');

/// The people already asked since they signed in on this device (asked once per sign-in)
final _asked = <String>{};

/// This person's open shift at [branch] (or null)
Shift? openShiftOf(Iterable<Map<String, Object?>> rows, String userId, String branch) => rows.map(Shift.fromRecord)
    .where((s) => s.userId == userId && s.isOpen && (s.branchId.isEmpty ? mainBranch : s.branchId) == branch).firstOrNull;

/// Around the signed-in app: asks "Start your shift?" once after signing in.
class ShiftOnSignIn extends ConsumerStatefulWidget {
  const ShiftOnSignIn({super.key, required this.child});
  final Widget child;
  @override
  ConsumerState<ShiftOnSignIn> createState() => _ShiftOnSignInState();
}

class _ShiftOnSignInState extends ConsumerState<ShiftOnSignIn> {
  @override
  void initState() {
    super.initState();
    if (shiftQuestions) WidgetsBinding.instance.addPostFrameCallback((_) => Future<void>.delayed(const Duration(milliseconds: 800), _ask));
  }

  Future<void> _ask() async {
    if (!mounted || !shiftQuestions) return;
    final session = ref.read(sessionControllerProvider).value;
    if (session == null || _asked.contains(session.userId)) return;
    final can = await ref.read(permissionsProvider.future);
    // the branch first: the shift belongs to the one they choose (the question asks again once it is answered)
    await ref.read(tableProvider('branches').future);
    await ref.read(tableProvider('users').future);
    await ref.read(deviceBranchProvider.future);
    await ref.read(deviceValueProvider(askBranchKey).future);
    if (!mounted || ref.read(branchQuestionProvider)) return;
    final d = await ref.read(pharmacyProvider.future);
    // where the cashier desk is on, only whoever takes payments keeps a drawer
    if (!(deskOnAt(d) ? can.contains('pos.pay') : can.contains('shifts') || can.contains('pos.sell')) || d.features['shifts'] == false) return;
    final rows = await ref.read(recordStoreProvider).rows('shifts');
    _asked.add(session.userId);
    if (openShiftOf(rows, session.userId, d.branch) != null || !mounted) return;
    final v = await askFloat(context, settings: d.settings, title: 'Start your shift?',
        note: 'Your sales are then counted in your shift. Type the cash already in the drawer (the float), or leave it empty for none. Cancel: not now.');
    if (v == null) return;
    await openShift(ref.read(recordStoreProvider), userId: session.userId, user: session.userName, float: v, branchId: d.branch, fmt: d.settings.money);
    if (mounted) say(context, 'Shift started');
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(branchQuestionProvider, (was, now) {
      if (was == true && !now) Future<void>.delayed(const Duration(milliseconds: 300), _ask);
    });
    return widget.child;
  }
}

/// Before signing out: a shift is never closed by itself (the owner's rule, 16 Dec 2026). Someone with one open closes
/// it now (counting the cash), holds it for later, or stays signed in. True: go on signing out.
Future<bool> endShiftBeforeSignOut(BuildContext context, WidgetRef ref) async {
  final session = ref.read(sessionControllerProvider).value;
  if (session == null || !shiftQuestions) return true;
  final d = await ref.read(pharmacyProvider.future);
  final open = openShiftOf(await ref.read(recordStoreProvider).rows('shifts'), session.userId, d.branch);
  if (open == null || !context.mounted) return true;
  final at = DateTime.tryParse(open.openedAt)?.toLocal().toString().substring(11, 16) ?? open.openedAt;
  final end = await showAppDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: const Text('Your shift is still open'),
      content: ConstrainedBox(constraints: const BoxConstraints(maxWidth: dialogSm), child: Text('You started it at $at. Close it now and count the cash, or hold it and continue when you sign in again.')),
      actionsOverflowDirection: VerticalDirection.up,
      actions: [
        TextButton(key: const Key('shift-stay'), onPressed: () => Navigator.pop(c), child: const Text('Stay signed in')),
        OutlinedButton(key: const Key('shift-hold'), onPressed: () => Navigator.pop(c, false), child: const Text('Hold shift, continue later')),
        FilledButton(key: const Key('shift-close'), onPressed: () => Navigator.pop(c, true), child: const Text('Close shift and count cash')),
      ],
    ),
  );
  if (end == null || !context.mounted) return false;
  if (!end) {
    say(context, 'Your shift is held: it continues when you sign in again.');
    return true;
  }
  return closeShiftFlow(context, ref, open, report: false);
}

/// Forget who was asked (on signing out), so the next sign-in asks again.
void forgetShiftQuestion(String userId) => _asked.remove(userId);

/// The owner's card on Shifts: past sales made outside any shift, turned into shifts once approved.
class PastSalesShifts extends ConsumerWidget {
  const PastSalesShifts({super.key, required this.sales, required this.shifts, required this.approvedBy});
  final List<Sale> sales;
  final List<Shift> shifts;
  final String approvedBy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final users = ref.watch(tableProvider('users')).value ?? const [];
    final plan = shiftsFromSales(sales, shifts, {for (final u in users) '${u['name'] ?? ''}'.trim().toLowerCase(): '${u['id']}'});
    if (plan.isEmpty) return const SizedBox.shrink();
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final n = plan.fold<int>(0, (a, g) => a + g.sales), people = plan.map((g) => g.user).toSet().length;
    return Card(
      key: const Key('shift-backfill'),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('$n past sale${n == 1 ? '' : 's'} made outside any shift (${plan.length} day${plan.length == 1 ? '' : 's'} of work by $people ${people == 1 ? 'person' : 'people'}). Nothing changes until you approve.'),
          const SizedBox(height: 8),
          OutlinedButton(
            key: const Key('shift-backfill-review'),
            onPressed: () async {
              final ok = await showAppDialog<bool>(
                context: context,
                builder: (c) => AlertDialog(
                  title: const Text('Past sales → shifts (needs your approval)'),
                  content: SizedBox(
                    width: 520,
                    child: ListView(shrinkWrap: true, children: [
                      const Text('One shift per person, branch and day, from their first sale to their last. No float and no cash count, so they never show as balanced or short. Sales are not changed.'),
                      const SizedBox(height: 8),
                      for (final g in plan) ListTile(dense: true, title: Text('${showDate(g.day)} · ${g.user}'), subtitle: Text('${g.sales} sale${g.sales == 1 ? '' : 's'} · ${st.money(g.total)}')),
                    ]),
                  ),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Not now')),
                    FilledButton(key: const Key('shift-backfill-approve'), onPressed: () => Navigator.pop(c, true), child: Text('Approve and create ${plan.length} shift${plan.length == 1 ? '' : 's'}')),
                  ],
                ),
              );
              if (ok != true) return;
              await createRebuiltShifts(ref.read(recordStoreProvider), plan, sales, approvedBy: approvedBy);
              if (context.mounted) say(context, '${plan.length} shift${plan.length == 1 ? '' : 's'} created from past sales');
            },
            child: const Text('Review and turn into shifts'),
          ),
        ]),
      ),
    );
  }
}

/// The owner's rule (16 Dec 2026): no sale outside a shift. Whether this person must start one before selling here.
bool needsShiftToSell(Iterable<Map<String, Object?>> shifts, {required String userId, required String branch, required Map<String, bool> features}) =>
    shiftQuestions && userId.isNotEmpty && features['shifts'] != false && openShiftOf(shifts, userId, branch) == null;

/// Ask for the float and start this person's shift. False when they chose not to.
Future<bool> startShiftHere(BuildContext context, WidgetRef ref, {bool charging = false}) async {
  final session = ref.read(sessionControllerProvider).value;
  if (session == null) return false;
  final d = await ref.read(pharmacyProvider.future), branch = d.branch;
  if (!context.mounted) return false;
  final v = await askFloat(context, settings: d.settings, title: charging ? 'Start your shift to sell' : 'Start your shift', save: charging ? 'Start shift and charge' : 'Start shift',
      note: '${charging ? 'Every sale belongs to a shift, so the cash can be counted at the end. ' : ''}Type the cash already in the drawer (the float), or leave it empty for none.');
  if (v == null) return false;
  await openShift(ref.read(recordStoreProvider), userId: session.userId, user: session.userName, float: v, branchId: branch, fmt: d.settings.money);
  if (context.mounted) say(context, 'Shift started');
  return true;
}
