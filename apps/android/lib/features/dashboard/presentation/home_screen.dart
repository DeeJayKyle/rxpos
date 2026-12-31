// The dashboard as a home screen (src/components/HomeScreen.tsx; This device → Extras → Home screen): its cards as
// widgets in three sizes, small ones made for it (clock, today's sales, low stock, expiring) and a dock of pages on
// wide screens. Hold a widget, or press Edit home screen, to arrange them. Kept on this device.
import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart';

import '../../../core/presentation/app_dialog.dart';
import '../domain/home_layout.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.catalogue, required this.layout, required this.card, required this.onSave});
  final List<HomeWidget> catalogue;
  final HomeLayout layout;

  /// the widget's content, or null when it has nothing to show now
  final Widget? Function(String id) card;
  final void Function(Map<String, Object?> home) onSave;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with SingleTickerProviderStateMixin {
  bool _editing = false;
  late final _wiggle = AnimationController(vsync: this, duration: const Duration(milliseconds: 320));

  @override
  void dispose() {
    _wiggle.dispose();
    super.dispose();
  }

  void _edit(bool on) {
    if (on) HapticFeedback.mediumImpact();
    setState(() => _editing = on);
    on && !MediaQuery.of(context).disableAnimations ? _wiggle.repeat(reverse: true) : _wiggle.reset();
  }

  void _save({List<String>? order, Map<String, String>? sizes}) =>
      widget.onSave({'order': order ?? widget.layout.order, 'sizes': sizes ?? widget.layout.sizes});

  Future<void> _add(List<HomeWidget> hidden) async {
    final id = await showAppDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(title: const Text('Add a widget'), children: [
        for (final w in hidden) ListTile(key: Key('add-${w.$1}'), leading: const Icon(Icons.add), title: Text(w.$2), onTap: () => Navigator.of(context).pop(w.$1)),
        Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 0), child: Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')))),
      ]),
    );
    if (id != null) _save(order: [...widget.layout.order, id]);
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), cs = t.colorScheme, lay = widget.layout;
    final names = {for (final w in widget.catalogue) w.$1: w.$2}, small = {for (final (id, _) in smallWidgets) id};
    final hidden = [for (final w in widget.catalogue) if (!lay.order.contains(w.$1)) w];
    final cards = {for (final id in lay.order) id: widget.card(id)};
    final still = MediaQuery.of(context).disableAnimations;

    return LayoutBuilder(builder: (context, box) {
      const gap = 14.0;
      // twelve columns on a wide screen; else a small widget is half the width and the others all of it. A chart or a
      // list never gets narrower than 260: on a phone it is always the whole width.
      final wide = box.maxWidth >= 1100, half = (box.maxWidth - gap) / 2 >= 260;
      bool fixed(String id) => !wide && !half && !small.contains(id);
      int span(String id) => fixed(id) ? 12 : wide ? const {'s': 3, 'm': 6, 'l': 12}[lay.sizes[id]]! : lay.sizes[id] == 's' ? 6 : 12;
      double width(int n) => (box.maxWidth + gap) * n / 12 - gap;

      Widget tool(IconData icon, String label, VoidCallback? onTap, {Color? color, Color? on, Key? key, String? text}) => Semantics(
            button: true,
            label: label,
            enabled: onTap != null,
            excludeSemantics: true,
            child: Tooltip(
              message: label,
              child: Material(
                color: color ?? cs.surface,
                shape: StadiumBorder(side: BorderSide(color: cs.outlineVariant)),
                child: InkWell(
                  key: key,
                  customBorder: const StadiumBorder(),
                  onTap: onTap,
                  child: Container(
                    constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    child: Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(icon, size: 18, color: onTap == null ? cs.onSurface.withValues(alpha: .35) : on ?? cs.onSurface),
                      if (text != null) Text(text, style: t.textTheme.labelMedium),
                    ]),
                  ),
                ),
              ),
            ),
          );

      Widget slot(String id) {
        final i = lay.order.indexOf(id), name = names[id]!;
        final body = cards[id] ?? Card(margin: EdgeInsets.zero, child: Container(constraints: const BoxConstraints(minHeight: 100), alignment: Alignment.center, padding: const EdgeInsets.all(12), child: Text('$name: nothing to show now', textAlign: TextAlign.center, style: t.textTheme.bodySmall)));
        if (!_editing) return GestureDetector(key: ValueKey('home-$id'), behavior: HitTestBehavior.opaque, onLongPress: () => _edit(true), child: body);
        final shown = IgnorePointer(child: still
            ? DecoratedBox(position: DecorationPosition.foreground, decoration: BoxDecoration(border: Border.all(color: cs.outline, width: 2), borderRadius: BorderRadius.circular(12)), child: body)
            : AnimatedBuilder(animation: _wiggle, builder: (_, c) => Transform.rotate(angle: (i.isEven ? 1 : -1) * (_wiggle.value - .5) * math.pi / 180 * (span(id) == 12 ? .4 : 1.2), child: c), child: body));
        return DragTarget<String>(
          key: ValueKey('home-$id'),
          onWillAcceptWithDetails: (d) => d.data != id,
          onAcceptWithDetails: (d) => _save(order: lay.dropOn(d.data, id)),
          builder: (context, over, _) => LongPressDraggable<String>(
            data: id,
            delay: const Duration(milliseconds: 200),
            feedback: Material(elevation: 6, borderRadius: BorderRadius.circular(14), child: Padding(padding: const EdgeInsets.all(14), child: Text(name, style: t.textTheme.titleSmall))),
            childWhenDragging: Opacity(opacity: .35, child: shown),
            child: DecoratedBox(
              decoration: BoxDecoration(color: over.isEmpty ? null : cs.primary.withValues(alpha: .18), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Wrap(spacing: 4, runSpacing: 4, children: [
                    tool(Icons.remove, 'Remove $name', () => _save(order: [...lay.order]..remove(id)), color: cs.error, on: cs.onError, key: Key('remove-$id')),
                    tool(Icons.chevron_left, 'Move $name earlier', i == 0 ? null : () => _save(order: lay.step(id, -1)), key: Key('earlier-$id')),
                    if (!fixed(id)) tool(Icons.aspect_ratio, '$name: ${homeSizeNames[lay.sizes[id]]}. Change the size', () => _save(sizes: lay.next(id)), key: Key('size-$id'), text: ' ${lay.sizes[id]!.toUpperCase()}'),
                    tool(Icons.chevron_right, 'Move $name later', i == lay.order.length - 1 ? null : () => _save(order: lay.step(id, 1)), key: Key('later-$id')),
                  ]),
                ),
                shown,
              ]),
            ),
          ),
        );
      }

      final ids = [for (final id in lay.order) if (_editing || cards[id] != null) id];
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          if (_editing) TextButton.icon(key: const Key('add-widget'), onPressed: hidden.isEmpty ? null : () => _add(hidden), icon: const Icon(Icons.add, size: 18), label: const Text('Add a widget')),
          const Spacer(),
          _editing
              ? FilledButton.icon(key: const Key('home-done'), onPressed: () => _edit(false), icon: const Icon(Icons.check, size: 18), label: const Text('Done'))
              : TextButton(key: const Key('edit-home'), onPressed: () => _edit(true), child: const Text('Edit home screen')),
        ]),
        const SizedBox(height: 6),
        for (final row in denseRows(ids, span, 12))
          Padding(
            padding: const EdgeInsets.only(bottom: gap),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              for (final (k, id) in row.indexed) ...[if (k > 0) const SizedBox(width: gap), SizedBox(width: width(span(id)), child: slot(id))],
            ]),
          ),
      ]);
    });
  }
}

