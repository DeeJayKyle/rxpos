// One Medicines page with three views (src/components/MedicineViews.tsx): what is in stock, the medicines' details, and
// prices edited in bulk. Each keeps its own address; what is typed in the search goes along to the next view.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/entities/product.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/theme/line_colors.dart';
import '../../auth/application/session_controller.dart';

const _views = [
  ('/inventory', 'Stock', Icons.inventory_2_outlined, ['inventory.view']),
  ('/medicines', 'Details', Icons.medication_outlined, ['inventory.view']),
  ('/quick-edit', 'Edit prices', Icons.edit_note, ['medicines.manage', 'prices.edit', 'costs.edit']),
];

class MedicineViews extends ConsumerWidget {
  const MedicineViews({super.key, required this.here, this.q = '', this.unsaved = 0});
  final String here, q;
  /// changes that leaving would lose
  final int unsaved;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final mine = [for (final v in _views) if (v.$4.any(can.contains)) v];
    if (mine.length < 2) return const SizedBox.shrink();
    return Align(
      alignment: Alignment.centerLeft,
      child: SegmentedButton<String>(
        key: const Key('medicine-views'),
        showSelectedIcon: false,
        segments: [
          for (final (to, label, icon, _) in mine) ButtonSegment(value: to, icon: MediaQuery.sizeOf(context).width < 600 ? null : Icon(icon, size: 16), label: Text(label, maxLines: 1)),
        ],
        selected: {here},
        onSelectionChanged: (v) async {
          if (unsaved > 0 &&
              !await confirmAction(context, 'Leave $unsaved unsaved change${unsaved == 1 ? '' : 's'}?', 'What you typed here is not saved yet. Save it first, or leave without it.', 'Leave without saving',
                  danger: true, no: 'Stay')) {
            return;
          }
          if (context.mounted) context.go(Uri(path: v.first, queryParameters: q.trim().isEmpty ? null : {'q': q.trim()}).toString());
        },
      ),
    );
  }
}

/// The page's less-used buttons: beside the others on a wide screen, behind one button on a phone.
class PhoneTools extends StatelessWidget {
  const PhoneTools({super.key, required this.open, required this.onToggle});
  final bool open;
  final VoidCallback onToggle;
  @override
  Widget build(BuildContext context) => IconButton.outlined(
      key: const Key('more-tools'), tooltip: open ? 'Hide the tools' : 'More tools', isSelected: open, onPressed: onToggle, icon: Icon(open ? Icons.expand_less : Icons.more_horiz));
}

/// A quantity in stock, coloured by its state; never by colour alone (the tag beside the name says it in words).
class StockPill extends StatelessWidget {
  const StockPill(this.text, {super.key, required this.stock, required this.reorder});
  final String text;
  final double stock, reorder;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme, c = stock <= 0 ? cs.error : stock <= reorder ? context.tones.warn : context.tones.ok;
    return Tooltip(
      message: stock <= 0 ? 'Out of stock' : '${stock <= reorder ? 'Low: at or below' : 'Above'} the alert level of ${reorder == reorder.roundToDouble() ? reorder.round() : reorder}',
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        decoration: BoxDecoration(color: tint(c, cs.surface, 16), borderRadius: BorderRadius.circular(99)),
        child: Text(text, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5, color: c)),
      ),
    );
  }
}

/// The heading a list is sorted by, kept on this device: '' for the list's own order.
({String by, bool down}) sortOf(WidgetRef ref, String list) {
  final v = (ref.watch(deviceValueProvider('sort:$list')).value ?? '').split('|');
  return (by: v.first, down: v.length > 1 && v[1] == 'desc');
}

/// A tap on a heading: up, then down, then the list's own order again.
void sortBy(WidgetRef ref, String list, String by) {
  final now = (ref.read(deviceValueProvider('sort:$list')).value ?? '').split('|');
  ref.read(deviceValueProvider('sort:$list').notifier).set(now.first != by ? by : now.length > 1 ? null : '$by|desc');
}

/// [rows] by the figure or word [key] gives; equal ones keep their order.
List<Product> sortedBy(List<Product> rows, Comparable<Object?> Function(Product p) key, {bool down = false}) {
  final keyed = [for (final (i, p) in rows.indexed) (key(p), i, p)]
    ..sort((a, b) {
      final c = Comparable.compare(a.$1, b.$1);
      return c != 0 ? (down ? -c : c) : a.$2.compareTo(b.$2);
    });
  return [for (final k in keyed) k.$3];
}

/// Rx, Chronic, CD and what needs a look
class MedTag extends StatelessWidget {
  const MedTag(this.text, {super.key, this.warn = false});
  final String text;
  final bool warn;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
        decoration: BoxDecoration(color: warn ? context.tones.warnSoft : Theme.of(context).colorScheme.secondaryContainer, borderRadius: BorderRadius.circular(6)),
        child: Text(text, style: TextStyle(fontSize: 11, color: warn ? context.tones.warn : null)),
      );
}

/// 10,011
String countText(int n) => groupDigits('$n');

/// An amount in a table: one line, smaller when its column is narrow
class MoneyCell extends StatelessWidget {
  const MoneyCell(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: Text(text, maxLines: 1));
}
