import 'dart:typed_data';

import 'package:barcode/barcode.dart' as bc;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:rxpos/core/presentation/test_mark.dart';
import 'package:rxpos/core/theme/themes.dart' show TonesOfContext;
import 'package:url_launcher/url_launcher.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/presentation/app_dialog.dart';
import '../../../core/printing/escpos.dart' show receiptBytes;
import '../../../core/printing/receipt_printer.dart';
import '../../../core/presentation/pharmacy_logo.dart' show pharmacyLogoBytes;
import '../../../core/rules/js.dart';
import '../../../core/rules/kits.dart';
import '../../../core/rules/loyalty.dart' show rewardLines;
import '../../../core/rules/money.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/tax.dart';
import '../../../core/rules/tenders.dart' show payLabel;
import '../../extras/domain/extras.dart';
import '../../sync_status/application/sync_controller.dart';
import '../application/efris_queue.dart';
import '../domain/receipt_lines.dart' hide receiptText;
import '../domain/receipt_lines.dart' as lines show receiptText;

/// The receipt as plain text (WhatsApp, SMS), with the test build's line at its end.
String receiptText(Sale s, PharmacySettings st, {Rec? fiscal}) => lines.receiptText(s.raw, st, fiscal: fiscal, mark: testLine);

/// What the receipt of [sale] needs besides itself (its branch, its returns, its fiscal receipt).
final receiptExtrasProvider = FutureProvider.autoDispose.family<ReceiptExtras, String>((ref, id) async {
  final store = ref.watch(recordStoreProvider);
  ref.watch(recordVersionProvider('sales'));
  ref.watch(recordVersionProvider('fiscal'));
  return receiptExtras(store, await store.get('sales', id) ?? {'id': id});
});

/// Settings → Receipt style: classic (typewriter letters), modern (clean letters, bold total) or compact (smaller)
String receiptStyleOf(PharmacySettings st) => switch (st.raw['receiptStyle']) { 'modern' => 'modern', 'compact' => 'compact', _ => 'classic' };

/// The till receipt as a PDF on 58 or 80 mm paper (Settings: paperWidth), for Android's print service or to share.
Future<Uint8List> receiptPdf(Sale s, PharmacySettings st, {ReceiptExtras extras = noExtras}) async {
  final small = num0(st.raw['paperWidth']) == 58;
  final style = receiptStyleOf(st), classic = style == 'classic', modern = style == 'modern', gap = style == 'compact' ? 1.0 : 3.0;
  final size = (small ? 8.0 : 9.5) - (style == 'compact' ? 1.5 : 0);
  final doc = TestPdf(), bold = pw.FontWeight.bold;
  pw.Widget text(String t, {bool strong = false, double by = 0, pw.TextAlign? align}) =>
      pw.Text(_pdfText(t), textAlign: align, style: pw.TextStyle(fontSize: size + by, fontWeight: strong ? bold : null));
  pw.Widget row(String a, String b, {bool strong = false}) => pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
        pw.Expanded(child: text(a, strong: strong, by: strong ? (modern ? 4 : 2) : 0)), pw.SizedBox(width: 6), text(b, strong: strong, by: strong ? (modern ? 4 : 2) : 0),
      ]);
  doc.addPage(pw.Page(
    pageTheme: rollPage(small: small, theme: classic ? pw.ThemeData.withFont(base: pw.Font.courier(), bold: pw.Font.courierBold()) : null),
    build: (_) => pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: [
      if (pharmacyLogoBytes != null) pw.Center(child: pw.Image(pw.MemoryImage(pharmacyLogoBytes!), height: 36)), // E6
      for (final l in receiptLines(s.raw, st, extras))
        switch (l.kind) {
          ReceiptKind.title => text(l.a, strong: true, by: 4, align: pw.TextAlign.center),
          ReceiptKind.center => text(l.a, align: pw.TextAlign.center),
          ReceiptKind.note => text(l.a, by: -1.5),
          ReceiptKind.tag => pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 2), child: text(l.a, strong: true, align: pw.TextAlign.center)),
          ReceiptKind.rule => pw.Divider(height: 8, thickness: .6),
          ReceiptKind.row => row(l.a, l.b, strong: l.strong),
          ReceiptKind.item => pw.Padding(
              padding: pw.EdgeInsets.only(bottom: gap),
              child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [row(l.a, l.b), for (final m in l.more) text(m, by: -1.5)]),
            ),
          ReceiptKind.barcode => pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 6), child: pw.Center(child: pw.BarcodeWidget(barcode: pw.Barcode.code128(), data: l.a, height: 32, width: small ? 110 : 160, drawText: false))),
          ReceiptKind.qr => pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 6), child: pw.Center(child: pw.BarcodeWidget(barcode: pw.Barcode.qrCode(), data: l.a, height: 90, width: 90))),
        },
    ]),
  ));
  return doc.save();
}

