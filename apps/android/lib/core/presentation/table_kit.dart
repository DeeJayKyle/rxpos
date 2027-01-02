// Tables and lists, UI batch 3 (C), as src/tablekit.jsx:
//   LoadMore       C7: 100 rows, then more as the list is scrolled ("Showing 100 of 2,340"), no page buttons
//   ColumnsChoice  C2: a "Columns" button and headings that move and resize; the person's layout follows them
//   SwipeRow       C10: on a phone, a row swiped to the left shows its actions (Call, WhatsApp, Print, Refund…)
//   SwipeOpen      1.62: on a phone, a swiped row opens (View or Edit); never saves, sells, sends or deletes
//   sideDialogs    C8: on screens 1280 px and wider a row's details open as a panel on the right, the list stays
//   HealthBar      C9: a thin bar of stock against the reorder level (2 × reorder = full)
//   CellEdit       C5: a figure edited in the table: Enter saves, Esc cancels
import 'dart:async';

import 'package:flutter/gestures.dart' show DragStartBehavior;
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../layout/layouts.dart';
import '../rules/js.dart';
import '../theme/line_colors.dart' show ColourCol, ColourTableHead;
import '../theme/themes.dart' show TonesOfContext;

/// C7: how many rows to draw; grows by [step] when the list nears its end. Wrap the list in [listen].
class LoadMore {
  LoadMore(this.onChange, {this.step = 100});
  final VoidCallback onChange;
  final int step;
  int _n = 100;
  String _key = '';
  int shown(int total, String key) {
    if (key != _key) {
      _key = key;
      _n = step;
    }
    return total < _n ? total : _n;
  }

  void more() {
    _n += step;
    onChange();
  }

  /// more rows as the list is scrolled near its end
  Widget listen({required int total, required Widget child}) => NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.axis == Axis.vertical && n.metrics.extentAfter < 400 && _n < total) more();
          return false;
        },
        child: child,
      );

  /// the line under the list: "Showing 100 of 2,340" and a button for the rest
  Widget footer(BuildContext context, int total) {
    final n = total < _n ? total : _n;
    if (n >= total) return const SizedBox.shrink(); // all drawn: nothing to say
    return Padding(
      key: const Key('load-more'),
      padding: const EdgeInsets.all(10),
      child: Wrap(alignment: WrapAlignment.center, crossAxisAlignment: WrapCrossAlignment.center, spacing: 12, children: [
        Text('Showing $n of $total', style: Theme.of(context).textTheme.bodySmall),
        if (n < total) TextButton(onPressed: more, child: Text('Show ${total - n < step ? total - n : step} more')),
      ]),
    );
  }
}

/// C2: a table's columns as the person arranged them (core/layout/layouts.dart): order, widths and the hidden ones left
/// out. The first stays first and shown.
class ColumnsChoice {
  ColumnsChoice(this.key, this.all, this._ref, Rec saved) : _saved = saved {
    final want = [for (final x in (saved['order'] as List?) ?? const []) '$x'], fixed = all.first.id, ids = [for (final c in all) c.id];
    order = [fixed, ...want.where((l) => l != fixed && ids.contains(l)), ...ids.where((l) => l != fixed && !want.contains(l))];
    hidden = {for (final x in (saved['hidden'] as List?) ?? const []) '$x'}..remove(fixed);
  }
  final String key;
  final List<ColourCol> all;
  final WidgetRef _ref;
  final Rec _saved;
  late final List<String> order;
  late final Set<String> hidden;

  static ColumnsChoice of(WidgetRef ref, String key, List<ColourCol> all) => ColumnsChoice(key, all, ref, ref.watch(layoutProvider(('columns', key))));

  String get fixed => all.first.id;
  String label(String id) => all.firstWhere((c) => c.id == id).title;
  bool get changed => ['order', 'hidden', 'widths'].any((k) => switch (_saved[k]) { final List<Object?> l => l.isNotEmpty, final Map<Object?, Object?> m => m.isNotEmpty, _ => false });
  Rec get _widths => rec(_saved['widths']);

