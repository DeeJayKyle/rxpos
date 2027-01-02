// A page that lists one kind of record (src/components/CrudPage.tsx): a search, columns to sort by, a spreadsheet, and
// rows held down to tick several, then exported or deleted together. Rows are drawn as they come into view.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/entities/settings.dart';
import '../../../core/layout/layouts.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/backdrop.dart' show auroraOn;
import '../../../core/presentation/list_controls.dart';
import '../../../core/presentation/table_kit.dart' show SwipeOpen;
import '../../../core/presentation/widgets.dart';
import '../../../core/theme/line_colors.dart';

enum RecTone { good, bad }

/// One column: its words and what it sorts by. The first names the row; the one with [figure] stands at its end.
class RecCol {
  const RecCol(this.label, this.text, {this.by, this.tone, this.figure = false});
  final String label;
  final String Function(Map<String, Object?> r) text;
  final Comparable<Object?> Function(Map<String, Object?> r)? by;
  final RecTone? Function(Map<String, Object?> r)? tone;
  final bool figure;
}

class RecordsList extends ConsumerStatefulWidget {
  const RecordsList({super.key, required this.title, required this.table, required this.settings, required this.rows, required this.cols, required this.empty, this.subtitle, this.header, this.footer,
      this.addLabel, this.onAdd, this.onOpen, this.onDelete, this.undo = false, this.what = 'Row', this.locked, this.action, this.csv, this.total});
  final String title, table, empty, what;
  final String? subtitle, addLabel;
  final PharmacySettings settings;
  final List<Map<String, Object?>> rows;
  final List<RecCol> cols;
  final Widget? header, footer;
  final VoidCallback? onAdd;
  final void Function(Map<String, Object?> r)? onOpen;
  final Future<void> Function(List<Map<String, Object?>> rows)? onDelete;
  /// one row is deleted without a question ([onDelete] offers Undo)
  final bool undo;
  /// a closed day's record: it can't be changed or deleted (the cloud refuses it too)
  final bool Function(Map<String, Object?> r)? locked;
  final Widget? Function(Map<String, Object?> r)? action;
  final Map<String, Object?> Function(Map<String, Object?> r)? csv;
  /// words about the ticked or found rows, e.g. their total
  final String Function(List<Map<String, Object?>> rows)? total;
  @override
  ConsumerState<RecordsList> createState() => _RecordsListState();
}

class _RecordsListState extends ConsumerState<RecordsList> {
  final _search = TextEditingController(), _ticked = <String>{}, _searchFocus = FocusNode();
  // sorted as this person left it, on every device
  String get _list => 'crud:${widget.table}';