/// The PDF's built-in letters have no long dash or minus sign.
String _pdfText(String t) => t.replaceAll(RegExp('[\u2013\u2014\u2212]'), '-').replaceAll(RegExp('[\u2018\u2019]'), "'").replaceAll('\u2026', '...');

/// The receipt as it prints, on the screen.
class ReceiptView extends StatelessWidget {
  const ReceiptView({super.key, required this.sale, required this.settings, this.extras = noExtras});
  final Rec sale;
  final PharmacySettings settings;
  final ReceiptExtras extras;

  @override
  Widget build(BuildContext context) {
    final style = receiptStyleOf(settings), modern = style == 'modern', compact = style == 'compact';
    final t = style == 'classic' ? Theme.of(context).copyWith(textTheme: Theme.of(context).textTheme.apply(fontFamily: 'monospace')) : Theme.of(context);
    final quiet = t.textTheme.bodySmall?.copyWith(fontSize: compact ? 11 : null), base = compact ? quiet : t.textTheme.bodyMedium;
    Widget row(String a, String b, {bool strong = false}) {
      final style = strong ? t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800, fontSize: modern ? 20 : compact ? 14 : null) : base;
      return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Text(a, style: style)), const SizedBox(width: 12), Text(b, style: style)]);
    }

    return Column(key: const Key('receipt'), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final l in receiptLines(sale, settings, extras))
        switch (l.kind) {
          ReceiptKind.title => Text(l.a, textAlign: TextAlign.center, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800, fontSize: modern ? 18 : null)),
          ReceiptKind.center => Text(l.a, textAlign: TextAlign.center, style: quiet),
          ReceiptKind.note => Text(l.a, style: quiet),
          ReceiptKind.tag => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Text(l.a, textAlign: TextAlign.center, style: TextStyle(fontWeight: FontWeight.w800, color: l.a == 'REFUNDED' ? t.colorScheme.error : null)),
            ),
          ReceiptKind.rule => Divider(height: compact ? 8 : null),
          ReceiptKind.row => row(l.a, l.b, strong: l.strong),
          ReceiptKind.item => Padding(
              padding: EdgeInsets.only(bottom: compact ? 2 : 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [row(l.a, l.b), for (final m in l.more) Text(m, style: quiet)]),
            ),
          ReceiptKind.barcode => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Center(child: CodePicture(data: l.a, width: 200, height: 40))),
          ReceiptKind.qr => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Center(child: CodePicture(data: l.a, width: 120, height: 120, qr: true))),
        },
    ]);
  }
}

/// A Code 128 barcode or a QR code, black on white in every theme so a scanner can read it.
class CodePicture extends StatelessWidget {
  const CodePicture({super.key, required this.data, required this.width, required this.height, this.qr = false});
  final String data;
  final double width, height;
  final bool qr;
  @override
  Widget build(BuildContext context) => Semantics(
        label: qr ? 'QR code' : 'Barcode $data',
        child: Container(color: Colors.white, padding: const EdgeInsets.all(6), child: CustomPaint(size: Size(width, height), painter: _CodePainter(data, qr))),
      );
}

class _CodePainter extends CustomPainter {
  const _CodePainter(this.data, this.qr);
  final String data;
  final bool qr;
  @override
  void paint(Canvas canvas, Size size) {
    final code = qr ? bc.Barcode.qrCode() : bc.Barcode.code128(), ink = Paint()..color = Colors.black;
    if (!code.isValid(data)) return;
    for (final e in code.make(data, width: size.width, height: size.height)) {
      if (e is bc.BarcodeBar && e.black) canvas.drawRect(Rect.fromLTWH(e.left, e.top, e.width, e.height), ink);
    }
  }

  @override
  bool shouldRepaint(_CodePainter old) => old.data != data || old.qr != qr;
}