  /// the columns shown, in order, as wide as chosen
  late final List<ColourCol> shown = [for (final id in order) if (!hidden.contains(id)) _sized(all.firstWhere((c) => c.id == id))];
  // widths are shares of the table, so it always fits the screen; an ordinary share of 1 counts as 40 px
  ColourCol _sized(ColourCol c) => ColourCol(c.title, key: c.key, numeric: c.numeric, flex: num0(_widths[c.id]) > 0 ? num0(_widths[c.id]).round() : c.flex * 40);

  /// [cells], one for each of [all] as it stands there, in the order shown
  List<Widget> arrange(List<Widget> cells) => [for (final c in shown) cells[all.indexWhere((x) => x.id == c.id)]];

  void _save(Rec value) => unawaited(_ref.read(layoutsProvider.notifier).change('columns', key, value));
  void toggle(String id) => _save({..._saved, 'hidden': hidden.contains(id) ? ([...hidden]..remove(id)) : [...hidden, id]});
  void step(String id, int by) {
    final i = order.indexOf(id), to = i + by;
    if (i > 0 && to > 0 && to < order.length) _save({..._saved, 'order': moved(order, id, order[to])});
  }

  void moveTo(String id, String to) {
    if (id == fixed || id == to) return;
    _save({..._saved, 'order': to == fixed ? [fixed, id, ...order.where((x) => x != fixed && x != id)] : moved(order, id, to)});
  }

  void reset() => _save(const {});

  /// Makes column [id] [px] wide in a table [room] wide: the share that draws it so
  void resize(String id, double px, double room) {
    final others = shown.where((c) => c.id != id).fold(0, (a, c) => a + c.flex);
    if (others == 0 || room <= 0) return;
    final want = px.clamp(48.0, room * .8);
    _save({..._saved, 'widths': {..._widths, id: jsRound((want * others / (room - want)).clamp(48.0, 900.0)).toInt()}});
  }

  Future<void> choose(BuildContext context) => showDialog<void>(context: context, builder: (_) => _ColumnsDialog(key, all));

  /// the "Columns" button: a dialog with a tick and up / down for each column
  Widget button(BuildContext context) => OutlinedButton.icon(
        key: Key('columns-$key'),
        onPressed: () => choose(context),
        icon: const Icon(Icons.view_column_outlined, size: 18),
        label: const Text('Columns'),
      );
}

class _ColumnsDialog extends ConsumerWidget {
  const _ColumnsDialog(this.table, this.all);
  final String table;
  final List<ColourCol> all;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ColumnsChoice.of(ref, table, all);
    return AlertDialog(
      title: const Text('Columns'),
      scrollable: true,
      content: SizedBox(
        width: 320,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          for (final (i, id) in c.order.indexed)
            Row(key: Key('col-${c.label(id)}'), children: [
              Checkbox(semanticLabel: c.label(id), value: !c.hidden.contains(id), onChanged: i == 0 ? null : (_) => c.toggle(id)),
              Expanded(child: Text(c.label(id))),
              IconButton(tooltip: 'Move ${c.label(id)} up', onPressed: i <= 1 ? null : () => c.step(id, -1), icon: const Icon(Icons.arrow_upward, size: 18)),
              IconButton(tooltip: 'Move ${c.label(id)} down', onPressed: i == 0 || i == c.order.length - 1 ? null : () => c.step(id, 1), icon: const Icon(Icons.arrow_downward, size: 18)),
            ]),
          const SizedBox(height: 8),
          Text('In the table, hold a heading and drag it to move it, or drag its right edge to make it wider.', style: Theme.of(context).textTheme.bodySmall),
        ]),
      ),
      actions: [
        TextButton(onPressed: c.changed ? c.reset : null, child: const Text('Standard columns')),
        FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Done')),
      ],
    );
  }
}

