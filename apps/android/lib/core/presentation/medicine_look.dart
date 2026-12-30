// How a medicine's price and stock are drawn in the app's look (look.dart), shared by the till, Medicines and the lists.
import 'package:material_ui/material_ui.dart';

import '../entities/product.dart';
import '../rules/drug_class.dart';
import '../rules/money.dart';
import '../theme/look.dart';
import '../theme/themes.dart';

/// A price as the look draws it: on a shelf-edge label, or plain in the text colour.
class PriceLabel extends StatelessWidget {
  const PriceLabel(this.text, {super.key, this.size = 16});
  final String text;
  final double size;
  @override
  Widget build(BuildContext context) {
    final look = lookOf(context), t = Theme.of(context);
    final style = TextStyle(fontSize: size, height: 1.15, fontWeight: FontWeight.w800, color: look.label == null ? t.colorScheme.onSurface : look.onLabel, fontFeatures: const [FontFeature.tabularFigures()]);
    if (look.label == null) return FittedBox(fit: BoxFit.scaleDown, child: Text(text, maxLines: 1, softWrap: false, style: style));
    return FittedBox(fit: BoxFit.scaleDown, child: Container(
      padding: EdgeInsets.symmetric(horizontal: size * .45, vertical: size * .16),
      decoration: BoxDecoration(color: look.label, borderRadius: BorderRadius.circular(3)),
      child: Text(text, maxLines: 1, softWrap: false, style: style),
    ));
  }
}

/// How many of the strip's ten pockets are full: the reorder level is three (10 when the medicine has none).
int fullPockets(double stock, double reorder) => stock <= 0 ? 0 : (stock / (reorder > 0 ? reorder : 10) * 3).ceil().clamp(1, 10);

/// The stock as a blister strip of ten pockets. The number is always written beside it.
class BlisterStrip extends StatelessWidget {
  const BlisterStrip({super.key, required this.stock, required this.reorder, this.size = 10});
  final double stock, reorder, size;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme, full = fullPockets(stock, reorder);
    final c = full <= 3 ? context.tones.warn : cs.primary;
    return ExcludeSemantics(
      child: FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          for (var i = 0; i < 10; i++)
            Container(
              width: size * 1.35, height: size, margin: EdgeInsets.only(right: size * .3),
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(size), color: i < full ? c : Colors.transparent, border: Border.all(color: i < full ? c : cs.outline, width: 1.2)),
            ),
        ]),
      ),
    );
  }
}

/// The solid colour of a therapeutic area's block, deep enough for white words on it.
Color areaBlock(String area, {required bool dark}) {
  final c = readable((areaColors[area] ?? areaColors['Other']!).toARGB32(), const [0xFFFFFFFF], 0xFF000000, 5);
  return Color(dark ? mix(c, 0xFF000000, .18) : c);
}

/// A medicine in the Medicines list on a phone, in the app's look: its price and stock at the right, everything else at
/// the left, and its therapeutic area's colour down the side in the block look.
class MedicineRow extends StatelessWidget {
  const MedicineRow({super.key, required this.product, required this.stock, required this.low, required this.price, required this.costs, required this.about, this.tags = const [], this.actions = const [], this.tick, this.onTap});
  final Product product;
  final double stock;
  final bool low;
  final String price, costs;
  final List<String> about;
  final List<Widget> tags, actions;
  final Widget? tick;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), look = lookOf(context), p = product;
    final small = t.textTheme.bodySmall;
    final number = Text('${formatQty(stock)} in stock', style: t.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: stock <= 0 ? t.colorScheme.error : low ? context.tones.warn : null));
    final row = Padding(
      padding: EdgeInsets.fromLTRB(tick == null ? 14 : 4, 10, 12, 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ?tick,
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text(p.name, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, height: 1.2)), ...tags,
            ])),
            const SizedBox(width: 10),
            PriceLabel(price),
          ]),
          const SizedBox(height: 2),
          for (final x in about.where((x) => x.isNotEmpty)) Text(x, style: small),
          Text(costs, style: small),
          Row(children: [
            Expanded(child: look.medicine == MedicineStyle.blister
                ? Row(children: [number, const SizedBox(width: 8), Flexible(child: BlisterStrip(stock: stock, reorder: p.reorder, size: 8))])
                : number),
            ...actions,
          ]),
        ])),
      ]),
    );
    final area = drugClassOf(p).area;
    return InkWell(
      onTap: onTap,
      child: look.medicine == MedicineStyle.block
          ? IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Tooltip(message: area, child: Container(width: 14, color: areaBlock(area, dark: t.brightness == Brightness.dark))),
              Expanded(child: row),
            ]))
          : row,
    );
  }
}