/// Print a receipt the way This device → Receipt printer says (src/printer.ts printReceipt): straight to the thermal
/// printer, with the drawer on a cash sale ([cash]), or the print dialog. A printer that can't be reached opens the
/// dialog instead; one that stopped half-way is only told, so a customer never gets two receipts unasked. The sale is
/// saved before this and never waits for it. Returns what to tell the cashier.
Future<({String say, bool error})> printReceipt(WidgetRef ref, Sale s, PharmacySettings st, {bool cash = false}) async {
  final printer = ref.read(receiptPrinterProvider), store = ref.read(recordStoreProvider);
  final extras = await receiptExtras(store, s.raw), p = await printer.settings(), paper = p.paperOf(num0(st.raw['paperWidth']));
  Future<void> dialog() => Printing.layoutPdf(onLayout: (_) => receiptPdf(s, st, extras: extras), name: s.number);
  // an A4 page is for the dialog, not a till slip
  if (!p.direct || paper == 210) {
    if (cash) printer.openDrawer().ignore();
    await dialog();
    return (say: '', error: false);
  }
  try {
    await printer.send(
        receiptBytes({...s.raw, if (isProforma(s.raw)) 'proforma': true}, settings: st.raw, branchName: extras.branch, address: extras.address.isNotEmpty ? extras.address : st.address, fmt: (n) => formatMoney(n, currency: st.currency, decimals: st.decimalPlaces),
            date: (d) => showDate(d), when: showDateTime(s.date), paper: paper, kick: cash && p.kick ? p.kickPin : 0, cut: p.cut, fiscal: extras.fiscal, mark: testLine),
        to: p);
    return (say: 'Receipt sent to the printer', error: false);
  } on PrintProblem catch (e) {
    if (e.started) return (say: '${e.message}. Part of the receipt may be on paper: press Print to print it again.', error: true);
    dialog().ignore();
    return (say: 'Receipt printer: ${e.message}. The print dialog opened instead.', error: true);
  }
}

Future<void> shareReceipt(WidgetRef ref, Sale s, PharmacySettings st) async {
  final extras = await receiptExtras(ref.read(recordStoreProvider), s.raw);
  await Printing.sharePdf(bytes: await receiptPdf(s, st, extras: extras), filename: '${s.number}.pdf');
}

/// After a sale: the receipt, with Print, PDF and WhatsApp / SMS to the client's phone. Prints by itself when the
/// pharmacy has "Print the receipt automatically" on (like the React till). [again]: a past sale's receipt, to
/// print or send again; [fromTill]: the till's last receipt.
Future<void> showReceipt(BuildContext context, Rec record, PharmacySettings st, {String phone = '', bool autoPrint = false, bool cash = false, bool again = false, bool fromTill = false}) =>
    showAppDialog<void>(context: context, builder: (c) => _ReceiptDialog(s: Sale.fromRecord(record), st: st, phone: phone, autoPrint: autoPrint, cash: cash, again: again, fromTill: fromTill));

class _ReceiptDialog extends ConsumerStatefulWidget {
  const _ReceiptDialog({required this.s, required this.st, required this.phone, required this.autoPrint, required this.cash, required this.again, required this.fromTill});
  final Sale s;
  final PharmacySettings st;
  final String phone;
  final bool autoPrint, cash, again, fromTill;
  @override
  ConsumerState<_ReceiptDialog> createState() => _ReceiptDialogState();
}

class _ReceiptDialogState extends ConsumerState<_ReceiptDialog> {
  late final _phone = TextEditingController(text: widget.phone);
  bool _sms = false;
  String _sent = '';
  ({String say, bool error}) _print = (say: '', error: false);
  bool _printing = false;

  Future<void> _go({bool cash = false, bool automatic = false}) async {
    if (_printing) return;
    setState(() => _printing = true);
    var out = (say: '', error: false);
    try {
      if (automatic) await ref.read(efrisQueueProvider.notifier).waitFor(widget.s.id);
      if (!mounted) return;
      out = await printReceipt(ref, widget.s, widget.st, cash: cash);
    } catch (e) {
      out = (say: 'Not printed: $e', error: true);
    }
    if (mounted) {
      setState(() {
        _print = out;
        _printing = false;
      });
    }
  }