/// The headings of a table whose columns can be arranged: a tap sorts, holding and dragging moves, the right edge
/// resizes. Rows below use the same [ColumnsChoice.shown].
class TableHead extends StatelessWidget {
  const TableHead(this.cols, {super.key, this.trailing = 0, this.sort = (by: '', down: false), this.onSort});
  final ColumnsChoice cols;
  final double trailing;
  final TableSort sort;
  /// a tap on a heading, with its column's id
  final ValueChanged<String>? onSort;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, box) {
        final room = box.maxWidth - trailing - 4, total = cols.shown.fold(0, (a, c) => a + c.flex);
        final sorted = cols.shown.where((c) => c.id == sort.by).firstOrNull;
        var x = 4.0;
        return Stack(children: [
          ColourTableHead(columns: cols.shown, trailing: trailing, sortBy: sorted?.title ?? '', descending: sort.down,
              onSort: onSort == null ? null : (t) => onSort!(cols.shown.firstWhere((c) => c.title == t).id)),
          for (final c in cols.shown)
            () {
              final w = room * c.flex / total, left = x;
              x += w;
              return Positioned(left: left, top: 0, bottom: 0, width: w, child: _HeadGrip(cols, c, w, room));
            }(),
        ]);
      });
}

class _HeadGrip extends StatefulWidget {
  const _HeadGrip(this.cols, this.col, this.width, this.room);
  final ColumnsChoice cols;
  final ColourCol col;
  final double width, room;
  @override
  State<_HeadGrip> createState() => _HeadGripState();
}

class _HeadGripState extends State<_HeadGrip> {
  double? _dx;
  @override
  Widget build(BuildContext context) {
    final c = widget.cols, id = widget.col.id, t = Theme.of(context), line = t.colorScheme.primary;
    return DragTarget<(String, String)>(
      onWillAcceptWithDetails: (d) => d.data.$1 == c.key && d.data.$2 != id,
      onAcceptWithDetails: (d) => c.moveTo(d.data.$2, id),
      builder: (context, over, _) => Stack(clipBehavior: Clip.none, children: [
        // a tap goes through to the heading under it, which sorts
        Positioned.fill(
          child: id == c.fixed
              ? const SizedBox()
              : LongPressDraggable<(String, String)>(
                  data: (c.key, id),
                  hitTestBehavior: HitTestBehavior.translucent,
                  feedback: Material(elevation: 6, borderRadius: BorderRadius.circular(8), child: Padding(padding: const EdgeInsets.all(12), child: Text(widget.col.title))),
                  child: const SizedBox.expand(),
                ),
        ),
        if (over.isNotEmpty) Positioned.fill(child: IgnorePointer(child: DecoratedBox(decoration: BoxDecoration(border: Border.all(color: line, width: 2))))),
        Positioned(
          right: 0, top: 0, bottom: 0, width: 24,
          child: MouseRegion(
            cursor: SystemMouseCursors.resizeColumn,
            opaque: false,
            hitTestBehavior: HitTestBehavior.translucent,
            child: GestureDetector(
              key: ValueKey('resize-${widget.col.title}'),
              behavior: HitTestBehavior.translucent,
              onHorizontalDragStart: (_) => setState(() => _dx = 0),
              onHorizontalDragUpdate: (d) => setState(() => _dx = (_dx ?? 0) + d.delta.dx),
              onHorizontalDragCancel: () => setState(() => _dx = null),
              onHorizontalDragEnd: (_) {
                c.resize(id, widget.width + (_dx ?? 0), widget.room);
                setState(() => _dx = null);
              },
            ),
          ),
        ),
        // where the edge will be when the finger lifts
        if (_dx != null) Positioned(left: widget.width + _dx!, top: 0, bottom: 0, width: 2, child: ColoredBox(color: line)),
      ]),
    );
  }
}

/// C9: stock against the reorder level (twice the reorder level fills it), shaded by its state
class HealthBar extends StatelessWidget {
  const HealthBar({super.key, required this.stock, required this.reorder, this.width = 110});
  final double stock, reorder, width;
  @override
  Widget build(BuildContext context) {
    final s = stock < 0 ? 0.0 : stock;
    final full = reorder > 0 ? reorder * 2 : (s > 1 ? s : 1);
    final k = (s / full).clamp(0.0, 1.0);
    final state = s <= 0 ? 'out' : reorder > 0 && s <= reorder ? 'low' : 'ok';
    final color = state == 'out' ? Theme.of(context).colorScheme.error : state == 'low' ? context.tones.warn : context.tones.ok;
    return Semantics(
      label: 'Stock ${state == 'ok' ? 'good' : state}',
      child: Container(
        key: Key('health-$state'),
        width: width,
        height: 4,
        margin: const EdgeInsets.only(top: 4),
        decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(99)),
        alignment: Alignment.centerLeft,
        child: FractionallySizedBox(widthFactor: s > 0 && k < .04 ? .04 : k, child: Container(decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(99)))),
      ),
    );
  }
}

