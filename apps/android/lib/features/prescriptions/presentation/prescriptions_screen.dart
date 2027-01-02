import 'package:material_ui/material_ui.dart';
import '../../../core/theme/line_colors.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart' show num0, truthy;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../../core/data/device_settings.dart' show deviceBranchProvider;
import '../../auth/application/session_controller.dart';
import '../domain/prescriptions.dart';
import '../../../core/presentation/table_kit.dart' show SwipeOpen;

/// Prescriptions & refills: record a prescription for a client, record refills, see when the next one is due.
class PrescriptionsScreen extends ConsumerWidget {
  const PrescriptionsScreen({super.key});

  static const _fields = [
    FormFieldSpec('date', 'Date issued', kind: FieldKind.date),
    FormFieldSpec('doctor', 'Prescriber', required: true),
    FormFieldSpec('doctorReg', 'Prescriber’s registration number'),
    FormFieldSpec('facility', 'Hospital / clinic'),
    FormFieldSpec('diagnosis', 'Diagnosis'),
    FormFieldSpec('status', 'Status', kind: FieldKind.choice, options: [('Pending', 'Pending'), ('Dispensed', 'Dispensed'), ('Completed', 'Completed'), ('Cancelled', 'Cancelled')]),
    FormFieldSpec('refillsAllowed', 'Refills allowed (0 = none)', kind: FieldKind.number),
    FormFieldSpec('refillDays', 'Refill every (days)', kind: FieldKind.number, hint: 'e.g. 30'),
    FormFieldSpec('medications', 'Medications, dose & directions', kind: FieldKind.multiline, required: true),
    FormFieldSpec('notes', 'Pharmacist notes / counselling', kind: FieldKind.multiline),
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rows = ref.watch(tableProvider('prescriptions')).value;
    final customers = ref.watch(tableProvider('customers')).value ?? const [];
    if (rows == null) return const PageSkeleton();
    String nameOf(Object? id) => '${customers.where((c) => c['id'] == id).firstOrNull?['name'] ?? '—'}';
    final list = [...rows]..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));

    Future<void> refill(Map<String, Object?> r) async {
      final used = num0(r['refillsUsed']).toInt(), allowed = num0(r['refillsAllowed']).toInt(), store = ref.read(recordStoreProvider);
      final yes = !canRecordRefill(r) ||
          await confirmAction(context, 'Record refill ${used + 1}${allowed > 0 ? ' of $allowed' : ''}?', 'Dispense the medicines at the till as usual. This logs the refill and sets the next reminder date.', 'Record refill');
      if (!yes) return;
      final user = (await ref.read(sessionControllerProvider.future))?.userName ?? '';
      try {
        await recordRefill(store, r, user: user, patient: nameOf(r['customerId']), branch: ref.read(deviceBranchProvider).value ?? mainBranch);
        if (context.mounted) say(context, 'Refill recorded');
      } on RefillProblem catch (e) {
        if (context.mounted) say(context, e.message, error: true);
      }
    }

    Future<void> edit(Map<String, Object?>? r) async {
      final v = await editRecord(context, title: r == null ? 'New prescription' : 'Edit prescription', delete: r == null ? null : 'prescription', initial: {
        ...?r, 'medications': medicationsText(r?['medications']), 'date': r?['date'] ?? today(), 'status': r?['status'] ?? 'Pending', 'customerId': r?['customerId'],
        'refillsAllowed': r?['refillsAllowed'] ?? 0,
      }, fields: [
        FormFieldSpec('customerId', 'Patient', kind: FieldKind.choice, required: true,
            options: [for (final c in customers.where((c) => c['id'] != 'walk-in')) ('${c['id']}', '${c['name']}${'${c['phone'] ?? ''}'.isEmpty ? '' : ' · ${c['phone']}'}')]),
        ..._fields,
      ]);
      if (v == null) return;
      if (identical(v, deleteRecord) && r != null) {
        await ref.read(recordStoreProvider).update((d) => d.del('prescriptions', '${r['id']}'));
        if (context.mounted) say(context, 'Prescription deleted');
        return;
      }
      // as the React app keeps them: medications as one text
      final store = ref.read(recordStoreProvider), id = '${r?['id'] ?? uid()}';
      await store.update((d) async {
        final cur = r == null ? null : await store.get('prescriptions', id) ?? r; // a refill recorded meanwhile stays counted
        d.put('prescriptions', {...?cur, ...v, 'id': id, 'refillsUsed': cur?['refillsUsed'] ?? 0});
      });
      if (context.mounted) saySaved(context, 'Prescription saved');
    }

    return PageFrame(
      title: 'Prescriptions & Refills',
      subtitle: 'Record prescriptions, dispense them and track refills. Due refills appear in Reminders.',
      actions: [FilledButton.icon(onPressed: () => edit(null), icon: const Icon(Icons.add), label: const Text('Add prescription'))],
      child: list.isEmpty
          ? const EmptyState('No prescriptions yet')
          : ListView.separated(
              itemCount: list.length,
              separatorBuilder: (_, _) => const Divider(height: 1),
              itemBuilder: hued((_, i) {
                final r = list[i];
                final due = canRecordRefill(r) ? nextRefillDue(r) : null, now = today(), used = num0(r['refillsUsed']).toInt(), allowed = num0(r['refillsAllowed']).toInt();
                final (word, tone) = due == null
                    ? ('', null)
                    : due.compareTo(now) < 0
                        ? (' · overdue', Theme.of(context).colorScheme.error)
                        : (due == now ? ' · today' : '', daysUntil(due) <= 7 ? context.tones.warn : null);
                final day = friendlyWord(r['date']), small = Theme.of(context).textTheme.bodySmall;
                final status = switch (r['status']) { 'Pending' => context.tones.warn, 'Dispensed' => context.tones.ok, 'Cancelled' => Theme.of(context).colorScheme.error, _ => null };
                return SwipeOpen(left: ('Edit', () => edit(r)), child: InkWell(
                  key: Key('rx-${r['id']}'),
                  onTap: () => edit(r),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, spacing: 12, runSpacing: 6, children: [
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 640),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(nameOf(r['customerId']), style: const TextStyle(fontWeight: FontWeight.w700)),
                          Text(medicationsText(r['medications']), maxLines: 3, overflow: TextOverflow.ellipsis),
                          Text([day.isEmpty ? showDate(r['date']) : day, r['doctor'], r['doctorReg'], r['diagnosis']].where(truthy).join(' · '), style: small),
                          Text.rich(TextSpan(children: [
                            TextSpan(text: '${r['status']}', style: TextStyle(color: status, fontWeight: FontWeight.w700)),
                            if (allowed > 0 || used > 0) TextSpan(text: ' · refills $used${allowed > 0 ? ' of $allowed' : ''}'),
                            if (due != null) TextSpan(text: ' · next due ${showDate(due)}$word', style: TextStyle(color: tone, fontWeight: tone == null ? null : FontWeight.w700)),
                          ]), style: small),
                        ]),
                      ),
                      if (r['status'] == 'Pending')
                        FilledButton(onPressed: () async {
                          final store = ref.read(recordStoreProvider);
                          await store.update((d) async => d.put('prescriptions', {...await store.get('prescriptions', '${r['id']}') ?? r, 'status': 'Dispensed', 'dispensedOn': today()}));
                          if (context.mounted) saySaved(context, 'Prescription dispensed');
                        }, child: const Text('Dispense')),
                      if (r['status'] == 'Dispensed') OutlinedButton.icon(onPressed: () => refill(r), icon: const Icon(Icons.repeat, size: 18), label: const Text('Refill')),
                    ]),
                  ),
                ));
              }),
            ),
    );
  }
}

/// The medications as text (the React app's field); older Flutter records kept a list.
String medicationsText(Object? m) => m is List
    ? m.map((x) => x is Map ? [x['name'], x['dose'], x['freq'], x['days']].where((y) => y != null && '$y'.isNotEmpty).join(' ') : '$x').join('\n')
    : '${m ?? ''}';
