// A page's records as a table where there is room for one, and the page's own list on a phone (src/datatable.tsx):
// a tap on a heading sorts, columns move, widen and hide (table_kit.dart), all kept on this device per table; money
// carries its currency in the heading (1.16); a column empty on every row is left out when it says so; 100 rows, then more.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../layout/layouts.dart';
import '../rules/js.dart';
import '../theme/line_colors.dart';
import 'table_kit.dart';

/// Where a table fits: the width of the page itself, without the menu
const tableRoom = 760.0;

class RecordCol<T> {
  const RecordCol(this.id, this.label, this.text, {this.sort, this.flex = 1, this.numeric = false, this.tone, this.cell, this.dropEmpty = false});
  final String id, label;
  final String Function(T r) text;
  /// what the rows are sorted by; its text when it has none
  final Comparable<Object?> Function(T r)? sort;
  final int flex;
  final bool numeric, dropEmpty;
  final Color? Function(T r)? tone;
  /// drawn in place of the text (a pill, a tick box)
  final Widget Function(T r)? cell;
}

/// [text] without its currency, when it begins with it ("UGX 1,200", "+UGX 5"); null when it is no such amount
String? bareMoney(String text, String currency) {
  final m = currency.isEmpty ? null : RegExp('^([+−-]?)${RegExp.escape(currency)}\\s+(.*)\$').firstMatch(text);
  return m == null ? null : '${m[1]}${m[2]}';
}

/// Whether every amount in a column is money, so the heading can carry the currency
bool moneyColumn(Iterable<String> texts, String currency) {
  var any = false;
  for (final t in texts) {
    if (!t.contains(RegExp(r'\d'))) continue; // "—", "Balanced"
    if (bareMoney(t, currency) == null) return false;
    any = true;
  }
  return any;
}

class RecordTable<T> extends ConsumerStatefulWidget {
  const RecordTable({super.key, required this.id, required this.rows, required this.cols, required this.currency, this.rowKey, this.onTap, this.actions, this.actionsWidth = 0, this.sortBy = '', this.sortDown = false, this.dim, this.foot});
  /// its name in the saved layouts
  final String id;
  final List<T> rows;
  final List<RecordCol<T>> cols;
  final String currency;
  final Key Function(T r)? rowKey;
  final void Function(T r)? onTap;
  final List<Widget> Function(T r)? actions;
  final double actionsWidth;
  final String sortBy;
  final bool sortDown;
  final bool Function(T r)? dim;
  /// the totals under the table, by column
  final Map<String, String>? foot;

  @override
  ConsumerState<RecordTable<T>> createState() => _RecordTableState<T>();
}

class _RecordTableState<T> extends ConsumerState<RecordTable<T>> {
  static const _page = 100;
  int _most = _page;

  @override
  Widget build(BuildContext context) {
    final w = widget, name = 't:${w.id}', t = Theme.of(context);
    final cols = [for (final c in w.cols) if (!c.dropEmpty || w.rows.any((r) => c.text(r).trim().isNotEmpty)) c];
    final sort = tableSort(ref, name, by: w.sortBy, down: w.sortDown), by = cols.where((c) => c.id == sort.by).firstOrNull;
    final rows = by == null ? w.rows : stableSort(w.rows, (a, b) {
            final x = by.sort?.call(a) ?? by.text(a).toLowerCase(), y = by.sort?.call(b) ?? by.text(b).toLowerCase();
            return sort.down ? Comparable.compare(y, x) : Comparable.compare(x, y);
          });
    final shown = rows.take(_most).toList();
    final money = {for (final c in cols) if (c.numeric && moneyColumn(shown.map(c.text), w.currency)) c.id};
    final choice = ColumnsChoice.of(ref, name, [for (final c in cols) ColourCol(money.contains(c.id) ? '${c.label} (${w.currency})' : c.label, key: c.id, numeric: c.numeric, flex: c.flex)]);
    final order = [for (final x in choice.shown) (x, cols.firstWhere((c) => c.id == x.id))];
    Widget cell(ColourCol head, RecordCol<T> c, T r, {required bool first}) {
      final said = c.text(r);
      return Expanded(
        flex: head.flex,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Align(
            alignment: c.numeric ? Alignment.centerRight : Alignment.centerLeft,
            child: c.cell?.call(r) ??
                Text(money.contains(c.id) ? bareMoney(said, w.currency) ?? said : said, semanticsLabel: said, textAlign: c.numeric ? TextAlign.right : TextAlign.left,
                    style: t.textTheme.bodyMedium?.copyWith(fontWeight: first ? FontWeight.w700 : null, color: c.tone?.call(r))),
          ),
        ),
      );
    }

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Align(alignment: Alignment.centerRight, child: Padding(padding: const EdgeInsets.only(bottom: 6), child: choice.button(context))),
      TableHead(choice, trailing: w.actionsWidth, sort: sort, onSort: (id) => setTableSort(ref, name, id, down: sort.by == id ? !sort.down : cols.firstWhere((c) => c.id == id).numeric)),
      for (final (i, r) in shown.indexed) ...[
        if (i > 0) const Divider(height: 1),
        Hued(
          key: w.rowKey?.call(r),
          index: i,
          child: Opacity(
            opacity: w.dim?.call(r) ?? false ? .6 : 1,
            child: InkWell(
              onTap: w.onTap == null ? null : () => w.onTap!(r),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 48),
                child: Row(children: [
                  const SizedBox(width: 4),
                  for (final (head, c) in order) cell(head, c, r, first: c.id == cols.first.id),
                  if (w.actionsWidth > 0) SizedBox(width: w.actionsWidth, child: Wrap(alignment: WrapAlignment.end, crossAxisAlignment: WrapCrossAlignment.center, spacing: 6, runSpacing: 4, children: w.actions?.call(r) ?? const [])),
                ]),
              ),
            ),
          ),
        ),
      ],
      if (w.foot != null)
        Row(children: [
          const SizedBox(width: 4),
          for (final (head, c) in order)
            Expanded(
              flex: head.flex,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(money.contains(c.id) ? bareMoney(w.foot![c.id] ?? '', w.currency) ?? w.foot![c.id] ?? '' : w.foot![c.id] ?? '', textAlign: c.numeric ? TextAlign.right : TextAlign.left, style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
          SizedBox(width: w.actionsWidth),
        ]),
      if (rows.length > _most)
        Padding(
          padding: const EdgeInsets.all(10),
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text('Showing $_most of ${rows.length}', style: t.textTheme.bodySmall),
            const SizedBox(width: 12),
            TextButton(onPressed: () => setState(() => _most += _page), child: const Text('Show more')),
          ]),
        ),
    ]);
  }
}

/// [table] where it fits, else [list]
class TableOrList extends StatelessWidget {
  const TableOrList({super.key, required this.table, required this.list});
  final WidgetBuilder table, list;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, box) => box.maxWidth >= tableRoom && MediaQuery.textScalerOf(context).scale(1) < 1.5 ? table(context) : list(context));
}
