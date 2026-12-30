import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart' show deviceBranchProvider;
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/cust_merge.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../sales_pos/application/sale_controller.dart' show clientPointsProvider;
import '../domain/balances.dart';

/// The same client saved twice (src/components/MergeCustomers.tsx): the records side by side, a person chooses which to
/// keep, and nothing changes without that yes. For those who may approve; it can be undone from here.
/// Returns true when the clients in [picked] were merged.
Future<bool> mergeCustomersDialog(BuildContext context, {List<Rec>? picked}) async =>
    await showAppDialog<bool>(context: context, builder: (_) => _Merge(picked: picked)) ?? false;

class _Merge extends ConsumerStatefulWidget {
  const _Merge({this.picked});
  final List<Rec>? picked;
  @override
  ConsumerState<_Merge> createState() => _MergeState();
}

class _MergeState extends ConsumerState<_Merge> {
  late List<Rec>? _chosen = widget.picked;
  String? _keep;
  bool _busy = false;

  /// One change to the clients in one saved action; what went wrong is said here.
  Future<bool> _save(String nothing, Future<void> Function(Edit d, String user, String branch, RecordStore store) change) async {
    if (_busy) return false;
    setState(() => _busy = true);
    try {
      final store = ref.read(recordStoreProvider), user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      await store.update((d) => change(d, user, ref.read(deviceBranchProvider).value ?? mainBranch, store));
      return true;
    } catch (e) {
      if (mounted) say(context, '$nothing: ${e is StateError ? e.message : e}', error: true);
      return false;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _merge(List<Rec> chosen, Rec keepNow, double Function(String id) owes, String Function(num v) fmt) async {
    final keepId = '${keepNow['id']}', ids = [for (final c in chosen) '${c['id']}'], total = ids.fold(0.0, (a, id) => a + owes(id));
    final goneNames = [for (final c in chosen) if (c['id'] != keepId) '${c['name']}'].join(', ');
    final was = {for (final id in ids) id: fmt(owes(id))};
    if (!await confirmAction(context, 'Merge into ${keepNow['name']}?',
        '$goneNames will no longer be listed. Their sales, debt, points, prescriptions and vouchers show under ${keepNow['name']}, who then owes ${fmt(total < 0 ? 0 : total)}. '
        'No sale or payment is changed or deleted, and you can separate them again on this page.', 'Merge')) {
      return;
    }
    final ok = await _save('Nothing was merged', (d, user, branch, store) async {
      final keep = await store.get('customers', keepId), gone = [for (final id in ids) if (id != keepId) await store.get('customers', id)];
      if (keep == null || truthy(keep['mergedInto']) || gone.any((g) => g == null || truthy(g['mergedInto']))) throw StateError('one of these clients was changed on another device');
      final others = gone.nonNulls.toList();
      d.put('customers', keptClient(keep, others));
      for (final g in others) {
        d.put('customers', {...g, 'mergedInto': keepId, 'mergedBy': user, 'mergedAt': d.now});
      }
      String who(Rec c) => '${c['name']}${truthy(c['phone']) ? ' (${c['phone']})' : ''}, owed ${was['${c['id']}']}';
      d.audit(user, 'Customers merged', '${others.map(who).join('; ')} into ${who(keep)}', branch);
    });
    if (!ok || !mounted) return;
    say(context, 'Merged into ${keepNow['name']}');
    if (widget.picked != null) {
      Navigator.pop(context, true);
    } else {
      setState(() => _chosen = null);
    }
  }

  Future<void> _separate(Rec g, String into) async {
    if (!await confirmAction(context, 'Separate ${g['name']} again?', 'Sales and payments made as ${g['name']} go back to that record. Anything recorded since the merge stays with $into.', 'Separate')) return;
    final ok = await _save('Nothing was changed', (d, user, branch, store) async {
      final cur = await store.get('customers', '${g['id']}');
      if (cur == null || !truthy(cur['mergedInto'])) throw StateError('already separate');
      d.put('customers', {...cur, 'mergedInto': '', 'separatedBy': user, 'separatedAt': d.now});
      d.audit(user, 'Customers separated', '${g['name']} from $into', branch);
    });
    if (ok && mounted) say(context, '${g['name']} is a separate client again');
  }

  @override
  Widget build(BuildContext context) {
    final customers = ref.watch(tableProvider('customers')).value ?? const <Rec>[], st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final rows = ref.watch(tableProvider('sales')).value ?? const <Rec>[], payments = ref.watch(tableProvider('payments')).value ?? const <Rec>[];
    final win = ref.watch(balanceWindowProvider).value, sales = rows.map(Sale.fromRecord).toList(), small = Theme.of(context).textTheme.bodySmall;
    double owes(String id) => customerBalance(id, sales, payments, win: win);
    final last = <String, String>{};
    for (final s in sales) {
      if (s.date.compareTo(last[s.customerId] ?? '') > 0) last[s.customerId] = s.date;
    }
    final chosen = _chosen;
    if (chosen != null) {
      // the one with the latest sale is offered first; the person can choose the other
      final best = ([...chosen]..sort((a, b) => (last['${b['id']}'] ?? '').compareTo(last['${a['id']}'] ?? ''))).first;
      final keep = _keep ?? '${best['id']}', doubts = mergeDoubts(chosen);
      return AlertDialog(
        title: const Text('Are these the same person?'),
        content: SizedBox(
          width: 720,
          child: SingleChildScrollView(
            child: RadioGroup<String>(
              groupValue: keep,
              onChanged: (v) => setState(() => _keep = v),
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (doubts.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text('${doubts.join('. ')}. Merge only if you are sure it is one person.', style: TextStyle(color: context.tones.warn, fontWeight: FontWeight.w600)),
                  ),
                Text('Choose the record to keep. Its empty boxes are filled from the other, and every allergy and note is kept.', style: small),
                const SizedBox(height: 8),
                Wrap(spacing: 12, runSpacing: 12, children: [
                  for (final c in chosen)
                    SizedBox(
                      width: 340,
                      child: Card(
                        margin: EdgeInsets.zero,
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          RadioListTile<String>(key: Key('keep-${c['id']}'), value: '${c['id']}', title: Text('${c['name']}', style: const TextStyle(fontWeight: FontWeight.w700))),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                            child: Consumer(builder: (context, ref, _) {
                              final points = ref.watch(clientPointsProvider('${c['id']}')).value ?? 0, when = last['${c['id']}'] ?? '', bal = owes('${c['id']}');
                              return Column(children: [
                                for (final (k, v) in [
                                  ('Phone', '${c['phone'] ?? ''}'), ('Owes', st.money(bal < 0 ? 0 : bal)), ('Points', formatQty(points)), ('Last sale here', showDate(when)),
                                  ('Allergies', '${c['allergies'] ?? ''}'), ('Date of birth', showDate('${c['dob'] ?? ''}')), ('Address', '${c['address'] ?? ''}'), ('Insurance', '${c['insurance'] ?? ''}'),
                                  ('Notes', '${c['notes'] ?? ''}'),
                                ])
                                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Expanded(flex: 2, child: Text(k, style: small)),
                                    Expanded(flex: 3, child: Text(v.isEmpty ? '—' : v, style: TextStyle(fontWeight: FontWeight.w600, color: k == 'Allergies' && v.isNotEmpty ? Theme.of(context).colorScheme.error : null))),
                                  ]),
                              ]);
                            }),
                          ),
                        ]),
                      ),
                    ),
                ]),
              ]),
            ),
          ),
        ),
        actions: [
          TextButton(onPressed: () => widget.picked != null ? Navigator.pop(context) : setState(() => _chosen = null), child: Text(widget.picked != null ? 'Cancel' : 'Back')),
          FilledButton(
            key: const Key('merge'),
            onPressed: _busy ? null : () => _merge(chosen, chosen.firstWhere((c) => c['id'] == keep), owes, st.money),
            child: const Text('Merge…'),
          ),
        ],
      );
    }

    final groups = duplicateClients(customers), merged = ref.watch(mergedClientsProvider).value ?? const [];
    return AlertDialog(
      title: const Text('Clients saved twice'),
      content: SizedBox(
        width: 640,
        child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Clients with the same phone or the same name. A family can share a phone, so look before merging. To merge two others, tick them in the list.', style: small),
          if (groups.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Text('No client looks saved twice.')),
          for (final (i, g) in groups.indexed)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(g.why == 'phone' ? 'Same phone' : 'Same name', style: TextStyle(fontWeight: FontWeight.w700, color: g.why == 'phone' ? context.tones.warn : null)),
                    for (final c in g.items)
                      Text('${c['name']} · ${truthy(c['phone']) ? c['phone'] : 'no phone'}${owes('${c['id']}') > 0 ? ' · owes ${st.money(owes('${c['id']}'))}' : ''}'),
                  ]),
                ),
                OutlinedButton(key: Key('compare-$i'), onPressed: () => setState(() {
                  _keep = null;
                  _chosen = g.items;
                }), child: const Text('Compare')),
              ]),
            ),
          if (merged.isNotEmpty) ...[
            const Divider(height: 28),
            Text('Merged before', style: Theme.of(context).textTheme.titleSmall),
            for (final (g, to) in merged)
              () {
                final into = '${customers.where((c) => c['id'] == to).firstOrNull?['name'] ?? '—'}';
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text('${g['name']}${truthy(g['phone']) ? ' · ${g['phone']}' : ''}'),
                  subtitle: Text('Into $into${truthy(g['mergedAt']) ? ', ${showDate('${g['mergedAt']}')} by ${truthy(g['mergedBy']) ? g['mergedBy'] : '—'}' : ''}'),
                  trailing: TextButton(key: Key('separate-${g['id']}'), onPressed: _busy ? null : () => _separate(g, into), child: const Text('Separate')),
                );
              }(),
          ],
        ])),
      ),
      actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))],
    );
  }
}
