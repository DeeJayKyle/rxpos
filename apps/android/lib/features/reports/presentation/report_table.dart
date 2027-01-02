import '../../../core/presentation/record_table.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/entities/settings.dart';
import '../../../core/layout/layouts.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/table_kit.dart' show ColumnsChoice;
import '../../../core/rules/js.dart' show stableSort;
import '../../../core/theme/line_colors.dart' show ColourCol;
import '../../../core/theme/themes.dart' show TonesOfContext;

/// `1 sale`, `2 sales`; [many] when it isn't just an s
String countOf(int n, String one, [String? many]) => '$n ${n == 1 ? one : many ?? '${one}s'}';

enum ReportTone { good, warn, bad }

/// One column of a report: what it shows, a smaller second line, what it sorts by and what goes into the spreadsheet.
class ReportCol<T> {
  const ReportCol(this.key, this.label, this.text, {this.id, this.sub, this.sort, this.csv, this.tone, this.numeric = false});
  /// its name in a saved layout, where it isn't its name in the spreadsheet
  final String? id;
  String get column => id ?? key;
  final String key, label;
  final String Function(T r) text;
  final String? Function(T r)? sub;
  final Comparable<Object?> Function(T r)? sort;
  final Object? Function(T r)? csv;
  final ReportTone? Function(T r)? tone;
  final bool numeric;
}

/// A report's rows and columns, for the page, the PDF and the spreadsheet alike. The first column names the row.
class ReportData<T> {
  const ReportData({required this.name, required this.heading, required this.cols, required this.rows, required this.empty, this.sheet, this.table = ''});

  /// Its name in a saved layout (today's table id); '' for one that isn't arranged
  final String table;

  /// The spreadsheet's rows when they are not simply the columns shown
  final List<Map<String, Object?>> Function()? sheet;
  final String name, heading, empty;
  final List<ReportCol<T>> cols;
  final List<T> rows;

  PdfTable pdf() => PdfTable(heading: heading, head: [for (final c in cols) c.label], numeric: [for (final (i, c) in cols.indexed) if (c.numeric) i],
      body: [for (final r in rows) [for (final c in cols) _plain(c, r)]]);

  String _plain(ReportCol<T> c, T r) => [c.text(r), c.sub?.call(r) ?? ''].where((x) => x.isNotEmpty).join('\n');

  List<Map<String, Object?>> csv() => sheet != null ? sheet!() : [for (final r in rows) {for (final c in cols) c.key: c.csv == null ? c.text(r) : c.csv!(r)}];
}

/// A report as a table with headings to sort by, or on a phone as one block per row. A hundred rows at a time.
class ReportTable<T> extends ConsumerStatefulWidget {
  const ReportTable(this.data, {super.key, required this.settings, this.title, this.above, this.note, this.action, this.brief = true});

  /// On a phone a long report starts as its first five rows, name and main figure (1.62). PDFs and spreadsheets have every row.
  final bool brief;

  /// What can be done with a row, at its end
  final Widget Function(T r)? action;

  /// What stands between the heading and the rows, and a line of explanation under them
  final Widget? above;
  final String? note;
  final ReportData<T> data;
  final PharmacySettings settings;
  final String? title;
  @override
  ConsumerState<ReportTable<T>> createState() => _ReportTableState<T>();
}

class _ReportTableState<T> extends ConsumerState<ReportTable<T>> {
  static const _page = 100, _few = 5;
  TableSort _own = (by: '', down: true);
  int _most = _page;
  bool _all = false;

  Color? _colour(BuildContext context, ReportTone? t) => switch (t) {
        ReportTone.good => context.tones.ok,
        ReportTone.warn => context.tones.warn,
        ReportTone.bad => Theme.of(context).colorScheme.error,
        null => null,
      };

