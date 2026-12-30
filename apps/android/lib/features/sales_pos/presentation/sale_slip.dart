// Slips the customer carries to a counter, with a code to type or scan: a held sale's (src/drafts.ts) and a cashier
// desk token's (src/cashierdesk.ts). Neither is a receipt.
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../../../core/entities/draft.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/test_mark.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart' show formatQty;
import '../../../core/rules/show_date.dart';
import '../../../core/rules/slip_code.dart';

Future<Uint8List> slipPdf(PharmacySettings st, {required String big, double bigSize = 44, required String where, required List<Rec> cart, required String totalLabel, required double total, required String code, required String foot}) {
  final small = num0(st.raw['paperWidth']) == 58, size = small ? 8.0 : 9.5, bold = pw.FontWeight.bold;
  pw.Widget text(String t, {bool strong = false, double? at}) => pw.Text(t.replaceAll(RegExp('[\u2013\u2014\u2212]'), '-'), textAlign: pw.TextAlign.center, style: pw.TextStyle(fontSize: at ?? size, fontWeight: strong ? bold : null));
  pw.Widget row(String a, String b, {bool strong = false}) => pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
        pw.Expanded(child: pw.Text(a, style: pw.TextStyle(fontSize: size, fontWeight: strong ? bold : null))),
        pw.SizedBox(width: 6),
        pw.Text(b, style: pw.TextStyle(fontSize: size, fontWeight: strong ? bold : null)),
      ]);
  final doc = TestPdf()
    ..addPage(pw.Page(
      pageFormat: small ? PdfPageFormat.roll57 : PdfPageFormat.roll80,
      build: (_) => pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: [
        text(st.name, strong: true, at: size + 3),
        text(big, strong: true, at: bigSize),
        text(where),
        pw.SizedBox(height: 4),
        for (final l in cart) row('${l['name']}  x ${formatQty(num0(l['qty']))}', st.money(num0(l['price']) * num0(l['qty']))),
        pw.Divider(height: 8, thickness: .6),
        row(totalLabel, st.money(total), strong: true),
        pw.SizedBox(height: 6),
        pw.Center(child: pw.BarcodeWidget(barcode: pw.Barcode.code128(), data: code, height: 32, width: small ? 110 : 160)),
        pw.SizedBox(height: 4),
        text(foot),
      ]),
    ));
  return doc.save();
}

Future<Uint8List> heldSlipPdf(Draft h, PharmacySettings st) => slipPdf(st, big: slipCode(h.id), bigSize: 26, where: 'Pay at any counter · ${showDateTime(h.startedAt)}',
    cart: recs(h.data?['cart']), totalLabel: 'Total', total: h.total, code: slipCode(h.id), foot: 'Not a receipt · held by ${h.userName}');

Future<void> showHeldSlip(BuildContext context, Draft h, PharmacySettings st) {
  final code = slipCode(h.id);
  return showAppDialog<void>(
    context: context,
    builder: (c) => AlertDialog(
      title: const Text('Sales slip'),
      content: SizedBox(
        width: 360,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            FittedBox(fit: BoxFit.scaleDown, child: SelectableText(code, key: const Key('slip-code'), style: const TextStyle(fontSize: 44, fontWeight: FontWeight.w900))),
            Text('Total ${st.money(h.total)}', textAlign: TextAlign.center, style: Theme.of(c).textTheme.titleLarge),
            const SizedBox(height: 12),
            Text("The customer takes this slip to any counter at this branch. Typing or scanning $code in the till's search opens the sale there to charge it. Nothing is charged and no stock is taken until then."),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Close')),
        FilledButton.icon(onPressed: () => Printing.layoutPdf(onLayout: (_) => heldSlipPdf(h, st), name: 'Slip $code'), icon: const Icon(Icons.print), label: const Text('Print slip')),
      ],
    ),
  );
}