/// A small widget: a label, a big figure and what it means
class FigureWidget extends StatelessWidget {
  const FigureWidget({super.key, required this.label, required this.value, this.sub = '', this.full, this.icon, this.color, this.onTap});
  final String label, value, sub;

  /// the whole amount, when [value] is said short
  final String? full;
  final IconData? icon;
  final Color? color;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), soft = t.colorScheme.onSurfaceVariant;
    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: BoxConstraints(minHeight: MediaQuery.textScalerOf(context).scale(132)),
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            Row(children: [
              if (icon != null) Padding(padding: const EdgeInsets.only(right: 6), child: Icon(icon, size: 16, color: soft)),
              Expanded(child: Text(label, style: t.textTheme.labelLarge?.copyWith(color: soft))),
            ]),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(value, maxLines: 1, semanticsLabel: full, style: t.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, color: color, fontFeatures: const [FontFeature.tabularFigures()]))),
            ),
            if (sub.isNotEmpty) Text(sub, style: t.textTheme.bodySmall),
          ]),
        ),
      ),
    );
  }
}

/// The time and the date, live
class ClockWidget extends StatefulWidget {
  const ClockWidget({super.key});
  @override
  State<ClockWidget> createState() => _ClockWidgetState();
}

class _ClockWidgetState extends State<ClockWidget> {
  late final Timer _t;
  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 15), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _t.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    return FigureWidget(label: DateFormat('EEEE').format(now), value: '${'${now.hour}'.padLeft(2, '0')}:${'${now.minute}'.padLeft(2, '0')}', sub: DateFormat('d MMMM').format(now));
  }
}

/// The dock: the main pages this person may open, floating at the bottom of a wide screen
class HomeDock extends StatelessWidget {
  const HomeDock({super.key, required this.pages});
  final List<(String, String, IconData)> pages;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), cs = t.colorScheme;
    return Semantics(
      container: true,
      label: 'Dock',
      child: Material(
        key: const Key('home-dock'),
        elevation: 6,
        color: cs.surface,
        borderRadius: BorderRadius.circular(24),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            for (final (to, label, icon) in pages)
              InkWell(
                key: Key('dock-$to'),
                borderRadius: BorderRadius.circular(16),
                onTap: () => context.go(to),
                child: Container(
                  constraints: const BoxConstraints(minWidth: 72, minHeight: 56),
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, children: [Icon(icon, color: cs.tertiary), const SizedBox(height: 2), Text(label, style: t.textTheme.labelMedium)]),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}
