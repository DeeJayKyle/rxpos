// The clean dashboard's parts (src/pages/Dashboard.jsx; the owner's choice, 2026-11-15): stock health with a gauge,
// the top medicines of the period, cards rising in one after another (the reference video) and Choose cards.
import 'package:rxpos/core/theme/themes.dart' show TonesOfContext;
import 'dart:convert';
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';

import '../../../core/rules/money.dart';
import '../domain/clean_dashboard.dart';
import '../domain/figures.dart';

/// The dashboard's cards: id, name, columns of 12 on a wide screen, shown at first (the owner's choice, 29 Dec 2026:
/// the figures, stock value, monthly sales, sales against expenses, the daily trend and the ten best sellers)
const dashWidgets = [
  ('figures', 'Sales, expenses, soon expiring, staff accounts', 12, true),
  ('totals', 'Medicines, stock value, gross profit, receipts', 12, true),
  ('monthly', 'Total monthly sales', 6, true),
  ('salesexp', 'Sales vs expenses (this year)', 6, true),
  ('chart', 'Sales chart', 6, true),
  ('top', 'Top 10 medicines', 6, true),
  ('bento', 'Last 7 days and the next step (dark card)', 12, false),
  ('health', 'Stock health', 4, false),
  ('recent', 'Latest sales', 8, false),
  ('busy', 'Busy hours (sales by day and hour)', 12, false),
  ('checks', 'Sales and stock to check (when there are some)', 12, true),
  ('stockctl', 'Stock controls (shrinkage, deliveries, reminders)', 8, false),
  ('sellfirst', 'Sell these first (expiring soonest)', 4, false),
  ('alertcentre', 'Needs a look (alert centre)', 4, false),
  ('staffboard', 'Sales by staff today (with the day’s target)', 4, false),
  ('whosin', 'Who is in today', 4, false),
  ('momo', 'Mobile Money today (to match the statement)', 6, false),
  ('alerts', 'Stock alert tiles', 12, false),
  ('promote', 'Promote today', 6, false),
  ('weather', 'Weather and storage', 6, false),
];

/// The cards about sales and money: only with "Sales and money on the Dashboard"
const salesCards = {'staffboard', 'momo', 'figures', 'bento', 'chart', 'top', 'recent', 'busy', 'monthly', 'salesexp'};

/// Who sees no sales figures starts with the stock cards instead, or the page would be almost empty
const _stockStart = {'health', 'alertcentre', 'sellfirst'};

/// This device's dashboard (deviceValueProvider 'dash'): the period chip, the cards' order and which are shown.
/// Only what was changed is kept, so a card added in a later version still appears.
class DashLayout {
  const DashLayout._({required this.period, required this.order, required this.shown, required this.sizes, required this.chosen, required this._raw});
  final String period;
  final List<String> order;
  final Set<String> shown;

  /// this device chose its cards itself
  final bool chosen;

  /// each card's width in the 12-column grid, changed by dragging its edge or from its menu (2026-11-20)
  final Map<String, int> sizes;
  final Map<String, Object?> _raw;

  /// [money]: the person has "Sales and money on the Dashboard"
  factory DashLayout.parse(String? raw, {bool money = true}) {
    Map<String, Object?> j = const {};
    try {
      if (raw != null && raw.isNotEmpty) j = (jsonDecode(raw) as Map).cast<String, Object?>();
    } catch (_) {}
    final ids = [for (final w in dashWidgets) if (money || !salesCards.contains(w.$1)) w.$1];
    final hadOrder = j['order'] is List, had = {for (final x in (j['order'] as List? ?? const [])) '$x'};
    final order = [...had.where(ids.contains), ...ids.where((i) => !had.contains(i))], chosen = j['shown'] is List;
    final shown = chosen
        ? {for (final x in j['shown']! as List) '$x', if (hadOrder) for (final w in dashWidgets) if (w.$4 && !had.contains(w.$1)) w.$1}
        // without sales and money, the stock tiles stand in for the figures
        : {for (final w in dashWidgets) if (w.$4 || (!money && (_stockStart.contains(w.$1) || w.$1 == 'alerts'))) w.$1};
    final p = '${j['period'] ?? 'today'}';
    return DashLayout._(
      period: money && periods.any((x) => x.$1 == p) ? p : 'today', order: order, shown: shown, chosen: chosen, raw: j,
      sizes: {for (final e in ((j['sizes'] as Map?) ?? const {}).entries) if (e.value is num) '${e.key}': (e.value as num).toInt().clamp(3, 12)},
    );
  }

  /// the home screen's own order and sizes (home_layout.dart)
  Map<String, Object?> get home => _raw['home'] is Map ? (_raw['home']! as Map).cast<String, Object?>() : const {};

