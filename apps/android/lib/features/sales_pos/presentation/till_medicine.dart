// A medicine on the till in the app's look (look.dart): a row with a shelf-edge price label, a rounded tile with a blister
// strip, or a block in the colour of its therapeutic area. The same facts in each: name, what it is, shelf, expiry of the
// batch sold first, stock, price, Rx and controlled marks, and the star.
import '../../../core/rules/pro_look.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/presentation/form_kit.dart';
import '../../../core/presentation/medicine_look.dart';
import '../../../core/entities/product.dart';
import '../../../core/rules/drug_class.dart';
import '../../../core/rules/money.dart';
import '../../../core/theme/look.dart';
import '../../../core/theme/themes.dart';
import '../../../widgets/fefo_batch_badge.dart';
import '../../inventory/presentation/branch_stock.dart' show BranchStockButton;

class TillMedicine extends StatelessWidget {
  const TillMedicine({super.key, required this.product, required this.style, required this.stock, required this.low, required this.expiry, required this.warnDays, required this.price,
      required this.favourite, required this.onPick, this.onStar, this.notes = '', this.active = false});
  /// what a pack holds and costs, and an approved near-expiry offer
  final String notes;
  /// chosen with the arrow keys: Enter adds it
  final bool active;
  final Product product;
  final MedicineStyle style;
  final double stock;
  final bool low, favourite;
  final String expiry, price;
  final int warnDays;
  final VoidCallback onPick;
  final VoidCallback? onStar;

  @override
  Widget build(BuildContext context) {
    final p = product, t = Theme.of(context), tk = tokensOf(context), out = stock <= 0;
    final block = style == MedicineStyle.block;
    final area = drugClassOf(p).area;
    final fill = block ? areaBlock(area, dark: t.brightness == Brightness.dark) : null;
    final ink = block ? Colors.white : t.colorScheme.onSurface;
    final name = Text(p.name, maxLines: style == MedicineStyle.shelf ? 2 : 3, overflow: TextOverflow.ellipsis,
        style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, height: 1.15, color: ink));
    final star = IconButton(
      key: Key('star-${p.id}'),
      tooltip: favourite ? 'Remove ${p.name} from favourites' : 'Add ${p.name} to favourites',
      onPressed: onStar,
      constraints: const BoxConstraints.tightFor(width: 48, height: 48),
      padding: EdgeInsets.zero,
      icon: Icon(favourite ? Icons.star : Icons.star_border, size: 20, color: block ? Colors.white : favourite ? context.tones.warn : t.colorScheme.onSurfaceVariant),
    );
    final thumb = MedThumb(key: ValueKey('thumb-${p.id}'), name: p.name, photo: '${p.raw['photo'] ?? ''}');
    final about = Text.rich(
      TextSpan(children: [
        if (formColour(p.form) case final int c)
          WidgetSpan(alignment: PlaceholderAlignment.middle, child: Container(key: Key('form-dot-${p.id}'), width: 8, height: 8, margin: const EdgeInsets.only(right: 5), decoration: BoxDecoration(color: Color(c), shape: BoxShape.circle))),
        if (shelfLabel(p).isNotEmpty) TextSpan(text: '${shelfLabel(p)}  ', style: TextStyle(color: block ? Colors.white : t.colorScheme.tertiary, fontWeight: FontWeight.w700)),
        TextSpan(text: [p.generic, p.form, notes].where((x) => x.isNotEmpty).join(', ')),
      ]),
      maxLines: 1, overflow: TextOverflow.ellipsis, style: t.textTheme.bodySmall?.copyWith(color: block ? Colors.white : null));
    final left = Container(
      key: Key('stock-pill-${p.id}'),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(tk.chipRadius),
        color: out ? (block ? Colors.white : context.tones.blockSoft) : Colors.transparent,
        border: out ? Border.all(color: context.tones.block) : null,
      ),
      child: Text(out ? 'Out of stock' : '${formatQty(stock)} left', maxLines: 1,
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: out ? (block ? const Color(0xFFA11212) : context.tones.block) : block ? Colors.white : low ? context.tones.warn : t.colorScheme.onSurfaceVariant)),
    );
    final mark = p.controlled ? 'CD, NDA' : p.rx ? (style == MedicineStyle.shelf ? 'Rx' : 'Rx only') : '';
    final tag = mark.isEmpty ? null : Text(mark, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: block ? Colors.white : p.controlled ? context.tones.danger : t.colorScheme.onSurfaceVariant));
    final badge = expiry.isEmpty ? null : FefoBatchBadge(expiry: expiry, warnDays: warnDays);
    // on a block: the badge on the panel colour, so its green, amber or red still reads
    final exp = badge == null || !block ? badge : DecoratedBox(decoration: ShapeDecoration(color: t.colorScheme.surface, shape: const StadiumBorder()), child: badge);
    final branches = out ? BranchStockButton(product: p, label: false) : null;

    final body = switch (style) {
      MedicineStyle.shelf => LayoutBuilder(builder: (context, c) {
          // an initial beside the name only where there is room; a photo always
          final face = c.maxWidth > 300 || '${p.raw['photo'] ?? ''}'.isNotEmpty;
          Widget fit(Widget x, double share) => ConstrainedBox(constraints: BoxConstraints(maxWidth: c.maxWidth * share), child: FittedBox(fit: BoxFit.scaleDown, child: x));
          final marks = [if (exp != null) ...[exp, const SizedBox(width: 6)], if (tag != null) ...[tag, const SizedBox(width: 6)]];
          return Row(children: [
            if (face) Padding(padding: const EdgeInsets.only(right: 10), child: thumb),
            Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Flexible(child: name),
              const SizedBox(height: 3),
              Row(children: [Flexible(flex: 0, child: fit(Row(mainAxisSize: MainAxisSize.min, children: marks), .36)), Expanded(child: about)]),
            ])),
            if (branches != null) fit(branches, .2),
            const SizedBox(width: 6),
            fit(Column(crossAxisAlignment: CrossAxisAlignment.end, children: [PriceLabel(price), const SizedBox(height: 3), left]), .4),
          ]);
        }),
      _ => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Padding(padding: const EdgeInsets.only(right: 30), child: name)),
          about,
          const SizedBox(height: 6),
          if (style == MedicineStyle.blister) ...[
            BlisterStrip(stock: stock, reorder: p.reorder),
            const SizedBox(height: 4),
          ],
          SizedBox(width: double.infinity, child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, spacing: 4, children: [left, ?branches, ?exp])),
          const SizedBox(height: 4),
          SizedBox(width: double.infinity, child: Wrap(alignment: WrapAlignment.spaceBetween, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(price, maxLines: 1, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: ink, fontFeatures: const [FontFeature.tabularFigures()])),
            ?tag,
          ])),
        ]),
    };
    final starRight = style != MedicineStyle.shelf;
    return Card(
      margin: EdgeInsets.zero,
      color: fill,
      shape: active ? RoundedRectangleBorder(borderRadius: BorderRadius.circular(tk.radius), side: BorderSide(color: t.colorScheme.primary, width: 2.5)) : null,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onPick, // out of stock: the till offers one with the same ingredient, or notes that it was asked for
        child: starRight
            ? Stack(children: [
                Positioned.fill(child: Padding(padding: EdgeInsets.fromLTRB(tk.cardPadding, tk.cardPadding, tk.cardPadding, tk.cardPadding), child: body)),
                Positioned(top: 0, right: 0, child: star),
              ])
            : Row(children: [Expanded(child: Padding(padding: const EdgeInsets.only(left: 10), child: body)), star]),
      ),
    );
  }
}