  @override
  void initState() {
    super.initState();
    if (widget.autoPrint) {
      WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? _go(cash: widget.cash, automatic: true) : null);
    } else if (widget.cash) {
      // the receipt isn't printed, the drawer still opens
      ref.read(receiptPrinterProvider).openDrawer().then((_) {}, onError: (Object e) {
        if (mounted) setState(() => _print = (say: 'Cash drawer: $e', error: true));
      });
    }
    ref.read(cloudApiProvider).config().then((c) {
      if (mounted) setState(() => _sms = c['sms'] == true);
    }, onError: (_) {});
  }

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.s, st = widget.st, training = s.raw['training'] == true;
    final extras = s.id.isEmpty || training ? noExtras : ref.watch(receiptExtrasProvider(s.id)).value ?? noExtras;
    final wa = normalizePhone(_phone.text);
    final text = receiptText(s, st, fiscal: extras.fiscal?['status'] == 'issued' ? extras.fiscal : null);
    return AlertDialog(
      title: Row(children: [
        if (!widget.again) ...[Icon(Icons.check_circle, color: context.tones.ok), const SizedBox(width: 10)],
        Flexible(child: Text(widget.again ? (widget.fromTill ? 'Last receipt' : 'Receipt ${s.number}') : training ? 'Training sale (not saved)' : 'Sale complete')),
      ]),
      content: SizedBox(
        width: 380,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // a clear "done" moment (2026-11-18): what happened, and the two next steps, at the top
              if (!widget.again) Container(
                key: const Key('sale-done-banner'),
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                decoration: BoxDecoration(
                  color: context.tones.okSoft,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.tones.ok.withValues(alpha: .4)),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Icon(Icons.check_circle, color: context.tones.ok, size: 22),
                    const SizedBox(width: 8),
                    Expanded(child: Text(training ? 'Practice sale done · nothing was saved · TRAINING – NOT A SALE' : 'Sale complete · Receipt ${s.number}', style: const TextStyle(fontWeight: FontWeight.w800))),
                  ]),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, runSpacing: 6, children: [
                    FilledButton.icon(
                      onPressed: _printing ? null : _go,
                      icon: const Icon(Icons.print, size: 18),
                      label: Text(_printing ? 'Printing…' : 'Print'),
                    ),
                    if (!training && st.raw['homeDeliveries'] == true)
                      OutlinedButton.icon(
                        key: const Key('sale-deliver'),
                        onPressed: () {
                          final go = GoRouter.of(context);
                          Navigator.pop(context);
                          go.go('/deliveries?sale=${s.id}');
                        },
                        icon: const Icon(Icons.delivery_dining_outlined, size: 18),
                        label: const Text('Deliver'),
                      ),
                    OutlinedButton(autofocus: true, onPressed: () => Navigator.pop(context), child: const Text('New sale')),
                  ]),
                ]),
              ),
              if (_print.say.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(_print.say, key: const Key('print-note'), style: TextStyle(color: _print.error ? Theme.of(context).colorScheme.error : context.tones.ok, fontWeight: FontWeight.w600)),
                ),
              if (!training && !widget.again) const SaleSavedNote(),
              if (!widget.again && s.tendered > s.paid && s.paid >= 0)
                Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('Change ${formatMoney(s.tendered - s.paid, currency: st.currency, decimals: st.decimalPlaces)}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
              Card(margin: EdgeInsets.zero, child: Padding(padding: const EdgeInsets.all(12), child: ReceiptView(sale: s.raw, settings: st, extras: extras))),
              if (!training) ...[
                const SizedBox(height: 12),
                const Text('Send the receipt to the customer', style: TextStyle(fontSize: 12)),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        key: const Key('receipt-phone'),
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        decoration: const InputDecoration(hintText: 'Customer phone e.g. 0772 123 456', isDense: true),
                        onChanged: (_) => setState(() {}),
                      ),
                    ),
                    IconButton(
                      tooltip: 'WhatsApp',
                      icon: const Icon(Icons.chat_outlined),
                      onPressed: wa.length < 12
                          ? null
                          : () {
                              launchUrl(Uri.parse(whatsappLink(wa, text)), mode: LaunchMode.externalApplication);
                              setState(() => _sent = 'wa');
                            },
                    ),
                    IconButton(
                      tooltip: _sms ? 'SMS' : 'SMS is not set up yet (Settings → Online & Mobile Money)',
                      icon: const Icon(Icons.sms_outlined),
                      onPressed: !_sms || wa.length < 12
                          ? null
                          : () async {
                              try {
                                await ref.read(cloudApiProvider).sendSms([wa], text);
                                if (mounted) setState(() => _sent = 'sms');
                              } catch (e) {
                                if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'.replaceFirst('Exception: ', ''))));
                              }
                            },
                    ),
                  ],
                ),
                if (_sent.isNotEmpty)
                  Row(children: [
                    Icon(Icons.check_circle, size: 18, color: context.tones.ok),
                    const SizedBox(width: 6),
                    Flexible(child: Text(_sent == 'sms' ? 'Sent by SMS' : 'Opened WhatsApp with the receipt', style: TextStyle(color: context.tones.ok))),
                  ]),
              ],
            ],
          ),
        ),
      ),
      actions: [
        if (widget.again) TextButton(onPressed: () => Navigator.pop(context), child: Text(widget.fromTill ? 'New sale' : 'Close')),
        TextButton.icon(
          onPressed: () => shareReceipt(ref, s, st),
          icon: const Icon(Icons.picture_as_pdf),
          label: const Text('PDF'),
        ),
        if (widget.again) FilledButton.icon(onPressed: _printing ? null : _go, icon: const Icon(Icons.print), label: Text(_printing ? 'Printing…' : 'Print')),
      ],
    );
  }
}