  String encode({String? period, List<String>? order, Set<String>? shown, Map<String, int>? sizes, Map<String, Object?>? home}) =>
      jsonEncode({..._raw, 'home': ?home, 'period': ?period, 'order': ?order, if (shown != null) ...{'shown': [...shown], 'order': order ?? this.order}, 'sizes': ?sizes});

  /// [id] moved to just before [before] (to the end when null)
  List<String> moved(String id, String? before) {
    final o = [...order]..remove(id);
    o.insert(before == null ? o.length : o.indexOf(before), id);
    return o;
  }
}

/// A card rising in with a soft fade, one after another by [index] (off with reduced motion)
class RiseIn extends StatelessWidget {
  const RiseIn({super.key, required this.index, required this.child});
  final int index;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    if (MediaQuery.of(context).disableAnimations) return child;
    final ms = 420 + index * 70;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: Duration(milliseconds: ms),
      curve: Interval((index * 70) / ms, 1, curve: Curves.easeOutCubic),
      builder: (_, k, c) => Opacity(opacity: k, child: Transform.translate(offset: Offset(0, 14 * (1 - k)), child: c)),
      child: child,
    );
  }
}

/// "▲ 12% vs yesterday" for a figure's line
String deltaText(double now, double before, String vs) {
  final d = deltaPercent(now, before);
  return d == null ? '' : ' · ${d >= 0 ? '▲ +' : '▼ −'}${d.abs().toStringAsFixed(0)}% $vs';
}

/// Stock health: a gauge that fills, the biggest problem in words, what drives it and the stock figures
class HealthCard extends StatelessWidget {
  const HealthCard({super.key, required this.health, required this.rows});
  final StockHealth health;
  /// (label, value, hint, route)
  final List<(String, String, String, String)> rows;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final cs = t.colorScheme;
    final tone = health.score >= 80 ? context.tones.ok : health.score >= 60 ? context.tones.warn : cs.error;
    return Card(
      key: const Key('stock-health'),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Stock health', style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Wrap(spacing: 14, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: health.score / 100),
              duration: MediaQuery.of(context).disableAnimations ? Duration.zero : const Duration(milliseconds: 1100),
              curve: Curves.easeOutCubic,
              builder: (_, k, _) => SizedBox(
                width: 124,
                height: 72,
                child: CustomPaint(
                  painter: _GaugePainter(k, tone, cs.onSurface.withValues(alpha: .09)),
                  child: Align(alignment: const Alignment(0, .75), child: Text('${(k * 100).round()}%', key: const Key('health-score'), style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))),
                ),
              ),
            ),
            ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 160, maxWidth: 360),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                Text(health.title, style: t.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700, color: health.score < 60 ? cs.error : null)),
                const SizedBox(height: 2),
                Text(health.text, style: t.textTheme.bodySmall?.copyWith(color: cs.onSurfaceVariant)),
              ]),
            ),
          ]),
          if (health.drivers.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 6, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text('Driven by', style: t.textTheme.bodySmall?.copyWith(color: cs.onSurfaceVariant)),
              for (final d in health.drivers)
                ActionChip(
                  label: Text(d.label),
                  labelStyle: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: d.danger ? cs.error : context.tones.warn),
                  backgroundColor: (d.danger ? cs.error : context.tones.warn).withValues(alpha: .12),
                  side: BorderSide.none,
                  onPressed: () => context.go(d.to),
                ),
            ]),
          ],
          const SizedBox(height: 6),
          for (final (i, (label, value, hint, route)) in rows.indexed) ...[
            if (i > 0) const Divider(height: 1),
            InkWell(
              key: Key('alert-$label'),
              onTap: () => context.go(route),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(label, style: t.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                    Text(hint, style: t.textTheme.bodySmall?.copyWith(color: cs.onSurfaceVariant)),
                  ])),
                  Text(value, style: t.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800)),
                ]),
              ),
            ),
          ],
        ]),
      ),
    );
  }
}

class _GaugePainter extends CustomPainter {
  _GaugePainter(this.k, this.color, this.track);
  final double k;
  final Color color, track;
  @override
  void paint(Canvas c, Size s) {
    final r = Rect.fromCircle(center: Offset(s.width / 2, s.height - 6), radius: s.width / 2 - 8);
    final p = Paint()..style = PaintingStyle.stroke..strokeWidth = 11..strokeCap = StrokeCap.round;
    c.drawArc(r, math.pi, math.pi, false, p..color = track);
    if (k > 0) c.drawArc(r, math.pi, math.pi * k, false, p..color = color);
  }

  @override
  bool shouldRepaint(_GaugePainter o) => o.k != k || o.color != color;
}

