import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/pro_insight.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/theme/themes.dart' show TonesOfContext;
import '../../auth/application/session_controller.dart';
import '../../reports/presentation/more_reports.dart' show priceWord;
import '../domain/medicines.dart';

/// Under a medicine's batches, for those who see costs (src/components/MedicineInsight.tsx): its expiries over the next
/// year, the margin, what suppliers charged, its price changes, and a price for stock about to expire. That price is
/// only an idea: it is kept, and shown at the till, once a person with price rights approves it.
class MedicineInsight extends ConsumerWidget {
  const MedicineInsight(this.id, {super.key});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final d = ref.watch(pharmacyProvider).value, p = d?.byId[id];
    if (d == null || p == null) return const SizedBox.shrink();
    final t = Theme.of(context), small = t.textTheme.bodySmall, bad = t.colorScheme.error, st = d.settings, raw = p.toRecord();
    final batches = d.stock.batchesOf(id), line = expiryLine(batches), m = marginOf(raw);
    final trend = priceTrend(ref.watch(tableProvider('purchases')).value ?? const [], id);
    final perDay = soldPerDay(ref.watch(tableProvider('sales')).value ?? const [], id, branchId: d.branch);
    final offer = expiryOffer(raw, batches, perDay), kept = rec(p.raw['nearExpiryOffer']);
    final live = '${kept['until'] ?? ''}'.isNotEmpty && daysUntil('${kept['until']}') >= 0;
    final edits = (ref.watch(permissionsProvider).value ?? const <String>{}).contains('prices.edit');
    final changes = [for (final c in ref.watch(tableProvider('priceChanges')).value ?? const <Rec>[]) if (c['productId'] == id) c]..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    Future<String> who() async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

    Future<void> approve(ExpiryOffer o) async {
      if (!await confirmAction(context, 'Near-expiry offer', 'Offer ${p.name} at ${st.money(o.price)} (${o.pct}% off) until batch ${o.batch} expires on ${showDate(o.until)}? The till shows it; the price itself is not changed.', 'Approve the offer')) return;
      await setExpiryOffer(ref.read(recordStoreProvider), p, {'pct': o.pct, 'price': tidy(o.price), 'qty': tidy(o.qty), 'batch': o.batch, 'until': o.until}, user: await who());
      if (context.mounted) say(context, 'Offer approved: the till shows it beside the medicine');
    }

    Widget block(String title, List<Widget> children) => Padding(
          padding: const EdgeInsets.only(top: 14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: t.textTheme.titleSmall), const SizedBox(height: 4), ...children]),
        );
    return Column(key: const Key('medicine-insight'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Divider(),
      if (live || offer != null)
        block('Near expiry', [
          if (live) ...[
            Text('Offer on: ${st.money(num0(kept['price']))} (${kept['pct']}% off) until ${showDate('${kept['until']}')}'),
            if (edits) TextButton(onPressed: () async {
              await setExpiryOffer(ref.read(recordStoreProvider), p, null, user: await who());
              if (context.mounted) say(context, 'Offer taken off');
            }, child: const Text('Take off')),
          ] else ...[
            Text('About ${formatQty(offer!.qty)} may expire before they sell. Idea: ${st.money(offer.price)} (${offer.pct}% off)${edits ? '' : '. A manager can approve it.'}'),
            if (edits) OutlinedButton(key: const Key('approve-offer'), onPressed: () => approve(offer), child: const Text('Approve…')),
          ],
        ]),
      block('Expiry over the next year', [
        if (line.isEmpty) Text('No dated stock at this branch.', style: small) else _Timeline(line),
      ]),
      block('Margin', [
        if (m == null)
          Text('Needs a cost and a price.', style: small)
        else
          Text('${jsText(m.pct)}% · ${st.money(m.each)} on each${m.loss ? ' · sold below cost' : m.thin ? ' · thin margin' : ''}', style: TextStyle(fontWeight: FontWeight.w600, color: m.loss ? bad : m.thin ? context.tones.warn : null)),
      ]),
      block('Supplier price', [
        if (trend == null)
          Text('No invoices yet.', style: small)
        else ...[
          if (trend.points.length > 1) SizedBox(height: 44, width: 220, child: CustomPaint(painter: _Trend(trend.points.map((x) => x.cost).toList(), trend.min, trend.max, t.colorScheme.primary))),
          Text.rich(TextSpan(children: [
            TextSpan(text: '${st.money(trend.points.last.cost)} last (${trend.points.last.supplier.isEmpty ? 'supplier' : trend.points.last.supplier})'),
            if (trend.points.length > 1) ...[
              const TextSpan(text: ' · '),
              TextSpan(text: '${trend.change > 0 ? '+' : ''}${jsText(trend.change)}%', style: TextStyle(color: trend.change > 0 ? bad : trend.change < 0 ? context.tones.ok : null)),
              TextSpan(text: ' over ${trend.points.length} invoices'),
            ],
          ])),
        ],
      ]),
      block('Price changes', [
        if (changes.isEmpty) Text('None noted yet.', style: small),
        for (final c in changes.take(6))
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: Text.rich(TextSpan(children: [
              TextSpan(text: '${priceWord(c['k'])}: ${st.money(num0(c['from']))} to ${st.money(num0(c['to']))}'),
              TextSpan(text: ' · ${c['by'] ?? ''}, ${showDate(dayOf('${c['date']}'))}', style: small),
            ])),
          ),
      ]),
      const SizedBox(height: 8),
    ]);
  }
}

/// A year from now to the right; each batch where it expires
class _Timeline extends StatelessWidget {
  const _Timeline(this.line);
  final List<ExpiryDot> line;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme, small = Theme.of(context).textTheme.bodySmall;
    return Semantics(
      label: line.map((b) => '${formatQty(b.qty)} expiring ${showDate(b.expiry)}').join(', '),
      excludeSemantics: true,
      child: Column(children: [
        SizedBox(height: 24, child: LayoutBuilder(builder: (_, box) => Stack(children: [
          Positioned(left: 0, right: 0, top: 11, child: Container(height: 2, color: cs.outlineVariant)),
          for (final b in line)
            Positioned(
              left: b.at * (box.maxWidth - 14),
              top: 5,
              child: Tooltip(
                message: '${b.batch.isEmpty ? 'Batch' : b.batch} · ${formatQty(b.qty)} · ${showDate(b.expiry)}',
                child: Container(width: 14, height: 14, decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: cs.surface, width: 2),
                    color: b.tone == 'out' ? cs.error : b.tone == 'low' ? context.tones.warn : context.tones.ok)),
              ),
            ),
        ]))),
        Row(children: [Text('Now', style: small), const Spacer(), Text('12 months', style: small)]),
      ]),
    );
  }
}

class _Trend extends CustomPainter {
  const _Trend(this.costs, this.min, this.max, this.color);
  final List<double> costs;
  final double min, max;
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final path = Path(), range = max == min ? 1 : max - min;
    for (final (i, c) in costs.indexed) {
      final x = i / (costs.length - 1) * size.width, y = size.height - 4 - (c - min) / range * (size.height - 8);
      i == 0 ? path.moveTo(x, y) : path.lineTo(x, y);
    }
    canvas.drawPath(path, Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..strokeJoin = StrokeJoin.round);
  }

  @override
  bool shouldRepaint(_Trend old) => old.costs != costs || old.color != color;
}
