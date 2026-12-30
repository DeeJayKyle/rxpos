// The Held sales tab of Sales History (src/pages/Drafts.tsx, src/drafts.ts).
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/draft.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/money.dart';
import '../../auth/application/session_controller.dart';
import '../../auth/domain/session.dart';
import '../../sales_pos/presentation/checkout_dialogs.dart' show confirm;
import '../../sales_pos/application/sale_controller.dart';
import '../../sales_pos/domain/cart.dart' show CartProblem;

/// The held sales a person sees at this branch: their own, or everyone's for a supervisor when [all] (src/drafts.ts
/// draftsFor), oldest first.
List<Draft> draftsFor(List<Draft> drafts, Session? session, {required String branch, required bool all, String kind = 'sale'}) {
  final everyone = all && session != null && session.role != 'cashier';
  return drafts.where((d) => d.kind == kind && d.branchId == branch && (everyone || d.userId == session?.userId)).toList()..sort((a, b) => a.order.compareTo(b.order));
}

/// "just now", "12 min ago", "3 h ago", "2 days ago"
String ageText(String startedAt, {DateTime? now}) {
  final at = DateTime.tryParse(startedAt);
  if (at == null) return '';
  final m = ((now ?? DateTime.now()).difference(at).inSeconds / 60).round();
  if (m < 1) return 'just now';
  if (m < 60) return '$m min ago';
  final h = (m / 60).round();
  return h < 48 ? '$h h ago' : '${(h / 24).round()} days ago';
}

bool isOldDraft(Draft d, {DateTime? now}) {
  final at = DateTime.tryParse(d.startedAt);
  return at != null && (now ?? DateTime.now()).difference(at).inMinutes / 60 >= (d.kind == 'sale' ? 4 : 24);
}

/// The Held sales tab (src/pages/Drafts.jsx): carry on (or take over), view, discard (audit).
class HeldSalesList extends ConsumerStatefulWidget {
  const HeldSalesList({super.key, required this.kind});
  final String kind;
  @override
  ConsumerState<HeldSalesList> createState() => _HeldSalesListState();
}

class _HeldSalesListState extends ConsumerState<HeldSalesList> {
  bool? _all;

  @override
  Widget build(BuildContext context) {
    final d = ref.watch(pharmacyProvider).value;
    final session = ref.watch(sessionControllerProvider).value;
    if (d == null) return const SizedBox();
    final supervisor = session != null && session.role != 'cashier';
    final all = _all ?? supervisor;
    final list = draftsFor(d.drafts, session, branch: d.branch, all: all, kind: widget.kind);
    final st = d.settings;
    bool mine(Draft x) => x.userId == session?.userId;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (supervisor)
        Align(
          alignment: Alignment.centerLeft,
          child: SegmentedButton<bool>(
            segments: const [ButtonSegment(value: false, label: Text('Mine')), ButtonSegment(value: true, label: Text('Everyone at this branch'))],
            selected: {all},
            onSelectionChanged: (v) => setState(() => _all = v.first),
          ),
        ),
      const SizedBox(height: 8),
      Expanded(
        child: list.isEmpty
            ? const EmptyState('No held sales. Put a sale on hold at the till (Alt+H) to serve the next customer; it waits here.')
            : ListView(children: [
                for (final x in list)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Icon(Icons.pause_circle_outline, size: 20),
                          const SizedBox(width: 8),
                          Expanded(child: Text(x.title, style: const TextStyle(fontWeight: FontWeight.w700))),
                          const SizedBox(width: 8),
                          Text(st.money(x.total), style: const TextStyle(fontWeight: FontWeight.w700)),
                        ]),
                        const SizedBox(height: 4),
                        Text([
                          '${x.count.round()} item${x.count.round() == 1 ? '' : 's'}',
                          mine(x) ? 'started by you' : 'started by ${x.userName}',
                          ageText(x.startedAt),
                          if (x.mode == 'wholesale') 'wholesale',
                        ].join(' · '), style: TextStyle(color: isOldDraft(x) ? Theme.of(context).colorScheme.error : null)),
                        const SizedBox(height: 8),
                        Wrap(spacing: 8, runSpacing: 4, children: [
                          FilledButton.tonal(onPressed: () => _carryOn(x), child: Text(mine(x) ? 'Continue' : 'Take over')),
                          TextButton.icon(icon: const Icon(Icons.visibility_outlined, size: 18), onPressed: () => _view(x, st), label: const Text('View')),
                          TextButton.icon(icon: const Icon(Icons.delete_outline, size: 18), onPressed: () => _discard(x, st, mine(x)), label: const Text('Discard')),
                        ]),
                      ]),
                    ),
                  ),
              ]),
      ),
    ]);
  }

  Future<void> _carryOn(Draft x) async {
    final wholesale = x.mode == 'wholesale';
    try {
      await ref.read(saleControllerProvider(wholesale).notifier).resume(x);
    } on CartProblem catch (e) {
      if (mounted) say(context, e.message, error: true); // a token is being paid on that till
      return;
    }
    if (mounted) context.go(wholesale ? '/pos/wholesale' : '/pos');
  }

  Future<void> _view(Draft x, PharmacySettings st) => showAppDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(x.title),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${x.userName} · ${ageText(x.startedAt)} · ${st.money(x.total)}'),
            const Divider(),
            for (final l in ((x.data?['cart'] as List?) ?? const []).cast<Map>())
              Row(children: [Expanded(child: Text('${l['name'] ?? '—'}')), Text(formatQty(((l['qty'] as num?) ?? 0).toDouble()))]),
          ]),
          actions: [FilledButton(onPressed: () {
            Navigator.pop(c);
            _carryOn(x);
          }, child: Text(x.userId == ref.read(sessionControllerProvider).value?.userId ? 'Continue' : 'Take over'))],
        ),
      );

  Future<void> _discard(Draft x, PharmacySettings st, bool mine) async {
    if (!await confirm(context, 'Discard this held sale?', '${x.title} · ${x.count.round()} item(s) · ${st.money(x.total)}${mine ? '' : ' · started by ${x.userName}'}. Nothing in stock changes.', 'Discard')) return;
    final session = await ref.read(sessionControllerProvider.future);
    final branch = await ref.read(deviceBranchProvider.future);
    await ref.read(recordStoreProvider).update((d) {
      d.del('drafts', x.id);
      d.audit(session?.userName ?? '', 'Draft discarded', 'Held sale "${x.title}" (${x.count.round()} items, ${st.money(x.total)}) started by ${x.userName} ${ageText(x.startedAt)}', branch);
    });
    if (mounted) say(context, 'Draft discarded');
  }
}