/// The top medicines of the period, with a bar each and View all
class TopMedicinesCard extends StatelessWidget {
  const TopMedicinesCard({super.key, required this.top, required this.words, required this.by, required this.onBy, required this.money, required this.canProfit, this.onAll, this.onOne});
  final List<TopSeller> top;
  final String words, by;
  final ValueChanged<String> onBy;
  final String Function(num) money;
  final bool canProfit;
  final VoidCallback? onAll;
  /// a medicine pressed: its sales lines
  final ValueChanged<String>? onOne;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    double v(TopSeller x) => switch (by) { 'qty' => x.qty, 'profit' => x.profit, _ => x.amount };
    final mx = top.isEmpty ? 1.0 : top.map(v).fold<double>(1, math.max);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, alignment: WrapAlignment.spaceBetween, children: [
            Text('Top 10 medicines · $words', style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
            SegmentedButton<String>(
              showSelectedIcon: false,
              segments: [
                const ButtonSegment(value: 'amount', label: Text('Amount')),
                const ButtonSegment(value: 'qty', label: Text('Quantity')),
                if (canProfit) const ButtonSegment(value: 'profit', label: Text('Profit')),
              ],
              selected: {by},
              onSelectionChanged: (s) => onBy(s.first),
            ),
          ]),
          const SizedBox(height: 6),
          if (top.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 16), child: Text('No sales $words yet', style: t.textTheme.bodySmall)),
          for (final (i, x) in top.indexed)
            InkWell(
              onTap: onOne == null ? null : () => onOne!(x.name),
              child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                SizedBox(width: 22, child: Text('${i + 1}', style: t.textTheme.bodySmall)),
                Expanded(flex: 5, child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
                  Text(x.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text('${formatQty(x.qty)} sold${canProfit && x.amount > 0 ? ' · profit ${money(x.profit)} (${(x.profit / x.amount * 100).round()}%)' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: t.textTheme.bodySmall),
                ])),
                const SizedBox(width: 8),
                Expanded(flex: 3, child: TweenAnimationBuilder<double>(
                  tween: Tween(begin: 0, end: (v(x) / mx).clamp(0, 1).toDouble()),
                  duration: const Duration(milliseconds: 700),
                  curve: Curves.easeOutCubic,
                  builder: (_, k, _) => LinearProgressIndicator(value: k, minHeight: 7, borderRadius: BorderRadius.circular(9)),
                )),
                const SizedBox(width: 10),
                Text(by == 'qty' ? formatQty(x.qty) : money(v(x)), style: const TextStyle(fontWeight: FontWeight.w700)),
              ])),
            ),
          if (onAll != null) Align(alignment: Alignment.centerRight, child: TextButton.icon(onPressed: onAll, iconAlignment: IconAlignment.end, icon: const Icon(Icons.arrow_forward, size: 16), label: const Text('View all'))),
        ]),
      ),
    );
  }
}

/// Choose cards: show or hide each card and move it up or down (this device)
Future<void> showEditWidgets(BuildContext context, DashLayout layout, ValueChanged<String> save, {bool money = true}) => showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => StatefulBuilder(builder: (context, set) {
        final l = layout;
        void keep(String v) {
          save(v);
          set(() => layout = DashLayout.parse(v, money: money));
        }

        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('Choose cards', style: Theme.of(context).textTheme.titleLarge),
              const Text('Choose the cards on your dashboard and their order. Only this device changes.'),
              const SizedBox(height: 8),
              Flexible(
                child: ReorderableListView(
                  key: const Key('edit-widgets'),
                  shrinkWrap: true,
                  buildDefaultDragHandles: true,
                  onReorderItem: (a, b) {
                    final o = [...l.order];
                    final x = o.removeAt(a);
                    o.insert(b, x);
                    keep(l.encode(order: o));
                  },
                  children: [
                    for (final id in l.order)
                      SwitchListTile(
                        key: ValueKey('w-$id'),
                        dense: true,
                        title: Text(dashWidgets.firstWhere((w) => w.$1 == id).$2),
                        value: l.shown.contains(id),
                        onChanged: (v) {
                          final s = {...l.shown};
                          v ? s.add(id) : s.remove(id);
                          keep(l.encode(shown: s));
                        },
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              Row(children: [
                TextButton(key: const Key('edit-widgets-reset'), onPressed: () {
                  save(jsonEncode({'period': l.period}));
                  Navigator.pop(context);
                }, child: const Text('Back to the standard dashboard')),
                const Spacer(),
                FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Done')),
              ]),
            ]),
          ),
        );
      }),
    );

/// A dashboard card that can be moved (drag its grip onto another card), resized (drag its right edge on a wide
/// screen; it snaps to the 12-column grid) and has a menu (right-click or a long press): src/pages/Dashboard.jsx DashGrid.
class DashCard extends StatefulWidget {
  const DashCard({super.key, required this.id, required this.name, required this.span, required this.width, required this.colWidth, required this.child,
      required this.onMove, required this.onStep, required this.onSize, required this.onHide, required this.onEdit, this.first = false, this.last = false});
  final String id, name;
  final int span;
  final double Function(int span) width;
  /// one column's width with its gap; 0 when the screen is too narrow to resize
  final double colWidth;
  final Widget child;
  final void Function(String id, String? before) onMove;
  final void Function(int d) onStep;
  final void Function(int span) onSize;
  final VoidCallback onHide, onEdit;
  final bool first, last;
  @override
  State<DashCard> createState() => _DashCardState();
}