/// What a swipe does to a row: its button's word, and the same thing that button does
typedef SwipeTo = (String label, VoidCallback run);

/// 1.62, phones only: a row swiped left opens it ([left]: its View or Edit), swiped right its second choice ([right]).
/// Give it only what opens something, never what saves, sells, sends or removes. A swipe that starts at the screen's
/// edge is Android's own Back (src/phonetouch.ts: 72 to go, 28 from the edge, 110 at most).
class SwipeOpen extends StatefulWidget {
  const SwipeOpen({super.key, required this.child, this.left, this.right});
  final Widget child;
  final SwipeTo? left, right;
  @override
  State<SwipeOpen> createState() => _SwipeOpenState();
}

class _SwipeOpenState extends State<SwipeOpen> {
  static const _go = 72.0, _edge = 28.0, _most = 110.0;
  double _dx = 0;
  bool _on = false;

  void _end({bool run = false}) {
    final to = !run || _dx.abs() < _go ? null : _dx < 0 ? widget.left : widget.right;
    setState(() {
      _dx = 0;
      _on = false;
    });
    to?.$2();
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width, t = Theme.of(context);
    if (wide > 760 || (widget.left == null && widget.right == null)) return widget.child;
    final to = _dx < 0 ? widget.left : _dx > 0 ? widget.right : null;
    return GestureDetector(
      excludeFromSemantics: true, // the row's own buttons say the same to a screen reader
      dragStartBehavior: DragStartBehavior.down,
      onHorizontalDragStart: (d) => _on = d.globalPosition.dx >= _edge && d.globalPosition.dx <= wide - _edge,
      onHorizontalDragUpdate: (d) {
        if (!_on) return;
        setState(() => _dx += d.delta.dx);
      },
      onHorizontalDragEnd: (_) => _end(run: _on),
      onHorizontalDragCancel: _end,
      child: Stack(fit: StackFit.passthrough, children: [
        if (to != null)
          Positioned.fill(
            child: ColoredBox(
              color: _dx.abs() >= _go ? t.colorScheme.primary : t.colorScheme.surfaceContainerHighest,
              child: Align(
                alignment: _dx < 0 ? Alignment.centerRight : Alignment.centerLeft,
                child: SizedBox(
                  width: _most,
                  child: Text(to.$1, key: const Key('swipe-to'), textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontWeight: FontWeight.w700, color: _dx.abs() >= _go ? t.colorScheme.onPrimary : t.colorScheme.onSurface)),
                ),
              ),
            ),
          ),
        Transform.translate(
          key: const ValueKey('row'),
          offset: Offset(to == null ? 0 : _dx.clamp(-_most, _most), 0),
          child: ColoredBox(color: to == null ? Colors.transparent : t.colorScheme.surface, child: widget.child),
        ),
      ]),
    );
  }
}

/// C10: on a phone, swipe the row to the left to show its actions; swipe back (or use one) to hide them. Swiped right
/// while they are hidden, the row opens ([open], 1.62).
class SwipeRow extends StatefulWidget {
  const SwipeRow({super.key, required this.child, required this.actions, this.open});
  final VoidCallback? open;
  final Widget child;
  /// (label, icon, run)
  final List<(String, IconData, VoidCallback)> actions;
  @override
  State<SwipeRow> createState() => _SwipeRowState();
}

