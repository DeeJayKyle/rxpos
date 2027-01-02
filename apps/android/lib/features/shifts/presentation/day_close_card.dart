import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/day_close.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../auth/application/session_controller.dart';

String? _why(String v, Map<String, Object?> _) => v.trim().length < 3 ? 'A few words, please' : null;

/// Step 18 (core/rules/day_close.dart, as src/pages/Shifts.jsx DayClose): close a day for this branch. After that its
/// sales, expenses, payments and stock can't be changed or deleted from any device; a refund, or something recorded
/// late, is flagged in "Sales to check". The close keeps the day's totals. Reopening needs an administrator and a reason.
class DayCloseCard extends ConsumerStatefulWidget {
  const DayCloseCard({super.key});
  @override
  ConsumerState<DayCloseCard> createState() => _DayCloseCardState();
}

class _DayCloseCardState extends ConsumerState<DayCloseCard> {
  bool _allDays = false;
  String? _found;

  @override
  Widget build(BuildContext context) {
    final closes = ref.watch(tableProvider('dayCloses')).value ?? const [];
    final data = ref.watch(pharmacyProvider).value;
    final session = ref.watch(sessionControllerProvider).value;
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    if (data == null || session == null) return const SizedBox.shrink();
    final branch = data.branch;
    final byDay = {for (final c in closes) if (closeId(c['branchId'] as String?, '${c['day']}') == closeId(branch, '${c['day']}')) '${c['day']}': c};
    final now = DateTime.now();
    final days = [for (var i = 0; i < 7; i++) localDate(DateTime(now.year, now.month, now.day - i, 12))];
    // today, yesterday and any closed or reopened day show; older days still open fold into one line
    final older = [for (final d in days.skip(2)) if (byDay[d] == null) d], recent = _allDays ? days : [for (final d in days) if (!older.contains(d)) d];
    // a closed day's sale is refunded only once the day is open again: an administrator can find any closed day
    final shown = [...recent, if (_found != null && byDay[_found] != null && !recent.contains(_found)) _found!];
    final earlier = [for (final d in byDay.keys) if (d.length == 10 && byDay[d]!['open'] != true && d.compareTo(days.last) < 0) d]..sort();
    final open = [for (final s in ref.watch(tableProvider('shifts')).value ?? const <Rec>[]) if (!truthy(s['closedAt']) && (truthy(s['branchId']) ? s['branchId'] : 'main') == branch) s];
    final places = ref.watch(tableProvider('branches')).value ?? const [];
    final admin = session.role == 'admin';
    final theme = Theme.of(context);

    Future<void> close(String day) async {
      final store = ref.read(recordStoreProvider);
      final snap = daySnapshot({for (final t in const ['sales', 'expenses', 'payments', 'cashMoves']) t: await store.rows(t)}, branch, day);
      if (!context.mounted) return;
      final n = snap['sales'] as int, cash = rec(snap['cash']), back = num0(cash['refunds']) + num0(cash['returns']), out = num0(cash['paidOut']) + num0(cash['spent']);
      // today closed by mistake at noon, or with a shift still open, stops the rest of the day's selling
      final still = [for (final s in open) if (dayOf('${s['openedAt']}').compareTo(day) <= 0) s];
      final warn = [
        if (day == today() && DateTime.now().hour < 17) 'It is still early: after this nothing more can be sold or recorded for today.',
        if (still.isNotEmpty) '${still.length} shift${still.length == 1 ? ' is' : 's are'} still open (${still.map((s) => '${s['user'] ?? 'staff'}').join(', ')}): count and close ${still.length == 1 ? 'it' : 'them'} first.',
      ].join(' ');
      final parts = [
        'cash sales ${st.money(num0(cash['sales']))}',
        if (back != 0) 'refunds ${st.money(back)}',
        if (num0(cash['debts']) != 0) 'debts paid ${st.money(num0(cash['debts']))}',
        if (num0(cash['paidIn']) != 0) 'paid in ${st.money(num0(cash['paidIn']))}',
        if (out != 0) 'paid out ${st.money(out)}',
      ].join(', ');
      final ok = await confirmAction(context, 'Close ${showDate(day)}?',
          '${warn.isEmpty ? '' : '$warn\n\n'}$n sale${n == 1 ? '' : 's'}, ${st.money(snap['total'] as num)}${num0(snap['expenses']) == 0 ? '' : ', expenses ${st.money(num0(snap['expenses']))}'}. '
              'Cash in the drawers on top of the floats: ${st.money(num0(cash['net']))} ($parts).\n\nAfter closing, this day\'s sales, expenses, payments and stock '
              'can\'t be changed on any device. Anything recorded for it later is shown to the owner.',
          'Close the day');
      if (!ok) return;
      await store.update((d) {
        d.put('dayCloses', {'id': closeId(branch, day), 'branchId': branch, 'day': day, 'open': false, 'closedBy': session.userName, 'closedAt': d.now, 'snapshot': snap});
        d.audit(session.userName, 'Day closed', '$day: $n sales, ${st.money(snap['total'] as num)}', branch);
      });
      if (context.mounted) say(context, '${showDate(day)} is closed');
    }

    Future<void> reopen(Map<String, Object?> c) async {
      final v = await editRecord(context, title: 'Reopen ${showDate(c['day'])}?', save: 'Reopen', note: 'Its records can be changed again until it is closed once more.',
          fields: const [FormFieldSpec('reason', 'Why reopen it? (written to the audit log)', required: true, validate: _why)]);
      final reason = '${v?['reason'] ?? ''}'.trim();
      if (reason.length < 3) return;
      await ref.read(recordStoreProvider).update((d) {
        d.put('dayCloses', {...c, 'open': true, 'reopenedBy': session.userName, 'reopenedAt': d.now, 'reason': reason});
        d.audit(session.userName, 'Day reopened', '${c['day']}: $reason', branch);
      });
    }

    return Card(
      key: const Key('day-close'),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Close the day', style: theme.textTheme.titleMedium),
          Text('A closed day\'s sales, expenses, payments and stock can\'t be changed or refunded any more until an administrator reopens it. Anything recorded late is shown in "Sales to check".',
              style: theme.textTheme.bodySmall),
          for (final day in shown)
            Builder(builder: (_) {
              final c = byDay[day];
              final shut = c != null && c['open'] != true;
              final snap = (c?['snapshot'] as Map?)?.cast<String, Object?>();
              return ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text('${showDate(day)}${day == today() ? ' · today' : ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text(shut
                    ? 'Closed by ${c['closedBy']} · ${'${c['closedAt'] ?? ''}'.padRight(16).substring(11, 16)}${snap == null ? '' : ' · ${snap['sales']} sales · ${st.money((snap['total'] as num?) ?? 0)}${snap['cash'] is Map ? ' · cash ${st.money(num0(rec(snap['cash'])['net']))}' : ''}'}'
                    : c != null ? 'Reopened by ${c['reopenedBy']}: ${c['reason']}' : 'Open'),
                trailing: shut
                    ? (admin ? OutlinedButton.icon(onPressed: () => reopen(c), icon: const Icon(Icons.lock_open, size: 16), label: const Text('Reopen')) : const Icon(Icons.lock_outline))
                    : FilledButton.tonalIcon(onPressed: () => close(day), icon: const Icon(Icons.lock_outline, size: 16), label: const Text('Close')),
              );
            }),
          if (older.isNotEmpty)
            TextButton(
                onPressed: () => setState(() => _allDays = !_allDays),
                child: Text(_allDays ? 'Show fewer days' : '${older.length} earlier day${older.length == 1 ? '' : 's'} not closed: show')),
          if (admin && earlier.isNotEmpty)
            TextButton.icon(
                key: const Key('find-closed-day'),
                onPressed: () async {
                  final d = await showDatePicker(context: context, firstDate: DateTime.parse(earlier.first), lastDate: DateTime.parse(earlier.last), initialDate: DateTime.parse(earlier.last),
                      helpText: 'An earlier closed day', selectableDayPredicate: (d) => earlier.contains(localDate(d)));
                  if (d != null && mounted) setState(() => _found = localDate(d));
                },
                icon: const Icon(Icons.event_outlined, size: 18),
                label: const Text('Find an earlier closed day')),
          const Divider(),
          MonthLock(closes: closes, branch: branch, branchName: places.length > 1 ? '${places.where((b) => b['id'] == branch).firstOrNull?['name'] ?? ''}' : '', open: open),
        ]),
      ),
    );
  }
}