  @override
  void dispose() {
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  String _id(Map<String, Object?> r) => '${r['id']}';

  List<Map<String, Object?>> _shown() {
    final w = widget, q = _search.text.trim().toLowerCase();
    final rows = q.isEmpty ? [...w.rows] : [for (final r in w.rows) if (w.cols.any((c) => c.text(r).toLowerCase().contains(q)) || r.values.any((v) => v is! Map && v is! List && '$v'.toLowerCase().contains(q))) r];
    final sort = tableSort(ref, _list), c = w.cols.where((c) => c.label == sort.by).firstOrNull;
    if (c == null) return rows;
    Comparable<Object?> key(Map<String, Object?> r) => c.by?.call(r) ?? c.text(r).toLowerCase();
    // equal rows keep their order, as today's lists do
    final keyed = [for (final (i, r) in rows.indexed) (key(r), i, r)]..sort((a, b) => switch (Comparable.compare(a.$1, b.$1)) { 0 => a.$2 - b.$2, final x => !sort.down ? x : -x });
    return [for (final x in keyed) x.$3];
  }

  Future<void> _delete(List<Map<String, Object?>> list) async {
    final w = widget, rs = [for (final r in list) if (!(w.locked?.call(r) ?? false)) r], one = rs.length == 1, what = w.what.toLowerCase();
    if (rs.isEmpty) return say(context, 'These rows can\'t be deleted: their day is closed', error: true);
    final names = rs.take(5).map(w.cols.first.text).join(', ');
    // an everyday list: one row goes at once, with Undo
    if (!(one && w.undo) && !await confirmAction(context, one ? 'Delete this $what?' : 'Delete ${rs.length} rows?', '${one ? '' : '$names${rs.length > 5 ? '…' : ''}. '}This cannot be undone.', 'Delete', danger: true,
        effects: ['${one ? '1 $what' : '${rs.length} rows'} removed on every device', if (rs.length < list.length) '${list.length - rs.length} left: their day is closed'])) {
      return;
    }
    await w.onDelete!(rs);
    if (mounted) setState(_ticked.clear);
  }

  @override
  Widget build(BuildContext context) {
    final sort = tableSort(ref, _list);
    final w = widget, rows = _shown(), theme = Theme.of(context), small = theme.textTheme.bodySmall;
    final ticked = [for (final r in rows) if (_ticked.contains(_id(r))) r];
    List<Map<String, Object?>> sheet() => [for (final r in ticked.isEmpty ? rows : ticked) w.csv?.call(r) ?? {for (final c in w.cols) c.label: c.by?.call(r) ?? c.text(r)}];
    void toggle(Map<String, Object?> r) => setState(() => _ticked.contains(_id(r)) ? _ticked.remove(_id(r)) : _ticked.add(_id(r)));
    Color? colour(RecTone? t) => switch (t) { RecTone.good => context.tones.ok, RecTone.bad => theme.colorScheme.error, null => null };

    Widget row(BuildContext context, int i) {
      final r = rows[i], locked = w.locked?.call(r) ?? false, act = w.action?.call(r), figure = w.cols.where((c) => c.figure).firstOrNull;
      final rest = [for (final c in w.cols.skip(1)) if (!c.figure && c.text(r).isNotEmpty) c.by != null && c.label != 'Date' ? '${c.label} ${c.text(r)}' : c.text(r)];
      final on = _ticked.contains(_id(r));
      return SwipeOpen(left: locked || w.onOpen == null || _ticked.isNotEmpty ? null : ('Edit', () => w.onOpen!(r)), child: Material(
        color: on ? theme.colorScheme.secondaryContainer : Colors.transparent,
        child: InkWell(
          key: ValueKey('row-${_id(r)}'),
          onLongPress: () => toggle(r),
          onTap: _ticked.isNotEmpty ? () => toggle(r) : locked || w.onOpen == null ? null : () => w.onOpen!(r),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: Row(children: [
                if (_ticked.isNotEmpty) Checkbox(semanticLabel: 'Tick ${w.cols.first.text(r)}', value: on, onChanged: (_) => toggle(r)),
                Expanded(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(w.cols.first.text(r), style: theme.textTheme.bodyLarge),
                  if (rest.isNotEmpty || locked) Text([...rest, if (locked) 'Day closed'].join(' · '), style: small),
                ])),
                const SizedBox(width: 12),
                Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
                  if (figure != null) Text(figure.text(r), style: TextStyle(fontWeight: FontWeight.w700, color: colour(figure.tone?.call(r)))),
                  if (act != null) Padding(padding: const EdgeInsets.only(top: 4), child: act),
                ]),
              ]),
            ),
          ),
        ),
      ));
    }

    final phone = MediaQuery.sizeOf(context).width < 600;
    Widget find(Widget f) => phone ? Expanded(child: f) : SizedBox(width: 220, child: f);
    Widget line(List<Widget> all) => phone ? Row(spacing: 4, children: all) : Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: all);
    return PageFrame(
      title: w.title,
      subtitle: w.subtitle,
      add: phone && w.onAdd != null ? (label: w.addLabel ?? 'Add', onTap: w.onAdd!) : null,
      addKey: const Key('add-record'),
      // ↑ ↓ Enter E Delete N / Space Ctrl+A Esc, as on every list (list_controls.dart)
      child: ListControls(
        ids: [for (final r in rows) _id(r)],
        ticks: _ticked,
        onTicks: () => setState(() {}),
        search: _searchFocus,
        onClearSearch: () => setState(_search.clear),
        onOpen: w.onOpen == null ? null : (i) => (w.locked?.call(rows[i]) ?? false) ? null : w.onOpen!(rows[i]),
        onEdit: w.onOpen == null ? null : (i) => (w.locked?.call(rows[i]) ?? false) ? null : w.onOpen!(rows[i]),
        onDelete: w.onDelete == null ? null : (list) => _delete([for (final i in list) rows[i]]),
        onNew: w.onAdd,
        builder: (context, state) => CustomScrollView(slivers: [
        SliverList.list(children: [
          if (w.header != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: w.header),
        ]),
        // the search stays in view while the list scrolls (1.62)
        PinnedHeaderSliver(child: ColoredBox(
          key: const Key('list-tools'),
          color: auroraOn(context) ? theme.colorScheme.surface : theme.scaffoldBackgroundColor,
          child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: line([
            if (w.onAdd != null && !phone) FilledButton.icon(key: const Key('add-record'), onPressed: w.onAdd, icon: const Icon(Icons.add), label: Text(w.addLabel ?? 'Add')),
            if (w.rows.isNotEmpty) find(TextField(key: const Key('list-search'), controller: _search, focusNode: _searchFocus, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search', isDense: true), onChanged: (_) => setState(() {}))),
            if (w.rows.length > 1)
              PopupMenuButton<int>(
                key: const Key('list-sort'),
                tooltip: 'Sort',
                icon: const Icon(Icons.sort),
                onSelected: (i) => setTableSort(ref, _list, w.cols[i].label, down: sort.by == w.cols[i].label ? !sort.down : w.cols[i].by != null),
                itemBuilder: (_) => [
                  for (final (i, c) in w.cols.indexed)
                    PopupMenuItem(value: i, child: Row(children: [Expanded(child: Text(c.label)), if (sort.by == c.label) Icon(sort.down ? Icons.arrow_downward : Icons.arrow_upward, size: 16)])),
                ],
              ),
            if (rows.isNotEmpty) ExportButtons(name: w.table, settings: w.settings, title: w.title, csv: sheet),
          ])),
        )),
        SliverList.list(children: [
          if (_ticked.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                Text('${ticked.length} ticked${w.total == null ? '' : ' · ${w.total!(ticked)}'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                TextButton(onPressed: () => setState(_ticked.clear), child: const Text('Clear')),
                if (w.onDelete != null) TextButton.icon(key: const Key('delete-ticked'), onPressed: ticked.isEmpty ? null : () => _delete(ticked), icon: const Icon(Icons.delete_outline), label: const Text('Delete')),
              ]),
            )
          else if (_search.text.trim().isNotEmpty)
            Padding(padding: const EdgeInsets.only(top: 6), child: Text('${rows.length} found${w.total == null ? '' : ' · ${w.total!(rows)}'}', style: small)),
          const SizedBox(height: 8),
          if (rows.isEmpty) EmptyState(w.rows.isEmpty ? w.empty : 'Nothing matches “${_search.text.trim()}”'),
        ]),
        SliverList.separated(itemCount: rows.length, separatorBuilder: (_, _) => const Divider(height: 1), itemBuilder: hued((c, i) => state(i).mark(row(c, i)))),
        if (w.footer != null) SliverToBoxAdapter(child: w.footer),
        const SliverToBoxAdapter(child: SizedBox(height: 16)),
        ]),
      ),
    );
  }
}