class _SwipeRowState extends State<SwipeRow> {
  bool _open = false, _edge = false;
  double _dx = 0;
  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width;
    if ((widget.actions.isEmpty && widget.open == null) || wide >= 600) return widget.child;
    return GestureDetector(
      dragStartBehavior: DragStartBehavior.down,
      onHorizontalDragStart: (d) {
        _dx = 0;
        _edge = d.globalPosition.dx < 28 || d.globalPosition.dx > wide - 28;
      },
      onHorizontalDragUpdate: (d) => _dx += d.delta.dx,
      onHorizontalDragEnd: (_) {
        if (_edge) return; // Android's own Back
        if (_dx < -40 && widget.actions.isNotEmpty) setState(() => _open = true);
        if (_dx > 40 && _open) {
          setState(() => _open = false);
        } else if (_dx >= 72) {
          widget.open?.call();
        }
      },
      child: Stack(children: [
        widget.child,
        if (_open)
          Positioned.fill(
            child: Align(
              alignment: Alignment.centerRight,
              child: Container(
                key: const Key('swipe-actions'),
                padding: const EdgeInsets.symmetric(horizontal: 8),
                decoration: BoxDecoration(gradient: LinearGradient(colors: [Theme.of(context).colorScheme.surface.withValues(alpha: 0), Theme.of(context).colorScheme.surface], stops: const [0, .12])),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const SizedBox(width: 16),
                  for (final (label, icon, run) in widget.actions)
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: FilledButton.tonalIcon(onPressed: () {
                        setState(() => _open = false);
                        run();
                      }, icon: Icon(icon, size: 16), label: Text(label)),
                    ),
                ]),
              ),
            ),
          ),
      ]),
    );
  }
}

// C8: showAppDialog(side: true) in app_dialog.dart

/// C5: a figure edited in place: tap it, type, Enter saves, Esc cancels
class CellEdit extends StatefulWidget {
  const CellEdit({super.key, required this.text, required this.value, required this.onSave, this.enabled = true, this.label = ''});
  final String text, label;
  final double value;
  final Future<void> Function(double v) onSave;
  final bool enabled;
  @override
  State<CellEdit> createState() => _CellEditState();
}

class _CellEditState extends State<CellEdit> {
  TextEditingController? _c;
  final _f = FocusNode();
  @override
  void dispose() {
    _c?.dispose();
    _f.dispose();
    super.dispose();
  }

  void _save() {
    final v = double.tryParse((_c?.text ?? '').replaceAll(',', '').trim());
    setState(() => _c = null);
    if (v == null || v < 0) {
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(const SnackBar(content: Text('Type a number of 0 or more')));
      return;
    }
    if (v != widget.value) widget.onSave(v);
  }

  @override
  Widget build(BuildContext context) {
    if (_c == null) {
      if (!widget.enabled) return Text(widget.text);
      return InkWell(
        onTap: () => setState(() {
          final t = widget.value == widget.value.roundToDouble() ? '${widget.value.round()}' : '${widget.value}';
          _c = TextEditingController(text: t)..selection = TextSelection(baseOffset: 0, extentOffset: t.length);
          WidgetsBinding.instance.addPostFrameCallback((_) => _f.requestFocus());
        }),
        child: Tooltip(
          message: 'Tap to change (Enter saves, Esc cancels)',
          child: ConstrainedBox(
            constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
            child: Align(
              alignment: Alignment.centerRight,
              widthFactor: 1,
              heightFactor: 1,
              child: Container(
                decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Theme.of(context).dividerColor, style: BorderStyle.solid))),
                child: Text(widget.text),
              ),
            ),
          ),
        ),
      );
    }
    return SizedBox(
      width: 96,
      child: Focus(
        onKeyEvent: (_, e) {
          if (e is KeyDownEvent && e.logicalKey == LogicalKeyboardKey.escape) {
            setState(() => _c = null);
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: TextField(
          key: Key('cell-edit-${widget.label}'),
          controller: _c,
          focusNode: _f,
          autofocus: true,
          textAlign: TextAlign.right,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(isDense: true, labelText: widget.label.isEmpty ? null : widget.label, floatingLabelBehavior: FloatingLabelBehavior.never),
          onSubmitted: (_) => _save(),
          onTapOutside: (_) => setState(() => _c = null),
        ),
      ),
    );
  }
}