/// A full-page (A4) invoice for a sale: for insurers, companies and anyone who needs more than a till slip
/// (src/pages/Sales.jsx SaleInvoice).
Future<Uint8List> invoicePdf(Sale s, PharmacySettings st, {String customerPhone = '', String customerAddress = '', ReceiptExtras extras = noExtras}) async {
  String fmt(num n) => formatMoney(n, currency: st.currency, decimals: st.decimalPlaces);
  final due = unpaidOf(s.raw), vat = showsVat(s.raw), items = recs(s.raw['items']), ins = rec(s.raw['insurance']);
  final address = extras.address.isNotEmpty ? extras.address : st.address;
  final momo = s.raw['momo'] is Map ? (s.raw['momo'] as Map) : null;
  final tin = '${st.raw['tin'] ?? ''}', footer = '${st.raw['receiptFooter'] ?? ''}';
  pw.Widget row(String a, String b, {bool bold = false}) => pw.Row(mainAxisAlignment: pw.MainAxisAlignment.spaceBetween, children: [
        pw.Expanded(child: pw.Text(_pdfText(a), style: pw.TextStyle(fontWeight: bold ? pw.FontWeight.bold : null))),
        pw.Text(b, style: pw.TextStyle(fontWeight: bold ? pw.FontWeight.bold : null)),
      ]);
  final doc = TestPdf()
    ..addPage(pw.MultiPage(
      pageFormat: PdfPageFormat.a4,
      margin: const pw.EdgeInsets.all(16 * PdfPageFormat.mm),
      build: (_) => [
        pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
          pw.Expanded(child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
            if (pharmacyLogoBytes != null) pw.Image(pw.MemoryImage(pharmacyLogoBytes!), height: 44), // E6
            pw.Text(st.name, style: pw.TextStyle(fontSize: 16, fontWeight: pw.FontWeight.bold)),
            if (extras.branch.isNotEmpty) pw.Text(_pdfText(extras.branch)),
            if (address.isNotEmpty) pw.Text(_pdfText(address)),
            if (st.phone.isNotEmpty) pw.Text('Tel: ${st.phone}'),
            if (tin.isNotEmpty) pw.Text('TIN: $tin'),
          ])),
          pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.end, children: [
            pw.Text('INVOICE', style: pw.TextStyle(fontSize: 20, fontWeight: pw.FontWeight.bold)),
            pw.Text('No. ${s.number}'),
            pw.Text('Date: ${showDateTime(s.date)}'),
            pw.Text('Served by: ${s.cashier}'),
            if (s.status == 'refunded') pw.Text('REFUNDED', style: pw.TextStyle(fontWeight: pw.FontWeight.bold, color: PdfColors.red)),
          ]),
        ]),
        pw.SizedBox(height: 14),
        pw.Text('Bill to', style: const pw.TextStyle(fontSize: 9, color: PdfColors.grey700)),
        pw.Text(s.customerName.isEmpty ? 'Walk-in customer' : s.customerName, style: pw.TextStyle(fontWeight: pw.FontWeight.bold)),
        if (customerPhone.isNotEmpty) pw.Text('Tel: $customerPhone'),
        if (customerAddress.isNotEmpty) pw.Text(customerAddress),
        pw.SizedBox(height: 10),
        pw.TableHelper.fromTextArray(
          headers: ['#', 'Description', 'Batch / expiry', 'Qty', 'Unit price', if (vat) 'VAT', 'Amount'],
          data: [
            for (final (n, i) in items.indexed)
              [
                '${n + 1}', _pdfText(['${i['name']}', if (i['kit'] is Map) kitContents(i)].join('\n')),
                [
                  for (final a in i['kit'] is Map ? recs(rec(i['kit'])['components']).expand((c) => recs(c['alloc'])) : recs(i['alloc']))
                    [if (truthy(a['batch'])) '${a['batch']}', if (truthy(a['expiry'])) showDate(a['expiry'])].join(' · '),
                ].where((x) => x.isNotEmpty).join(', ').ifBlankDash,
                jsText(num0(i['qty'])), fmt(num0(i['price'])), if (vat) lineMark(s.raw, i), fmt(num0(i['qty']) * num0(i['price'])),
              ],
          ],
          headerStyle: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9),
          cellStyle: const pw.TextStyle(fontSize: 9),
          cellAlignments: {3: pw.Alignment.centerRight, 4: pw.Alignment.centerRight, if (!vat) 5: pw.Alignment.centerRight, 6: pw.Alignment.centerRight},
        ),
        pw.SizedBox(height: 10),
        pw.Align(
          alignment: pw.Alignment.centerRight,
          child: pw.SizedBox(width: 240, child: pw.Column(children: [
            row('Subtotal', fmt(s.subtotal)),
            if (s.discount > 0) row('Discount', '-${fmt(s.discount)}'),
            for (final (l, v) in rewardLines(s.raw)) row(l, '-${fmt(v)}'),
            for (final (l, v) in receiptVatRows(s.raw, fmt)) row(l, v),
            row('Total', fmt(s.total), bold: true),
            row('Paid (${payLabel(s.raw)}${momo?['txid'] != null && '${momo!['txid']}'.isNotEmpty ? ' · ref ${momo['txid']}' : ''})', fmt(s.paid)),
            if (ins.isNotEmpty) row('Billed to ${ins['insurer']} (${ins['scheme']} · member ${ins['memberNo']})', fmt(billedOf(s.raw))),
            if (due > 0) row('Balance due', fmt(due), bold: true),
          ])),
        ),
        if (momo != null) pw.Text(momo['confirmed'] == true ? 'Payment confirmed by the mobile network.' : 'Payment recorded by staff (not confirmed by the mobile network).', style: const pw.TextStyle(fontSize: 9)),
        pw.SizedBox(height: 40),
        pw.Row(mainAxisAlignment: pw.MainAxisAlignment.spaceBetween, children: [pw.Text('Received by ____________________'), pw.Text('Signature & stamp ____________________')]),
        if (footer.isNotEmpty) pw.Padding(padding: const pw.EdgeInsets.only(top: 16), child: pw.Center(child: pw.Text(footer, style: const pw.TextStyle(fontSize: 9)))),
      ],
    ));
  return doc.save();
}

extension on String {
  String get ifBlankDash => trim().isEmpty ? '-' : this;
}

/// Where a finished sale is: saved on this device and waiting for the cloud, or synced. Other devices' stock changes
/// only once it has synced, so the till never implies more than it knows.
class SaleSavedNote extends ConsumerWidget {
  const SaleSavedNote({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final st = ref.watch(syncControllerProvider);
    final waiting = st.state != SyncState.synced || st.pending > 0;
    final (text, icon, color) = st.state == SyncState.signedOut
        ? ('Saved on this device.', Icons.check_circle_outline, context.tones.ok)
        : waiting
            ? ('Saved on this device · not synced yet${st.state == SyncState.offline ? ' (offline)' : ''}. Other devices see this sale and its stock change once it syncs.',
                Icons.cloud_upload_outlined, context.tones.warn)
            : ('Saved and synced to the cloud.', Icons.cloud_done_outlined, context.tones.ok);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Semantics(
        liveRegion: true,
        child: Row(key: const Key('sale-saved'), crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, size: 16, color: color),
          const SizedBox(width: 6),
          Expanded(child: Text(text, style: Theme.of(context).textTheme.bodySmall)),
        ]),
      ),
    );
  }
}
