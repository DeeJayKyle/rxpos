// Settings → Receipt style: classic, modern and compact, on screen and as a PDF with the same words.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/presentation/test_mark.dart';
import 'package:rxpos/features/sales_pos/presentation/receipt.dart';
import 'package:rxpos/features/shifts/presentation/shift_dialogs.dart' show shiftReportPdf;

import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  final sale = <String, Object?>{
    'id': 's1', 'number': 'S-0001', 'date': '2026-11-15T09:30:00.000Z', 'userName': 'Tia Sample', 'method': 'cash', 'subtotal': 12000, 'discount': 0, 'total': 12000, 'paid': 15000, 'change': 3000,
    'items': [
      {'productId': 'p1', 'name': 'Calmex Kintu 250mg Tabs', 'qty': 2, 'price': 6000, 'total': 12000},
    ],
  };
  PharmacySettings st(String? style) => PharmacySettings.fromRecord({'name': 'Sample Pharmacy', 'currency': 'UGX', 'receiptStyle': ?style});

  test('an unknown or missing choice is classic', () {
    expect([for (final s in [null, 'odd', 'classic', 'modern', 'compact']) receiptStyleOf(st(s))], ['classic', 'classic', 'classic', 'modern', 'compact']);
  });

  test('the shift report on a roll is made too, and a roll without the TEST mark is refused', () async {
    for (final width in [58, 80]) {
      final x = {'user': 'Tia Sample', 'openedAt': '2026-11-15T08:00:00.000Z', 'closedAt': '2026-11-15T18:00:00.000Z'};
      expect(String.fromCharCodes(await shiftReportPdf(x, PharmacySettings.fromRecord({'name': 'Sample Pharmacy', 'paperWidth': width}), showMoney: true)), isNot(contains('Infinity')));
    }
    expect(() => TestPdf().addPage(pw.Page(pageFormat: PdfPageFormat.roll80, build: (_) => pw.Text('x'))), throwsStateError);
  });

  testWidgets('each style keeps the words and changes the letters', (tester) async {
    final words = <String, List<String?>>{};
    final sizes = <String, (String?, double?)>{};
    for (final s in ['classic', 'modern', 'compact']) {
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(child: ReceiptView(sale: sale, settings: st(s))))));
      words[s] = [for (final t in tester.widgetList<Text>(find.byType(Text))) t.data];
      final total = tester.widget<Text>(find.textContaining('TOTAL').first);
      sizes[s] = (total.style?.fontFamily, total.style?.fontSize);
      await shot(tester, 'receipt-$s');
      for (final width in [58, 80]) {
        final pdf = (await tester.runAsync(() => receiptPdf(Sale.fromRecord(sale), PharmacySettings.fromRecord({...st(s).raw, 'paperWidth': width}))))!;
        expect(String.fromCharCodes(pdf), isNot(contains('Infinity')), reason: 'the roll is as long as the receipt');
        if (Platform.environment['RXPOS_SHOTS'] case final to?) File('$to/receipt-$s-$width.pdf').writeAsBytesSync(pdf);
      }
    }
    expect(words['modern'], words['classic']);
    expect(words['compact'], words['classic']);
    expect(sizes['classic']!.$1, contains('monospace'));
    expect(sizes['modern']!.$1, isNot(contains('monospace')));
    expect(sizes['modern']!.$2, 20);
    expect(sizes['compact']!.$2, 14);
  });
}