/// Lock a finished month (src/components/MonthLock.tsx): a close whose day is the month, so the cloud, the rules and an
/// administrator's unlock are those of a closed day.
class MonthLock extends ConsumerWidget {
  const MonthLock({super.key, required this.closes, required this.branch, required this.branchName, required this.open});
  final List<Rec> closes, open;
  final String branch, branchName;

  static String label(String ym) => monthLabel(ym);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final session = ref.watch(sessionControllerProvider).value, now = DateTime.now(), theme = Theme.of(context), store = ref.read(recordStoreProvider);
    if (session == null) return const SizedBox.shrink();
    Rec? lockOf(String ym) => closes.where((c) => c['day'] == ym && (truthy(c['branchId']) ? c['branchId'] : 'main') == branch).firstOrNull;

    Future<void> save(String done, void Function(Edit d) change) async {
      try {
        await store.update((d) async => change(d));
        if (context.mounted) say(context, done);
      } catch (e) {
        if (context.mounted) say(context, 'Nothing was changed: $e', error: true);
      }
    }

    Future<void> lock(String ym) async {
      final n = open.where((s) => '${s['openedAt']}'.substring(0, 7).compareTo(ym) <= 0).length;
      final ok = await confirmAction(context, 'Lock ${label(ym)}?',
          '${n == 0 ? '' : '$n shift${n == 1 ? ' is' : 's are'} still open from then: count ${n == 1 ? 'it' : 'them'} first. '}Nobody will be able to change or delete ${label(ym)}\'s sales, expenses, payments or deliveries'
              '${branchName.isEmpty ? '' : ' at $branchName'}. Nothing sold then can be refunded either. Only an administrator can unlock the month.',
          'Lock the month');
      if (!ok) return;
      await save('${label(ym)} is locked', (d) {
        d.put('dayCloses', {...?lockOf(ym), 'id': closeId(branch, ym), 'branchId': branch, 'day': ym, 'open': false, 'closedBy': session.userName, 'closedAt': d.now});
        d.audit(session.userName, 'Month locked', ym, branch);
      });
    }