  @override
  Widget build(BuildContext context) {
    final d = widget.data, small = Theme.of(context).textTheme.bodySmall;
    final rows = [...d.rows];
    final name = 't:${d.table}', kept = d.table.isNotEmpty;
    final now = kept ? tableSort(ref, name) : _own, sort = d.cols.where((c) => c.column == now.by).firstOrNull?.sort;
    if (sort != null) rows.setAll(0, stableSort(rows.toList(), (a, b) => now.down ? Comparable.compare(sort(b), sort(a)) : Comparable.compare(sort(a), sort(b))));
    final choice = kept ? ColumnsChoice.of(ref, name, [for (final c in d.cols) ColourCol(c.label, key: c.column, numeric: c.numeric)]) : null;
    final cols = choice == null ? d.cols : [for (final x in choice.shown) d.cols.firstWhere((c) => c.column == x.id)];
    final shown = rows.take(_most).toList();
    final cur = widget.settings.currency, money = {for (final c in cols) if (c.numeric && moneyColumn(shown.map(c.text), cur)) c.column};
    Widget value(ReportCol<T> c, T r, {bool right = false, bool strong = false, bool bare = false}) {
      final sub = c.sub?.call(r) ?? '';
      return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: right ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
        Text(bare && money.contains(c.column) ? bareMoney(c.text(r), cur) ?? c.text(r) : c.text(r), semanticsLabel: c.text(r), textAlign: right ? TextAlign.end : null, style: TextStyle(fontWeight: strong ? FontWeight.w700 : null, color: _colour(context, c.tone?.call(r)))),
        if (sub.isNotEmpty) Text(sub, textAlign: right ? TextAlign.end : null, style: small),
      ]);
    }

    final longOnPhone = widget.brief && widget.action == null && rows.length > _few && MediaQuery.sizeOf(context).width <= 760 && cols.any((c) => c.numeric), few = longOnPhone && !_all;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(widget.title ?? d.heading, style: Theme.of(context).textTheme.titleMedium)),
            if (choice != null && d.rows.isNotEmpty) IconButton(key: Key('columns-$name'), tooltip: 'Columns', onPressed: () => choice.choose(context), icon: const Icon(Icons.view_column_outlined)),
            if (d.rows.isNotEmpty) ExportButtons(name: d.name, settings: widget.settings, csv: d.csv),
          ]),
          const SizedBox(height: 6),
          if (widget.above != null) Padding(padding: const EdgeInsets.only(bottom: 6), child: Align(alignment: Alignment.centerLeft, child: widget.above)),
          if (d.rows.isEmpty)
            Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(d.empty))
          else
            LayoutBuilder(builder: (context, box) {
              if (few) {
                final figures = [for (final c in cols) if (c.numeric) c], main = figures.where((c) => c.column == now.by).firstOrNull ?? figures.where((c) => const ['amount', 'total', 'value', 'revenue'].contains(c.column)).firstOrNull ?? figures.last;
                final name = cols.firstWhere((c) => !c.numeric, orElse: () => cols.first);
                return Column(key: const Key('report-short'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Row(children: [Expanded(child: Text(name.label, style: small)), Text(main.label, style: small)]),
                  for (final r in rows.take(_few)) ...[
                    const Divider(height: 1),
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Text(name.text(r))), const SizedBox(width: 12), value(main, r, right: true, strong: true)]),
                    ),
                  ],
                  OutlinedButton.icon(key: const Key('report-full'), onPressed: () => setState(() => _all = true), icon: const Icon(Icons.table_rows_outlined, size: 18), label: Text('Show the full table (${rows.length})')),
                ]);
              }
              if (box.maxWidth < 640) {
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (longOnPhone) Align(alignment: Alignment.centerLeft, child: TextButton.icon(key: const Key('report-less'), onPressed: () => setState(() => _all = false), icon: const Icon(Icons.unfold_less, size: 18), label: const Text('Show the short list'))),
                  for (final (i, r) in shown.indexed) ...[
                    if (i > 0) const Divider(height: 1),
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        if (widget.action == null)
                          value(cols.first, r, strong: true)
                        else
                          Row(children: [Expanded(child: value(cols.first, r, strong: true)), widget.action!(r)]),
                        const SizedBox(height: 4),
                        for (final c in cols.skip(1))
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 2),
                            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Expanded(flex: 2, child: Text(c.label, style: small)),
                              const SizedBox(width: 8),
                              Expanded(flex: 3, child: value(c, r, right: true)),
                            ]),
                          ),
                      ]),
                    ),
                  ],
                ]);
              }
              return SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: ConstrainedBox(
                  constraints: BoxConstraints(minWidth: box.maxWidth),
                  child: DataTable(
                    sortColumnIndex: switch (cols.indexWhere((c) => c.column == now.by)) { -1 => null, final i => i },
                    sortAscending: !now.down,
                    columnSpacing: 20,
                    horizontalMargin: 8,
                    dataRowMinHeight: 44,
                    dataRowMaxHeight: double.infinity,
                    columns: [
                      for (final c in cols)
                        DataColumn(label: Text(money.contains(c.column) ? '${c.label} ($cur)' : c.label), numeric: c.numeric, onSort: c.sort == null ? null : (_, _) {
                          // the biggest first, then the other way round
                          final down = now.by == c.column ? !now.down : c.numeric;
                          kept ? setTableSort(ref, name, c.column, down: down) : setState(() => _own = (by: c.column, down: down));
                        }),
                      if (widget.action != null) const DataColumn(label: Text('Actions')),
                    ],
                    rows: [
                      for (final r in shown)
                        DataRow(cells: [
                          for (final (i, c) in cols.indexed)
                            DataCell(Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 260), child: value(c, r, right: c.numeric, strong: i == 0, bare: true)))),
                          if (widget.action != null) DataCell(widget.action!(r)),
                        ]),
                    ],
                  ),
                ),
              );
            }),
          if (!few && rows.length > _most)
            Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => setState(() => _most += _page), child: Text('Show more (${rows.length - _most} left)'))),
          if (widget.note != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(widget.note!, style: small)),
        ]),
      ),
    );
  }
}
