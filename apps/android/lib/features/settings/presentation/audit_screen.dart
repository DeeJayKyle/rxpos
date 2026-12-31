import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/audit_text.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/line_colors.dart';

/// Audit log (src/pages/Audit.tsx): who did what, when and where; by person, kind, action, dates and search; CSV. The
/// entries come from every device and can't be edited. Those older than this phone's history come from the cloud.
class AuditScreen extends ConsumerStatefulWidget {
  const AuditScreen({super.key, this.search = ''});

  /// what to look for at first ("history" on a record opens its own entries)
  final String search;
  @override
  ConsumerState<AuditScreen> createState() => _AuditScreenState();
}

class _AuditScreenState extends ConsumerState<AuditScreen> {
  late String _q = widget.search;
  String _who = '', _action = '', _from = '', _to = '', _kind = '';
  bool _whole = false;

  @override
  Widget build(BuildContext context) {
    final here = ref.watch(tableProvider('audit')).value;
    final branches = ref.watch(tableProvider('branches')).value ?? const <Rec>[];
    final st = ref.watch(settingsProvider).value;
    final window = ref.watch(balanceWindowProvider).value?.w ?? '';
    final older = ref.watch(olderHistoryProvider((from: _whole ? '' : (_from.isEmpty ? (window.isEmpty ? today() : window) : _from), tables: 'audit', has: '')));
    if (here == null || st == null) return const PageSkeleton();
    final rows = [...here, ...?older.records['audit']];
    final users = {for (final a in rows) if (truthy(a['user'])) '${a['user']}'}.toList()..sort();
    final actions = {for (final a in rows) '${a['action'] ?? ''}'}.toList()..sort();
    String branch(Object? id) => '${branches.where((b) => b['id'] == (truthy(id) ? id : mainBranch)).firstOrNull?['name'] ?? ''}';
    final q = _q.trim().toLowerCase();
    bool shown(Rec a) {
      if ((_who.isNotEmpty && a['user'] != _who) || (_action.isNotEmpty && a['action'] != _action) || (_kind.isNotEmpty && auditKind(a) != _kind)) return false;
      if (_from.isNotEmpty || _to.isNotEmpty) {
        final d = dayOf('${a['date'] ?? ''}');
        if ((_from.isNotEmpty && d.compareTo(_from) < 0) || (_to.isNotEmpty && d.compareTo(_to) > 0)) return false;
      }
      return q.isEmpty || '${a['user']} ${a['action']} ${a['details']}'.toLowerCase().contains(q);
    }

    final list = stableSort(rows.where(shown), (a, b) => '${b['date']}'.compareTo('${a['date']}'));
    final small = Theme.of(context).textTheme.bodySmall;
    Widget chips(Key key, List<Widget> children) => SingleChildScrollView(
        key: key, scrollDirection: Axis.horizontal, child: Row(children: [for (final c in children) Padding(padding: const EdgeInsets.only(right: 6), child: c)]));

    return PageFrame(
      title: 'Audit Log',
      subtitle: 'Sign-ins, refunds, discounts, price changes, stock adjustments, write-offs, transfers and user changes',
      actions: [
        DropdownButton<String>(
          key: const Key('audit-action'),
          value: actions.contains(_action) ? _action : '',
          items: [const DropdownMenuItem(value: '', child: Text('All actions')), for (final a in actions) if (a.isNotEmpty) DropdownMenuItem(value: a, child: Text(a))],
          onChanged: (v) => setState(() => _action = v ?? ''),
        ),
        DateRangeBox(from: _from, to: _to, onChanged: (f, t) => setState(() { _from = f; _to = t; })), // E5
        SearchField(initial: _q, onChanged: (v) => setState(() => _q = v), hint: 'Person, action, details…', width: 220),
        ExportButtons(
          name: 'audit-log',
          settings: st,
          csv: () => [for (final a in list) {'date': a['date'], 'user': a['user'], 'action': a['action'], 'details': a['details'], 'branch': branch(a['branchId'])}],
        ),
      ],
      // F6 (UI batch 3): chips by person and by kind of action; each entry as a sentence
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        chips(const Key('audit-people'), [
          ChoiceChip(label: const Text('Everyone'), selected: _who.isEmpty, onSelected: (_) => setState(() => _who = '')),
          for (final u in users) ChoiceChip(key: ValueKey('audit-who-$u'), label: Text(u), selected: _who == u, onSelected: (_) => setState(() => _who = _who == u ? '' : u)),
        ]),
        const SizedBox(height: 6),
        chips(const Key('audit-kinds'), [
          ChoiceChip(label: const Text('Everything'), selected: _kind.isEmpty, onSelected: (_) => setState(() => _kind = '')),
          for (final (k, l) in auditKinds) ChoiceChip(key: ValueKey('audit-kind-$k'), label: Text(l), selected: _kind == k, onSelected: (_) => setState(() => _kind = _kind == k ? '' : k)),
        ]),
        if (window.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: older.state != OlderState.local
                ? Text(olderNote(older.state, showDate(older.window)), key: const Key('audit-older'), style: small)
                : Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                    Text('Entries since ${showDate(window)}.', style: small),
                    TextButton(key: const Key('audit-load-older'), onPressed: () => setState(() => _whole = true), child: const Text('Load older entries')),
                  ]),
          ),
        const SizedBox(height: 8),
        Expanded(
          child: list.isEmpty
              ? EmptyState(rows.isEmpty ? 'Nothing recorded yet. Sign-ins, refunds, price changes and other changes are listed here as they happen.' : 'No entries match')
              : ListView.separated(
                  itemCount: list.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: hued((_, i) {
                    final a = list[i], at = branches.length > 1 ? branch(a['branchId']) : '';
                    return ListTile(
                      dense: true,
                      title: Text(auditSentence(a)),
                      subtitle: Text('${a['action']} · ${showDateTime(a['date'])}${at.isEmpty ? '' : ' · $at'}'),
                    );
                  }),
                ),
        ),
      ]),
    );
  }
}