class _DashCardState extends State<DashCard> {
  double? _live; // the width while the edge is dragged
  static const _sizes = [(4, 'Small (a third)'), (6, 'Half'), (8, 'Large (two thirds)'), (12, 'Full width')];

  int get _liveSpan => _live == null ? widget.span : (_live! / widget.colWidth).round().clamp(3, 12);

  Future<void> _menu(Offset at) async {
    final size = MediaQuery.sizeOf(context);
    final pick = await showMenu<VoidCallback>(
      context: context,
      position: RelativeRect.fromLTRB(at.dx, at.dy, size.width - at.dx, size.height - at.dy),
      items: [
        for (final (sp, label) in _sizes) PopupMenuItem(key: ValueKey('size-$sp'), value: () => widget.onSize(sp), child: Text('${widget.span == sp ? '✓ ' : ''}$label')),
        const PopupMenuDivider(),
        PopupMenuItem(enabled: !widget.first, value: () => widget.onStep(-1), child: const Text('Move earlier')),
        PopupMenuItem(enabled: !widget.last, value: () => widget.onStep(1), child: const Text('Move later')),
        PopupMenuItem(value: widget.onHide, child: Text('Hide ${widget.name}')),
        const PopupMenuDivider(),
        PopupMenuItem(value: widget.onEdit, child: const Text('Choose cards…')),
      ],
    );
    pick?.call();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final w = _live ?? widget.width(widget.span);
    return SizedBox(
      width: w,
      child: DragTarget<String>(
        onWillAcceptWithDetails: (d) => d.data != widget.id,
        onAcceptWithDetails: (d) => widget.onMove(d.data, widget.id),
        builder: (context, candidates, _) => GestureDetector(
          onSecondaryTapUp: (d) => _menu(d.globalPosition),
          onLongPressStart: (d) => _menu(d.globalPosition),
          child: Stack(clipBehavior: Clip.none, children: [
            DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                border: candidates.isNotEmpty ? Border(left: BorderSide(color: t.colorScheme.primary, width: 4)) : null,
              ),
              child: widget.child,
            ),
            Positioned(
              // in the middle of the top edge, clear of the card's title
              top: 0,
              left: 0,
              right: 0,
              child: Align(alignment: Alignment.topCenter, child: Draggable<String>(
                data: widget.id,
                feedback: Material(
                  elevation: 8,
                  borderRadius: BorderRadius.circular(12),
                  child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), child: Text(widget.name, style: t.textTheme.titleSmall)),
                ),
                child: Tooltip(
                  message: 'Drag to move ${widget.name}',
                  child: Container(
                    key: ValueKey('grip-${widget.id}'),
                    // a thin bar on the card's edge, above its name (1.61); the finger has more room than is drawn
                    width: 56,
                    height: 24,
                    alignment: Alignment.topCenter,
                    color: Colors.transparent,
                    child: Container(key: const Key('grip-bar'), width: 32, height: 8, decoration: BoxDecoration(color: t.colorScheme.onSurfaceVariant, borderRadius: BorderRadius.circular(4), border: Border.all(color: t.colorScheme.surface, width: 2))),
                  ),
                ),
              )),
            ),
            if (widget.colWidth > 0)
              Positioned(
                top: 12,
                bottom: 12,
                right: 0, // inside the card: Flutter only finds touches within a widget's own box
                child: MouseRegion(
                  cursor: SystemMouseCursors.resizeLeftRight,
                  child: GestureDetector(
                    key: ValueKey('resize-${widget.id}'),
                    behavior: HitTestBehavior.opaque,
                    onHorizontalDragUpdate: (d) => setState(() => _live = ((_live ?? widget.width(widget.span)) + d.delta.dx).clamp(widget.colWidth * 3, widget.colWidth * 12)),
                    onHorizontalDragEnd: (_) {
                      final sp = _liveSpan;
                      setState(() => _live = null);
                      widget.onSize(sp);
                    },
                    child: SizedBox(width: 14, child: Center(child: Container(width: 4, height: 36, decoration: BoxDecoration(color: t.colorScheme.primary.withValues(alpha: .6), borderRadius: BorderRadius.circular(4))))),
                  ),
                ),
              ),
            if (_live != null)
              Positioned(top: 8, right: 16, child: Chip(label: Text('$_liveSpan of 12'), visualDensity: VisualDensity.compact)),
          ]),
        ),
      ),
    );
  }
}
