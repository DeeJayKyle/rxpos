// This is a test build: TEST always shows on the screen and on every receipt, label and PDF.
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

const testMark = 'TEST';

/// The line at the end of receipts and messages sent as text.
const testLine = '*** $testMark: not a real receipt ***';

/// The strip above every screen ([detail]: which pharmacy the app is on).
class TestMark extends StatelessWidget {
  const TestMark({super.key, required this.child, this.detail = 'RxPOS test app'});
  final Widget child;
  final String detail;

  @override
  Widget build(BuildContext context) => Column(children: [
        Material(
          key: const Key('test-mark'),
          color: const Color(0xFF7A1F00),
          child: SafeArea(
            bottom: false,
            child: SizedBox(
              height: 18,
              width: double.infinity,
              child: Center(
                child: Text('$testMark · $detail', maxLines: 1, overflow: TextOverflow.ellipsis, textScaler: TextScaler.noScaling,
                    style: const TextStyle(color: Colors.white, fontSize: 11, height: 1.2, fontWeight: FontWeight.w700)),
              ),
            ),
          ),
        ),
        Expanded(child: MediaQuery.removePadding(context: context, removeTop: true, child: child)),
      ]);
}

/// The page of a till roll: as long as what is on it, so the TEST mark is drawn once that length is known
pw.PageTheme rollPage({required bool small, pw.ThemeData? theme}) => pw.PageTheme(
      pageFormat: small ? PdfPageFormat.roll57 : PdfPageFormat.roll80,
      theme: theme,
      buildBackground: (_) => pw.Center(
          child: pw.Text(testMark, style: pw.TextStyle(font: pw.Font.helveticaBold(), fontSize: small ? 44 : 64, color: const PdfColor(.88, .88, .88)))),
    );

/// A PDF with TEST in pale grey behind the text of every page: the app makes all its PDFs with this.
class TestPdf extends pw.Document {
  int _marked = 0;

  @override
  void addPage(pw.Page page, {int? index}) {
    if (page.pageFormat.height.isInfinite && page.pageTheme.buildBackground == null) throw StateError('use rollPage for a till roll, so it carries the TEST mark');
    super.addPage(page, index: index);
    final pages = document.pdfPageList.pages;
    for (; _marked < pages.length; _marked++) {
      final p = pages[_marked], w = p.pageFormat.width, h = p.pageFormat.height;
      if (h.isInfinite) continue; // a till roll: rollPage draws it
      final size = (w < h ? w : h) / 3.2;
      p.getGraphics()
        ..saveContext()
        ..setFillColor(const PdfColor(.88, .88, .88))
        ..drawString(PdfFont.helveticaBold(document), size, testMark, (w - size * 2.45) / 2, (h - size * .7) / 2)
        ..restoreContext();
    }
  }
}