    Future<void> unlock(Rec c) async {
      final v = await editRecord(context, title: 'Unlock ${label('${c['day']}')}?', save: 'Unlock', note: 'Its records can be changed again until it is locked once more.',
          fields: const [FormFieldSpec('reason', 'Why unlock it? (written to the audit log)', required: true, validate: _why)]);
      final reason = '${v?['reason'] ?? ''}'.trim();
      if (reason.length < 3) return;
      await save('${label('${c['day']}')} is unlocked', (d) {
        d.put('dayCloses', {...c, 'open': true, 'reopenedBy': session.userName, 'reopenedAt': d.now, 'reason': reason});
        d.audit(session.userName, 'Month unlocked', '${c['day']}: $reason', branch);
      });
    }

    final last = [for (var n = 1; n <= 3; n++) localDate(DateTime(now.year, now.month - n, 1, 12)).substring(0, 7)];
    // an administrator also sees every earlier month still locked, to unlock it for a refund
    final months = [
      ...last,
      if (session.role == 'admin')
        ...([for (final c in closes) if ('${c['day']}'.length == 7 && c['open'] != true && '${c['day']}'.compareTo(last.last) < 0 && (truthy(c['branchId']) ? c['branchId'] : 'main') == branch) '${c['day']}']..sort((a, b) => b.compareTo(a))),
    ];

    return Column(key: const Key('month-lock'), crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Lock a finished month', style: theme.textTheme.titleSmall),
      Text('Once you have checked a month, lock it so its records stay as they are.', style: theme.textTheme.bodySmall),
      for (final ym in months)
        Builder(builder: (_) {
          final c = lockOf(ym), shut = c != null && c['open'] != true;
          return ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            title: Text(label(ym), style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(shut ? 'Locked by ${c['closedBy']}, ${showDate('${c['closedAt']}'.split('T').first)}' : c != null ? 'Unlocked by ${c['reopenedBy']}: ${c['reason']}' : 'Open'),
            trailing: !shut
                ? FilledButton.tonalIcon(onPressed: () => lock(ym), icon: const Icon(Icons.lock_outline, size: 16), label: const Text('Lock'))
                : session.role == 'admin'
                    ? OutlinedButton.icon(onPressed: () => unlock(c), icon: const Icon(Icons.lock_open, size: 16), label: const Text('Unlock'))
                    : const Icon(Icons.lock_outline, semanticLabel: 'Locked'),
          );
        }),
    ]);
  }
}
