// Exporting what a screen shows, like the React app's CSV and PDF buttons (src/store.jsx toCSV, src/pdf.js pagePdf):
// a CSV file, or an A4 PDF with the pharmacy's name, the title, a subtitle and the table (landscape when wide).
import 'dart:convert';
import 'dart:typed_data';

import 'package:rxpos/core/presentation/test_mark.dart';
import 'package:material_ui/material_ui.dart';

import 'download_io.dart';
import 'xlsx.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../entities/settings.dart';
import '../rules/js.dart' show jsText;
import 'widgets.dart';

/// Rows as CSV: the first row's keys are the columns, every value quoted (the same text as the React app). Never a formula:
/// text starting with = + - @, a tab or a line return is opened by a spreadsheet as one, so it gets a leading '. Numbers stay.
String toCsv(List<Map<String, Object?>> rows) {
  if (rows.isEmpty) return '';
  final cols = rows.first.keys.toList();
  String safe(Object? v) => v is num ? jsText(v) : (RegExp(r'^[=+\-@\t\r]').hasMatch('${v ?? ''}') ? "'$v" : '${v ?? ''}');
  String esc(Object? v) => '"${safe(v).replaceAll('"', '""')}"';
  return [cols.join(','), for (final r in rows) cols.map((c) => esc(r[c])).join(',')].join('\n');
}

/// A table for a PDF: [numeric] columns are right-aligned; [foot] is the totals row.
class PdfTable {
  const PdfTable({required this.head, required this.body, this.numeric = const [], this.foot, this.heading});
  final List<String> head;
  final List<List<String>> body;
  final List<int> numeric;
  final List<String>? foot;
  final String? heading;
}

Future<Uint8List> tablesPdf(PharmacySettings s, {required String title, String subtitle = '', required List<PdfTable> tables, bool? landscape, DateTime? printed}) {
  final wide = landscape ?? tables.any((t) => t.head.length > 7);
  final doc = TestPdf();
  final when = printed ?? DateTime.now();
  final teal = PdfColor.fromInt(0xFF0D9488);
  doc.addPage(pw.MultiPage(
    pageFormat: wide ? PdfPageFormat.a4.landscape : PdfPageFormat.a4,
    margin: const pw.EdgeInsets.all(12 * PdfPageFormat.mm),
    header: (_) => pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
      pw.Row(children: [
        pw.Expanded(child: pw.Text(s.name.isEmpty ? 'RxPOS' : s.name, style: pw.TextStyle(fontSize: 14, fontWeight: pw.FontWeight.bold))),
        pw.Text('Printed ${when.toString().substring(0, 16)}', style: const pw.TextStyle(fontSize: 8, color: PdfColors.grey700)),
      ]),
      pw.Text([s.address, if (s.phone.isNotEmpty) 'Tel: ${s.phone}'].where((x) => x.isNotEmpty).join(' · '), style: const pw.TextStyle(fontSize: 9, color: PdfColors.grey700)),
      pw.SizedBox(height: 6),
    ]),
    footer: (c) => pw.Align(alignment: pw.Alignment.centerRight, child: pw.Text('Page ${c.pageNumber} of ${c.pagesCount}', style: const pw.TextStyle(fontSize: 8, color: PdfColors.grey700))),
    build: (_) => [
      pw.Text(title, style: pw.TextStyle(fontSize: 12, fontWeight: pw.FontWeight.bold)),
      if (subtitle.isNotEmpty) pw.Text(subtitle, style: const pw.TextStyle(fontSize: 9, color: PdfColors.grey700)),
      pw.SizedBox(height: 6),
      for (final t in tables) ...[
        if (t.heading != null) pw.Padding(padding: const pw.EdgeInsets.only(top: 6, bottom: 3), child: pw.Text(t.heading!, style: pw.TextStyle(fontWeight: pw.FontWeight.bold))),
        pw.TableHelper.fromTextArray(
          headers: t.head,
          data: [...t.body, ?t.foot],
          headerStyle: pw.TextStyle(color: PdfColors.white, fontWeight: pw.FontWeight.bold, fontSize: 8),
          headerDecoration: pw.BoxDecoration(color: teal),
          cellStyle: const pw.TextStyle(fontSize: 8),
          cellPadding: const pw.EdgeInsets.all(3),
          border: const pw.TableBorder(horizontalInside: pw.BorderSide(color: PdfColors.grey300, width: .3)),
          cellAlignments: {for (final i in t.numeric) i: pw.Alignment.centerRight},
        ),
      ],
      if (tables.every((t) => t.body.isEmpty)) pw.Text('Nothing to show', style: const pw.TextStyle(color: PdfColors.grey700)),
    ],
  ));
  return doc.save();
}

/// Save a file in this device's Downloads folder (Windows), the app's downloads folder (Android) or the browser's
/// downloads (web), and say where.
Future<SavedFile> saveDownload(String filename, List<int> bytes) async => SavedFile(await saveBytes(filename, bytes));

/// Where a file was saved.
class SavedFile {
  const SavedFile(this.path);
  final String path;
}

/// One Download button for a table: PDF, CSV and Excel, as today's Export menu.
class ExportButtons extends StatelessWidget {
  const ExportButtons({super.key, required this.name, required this.settings, this.csv, this.pdf, this.title = '', this.subtitle = ''});
  /// file name without the extension
  final String name;
  final PharmacySettings settings;
  final List<Map<String, Object?>> Function()? csv;
  final List<PdfTable> Function()? pdf;
  final String title, subtitle;

  Future<void> _save(BuildContext context, String file, List<int> Function() bytes) async {
    try {
      final f = await saveDownload(file, bytes());
      if (context.mounted) say(context, 'Saved ${f.path}');
    } catch (e) {
      if (context.mounted) say(context, 'Could not save the file: $e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) => MenuAnchor(
        menuChildren: [
          if (pdf != null)
            MenuItemButton(
              leadingIcon: const Icon(Icons.picture_as_pdf_outlined, size: 18),
              onPressed: () async => Printing.sharePdf(bytes: await tablesPdf(settings, title: title.isEmpty ? name : title, subtitle: subtitle, tables: pdf!()), filename: '$name.pdf'),
              child: const Text('PDF'),
            ),
          if (csv != null) ...[
            MenuItemButton(leadingIcon: const Icon(Icons.download, size: 18), onPressed: () => _save(context, '$name.csv', () => utf8.encode(toCsv(csv!()))), child: const Text('Spreadsheet (CSV)')),
            // the same rows as an Excel workbook (numbers stay numbers, the header stays in view, filters on)
            MenuItemButton(key: Key('excel-$name'), leadingIcon: const Icon(Icons.grid_on_outlined, size: 18),
                onPressed: () => _save(context, '$name.xlsx', () => toXlsx(csv!(), sheet: title.isEmpty ? name : title)), child: const Text('Excel')),
          ],
        ],
        builder: (context, menu, _) {
          void toggle() => menu.isOpen ? menu.close() : menu.open();
          return MediaQuery.sizeOf(context).width < 600
              ? IconButton(key: Key('download-$name'), tooltip: 'Download: PDF, spreadsheet and more', onPressed: toggle, icon: const Icon(Icons.download))
              : OutlinedButton.icon(key: Key('download-$name'), onPressed: toggle, icon: const Icon(Icons.download, size: 18), label: const Text('Download'));
        },
      );
}
