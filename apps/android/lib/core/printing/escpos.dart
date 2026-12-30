// Receipts as ESC/POS bytes for thermal receipt printers (58 and 80 mm), ported from src/escpos.ts and checked against
// its answers byte by byte (cases/receipt.json). Pure: nothing here talks to a printer.
import 'dart:typed_data';

import '../rules/js.dart';
import '../rules/kits.dart' show kitContents;
import '../rules/loyalty.dart' show pointsLine, rewardLines;
import '../rules/letters.dart' show plainLetters;
import '../rules/tenders.dart' show isSplit;

const _esc = 0x1b, _gs = 0x1d, _lf = 0x0a;

/// Characters a line in the printer's normal font: 58 mm paper 32, 80 mm paper 48.
int columnsFor(num paper) => paper == 58 ? 32 : 48;

/// Drawer kick: a 50 ms on / 500 ms off pulse on drawer pin 2 or pin 5.
List<int> drawerKick([int pin = 2]) => [_esc, 0x70, pin == 5 ? 1 : 0, 0x19, 0xfa];

// Printers print one 8-bit code page: anything outside plain ASCII is written in ASCII, so a name never comes out as garbage.
const _swap = {'×': 'x', '·': '-', '—': '-', '–': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '✓': 'v', '•': '*', '\u00a0': ' ', '\u202f': ' '};
final _swapped = RegExp('[×·—–‘’“”…✓•\u00a0\u202f]'), _marks = RegExp('[\u0300-\u036f]'), _notAscii = RegExp(r'[^\x20-\x7e\n]');

String ascii(Object? text) {
  final s = '${text ?? ''}'.replaceAllMapped(_swapped, (m) => _swap[m[0]]!);
  // JavaScript replaces each 16-bit unit outside ASCII, so a character beyond them (an emoji) becomes two "?"
  return String.fromCharCodes([for (final c in plainLetters(s).replaceAll(_marks, '').codeUnits) (c >= 0x20 && c <= 0x7e) || c == 10 ? c : 0x3f]).replaceAll(_notAscii, '?');
}

/// Words wrapped to the line width; a word longer than a line is cut.
List<String> wrap(Object? text, int width) {
  final out = <String>[];
  for (final para in ascii(text).split('\n')) {
    var line = '';
    for (var word in para.split(RegExp(r'\s+')).where((w) => w.isNotEmpty)) {
      while (word.length > width) {
        if (line.isNotEmpty) {
          out.add(line);
          line = '';
        }
        out.add(word.substring(0, width));
        word = word.substring(width);
      }
      if (word.isEmpty) continue;
      if (line.isEmpty) {
        line = word;
      } else if (line.length + 1 + word.length <= width) {
        line += ' $word';
      } else {
        out.add(line);
        line = word;
      }
    }
    out.add(line);
  }
  return out;
}

/// Left text and right amount on one line; the left side wraps above when both don't fit.
List<String> twoCols(Object? left, Object? right, int width) {
  final r = ascii(right), room = width - r.length - 1, lines = wrap(left, room < 1 ? 1 : room);
  final last = lines.removeLast(), gap = width - last.length - r.length;
  return [...lines, last + ' ' * (gap < 1 ? 1 : gap) + r];
}

/// A small builder of ESC/POS commands.
class Esc {
  final _parts = <int>[_esc, 0x40]; // start from the printer's defaults
  void raw(List<int> bytes) => _parts.addAll(bytes);
  void text(Object? s) => _parts.addAll(ascii(s).codeUnits);
  void line([Object? s = '']) {
    text(s);
    _parts.add(_lf);
  }

  void lines(Iterable<String> all) => all.forEach(line);
  void align(String a) => raw([_esc, 0x61, a == 'center' ? 1 : a == 'right' ? 2 : 0]);
  void bold(bool on) => raw([_esc, 0x45, on ? 1 : 0]);
  void boldLine(Object? s) {
    bold(true);
    line(s);
    bold(false);
  }

  /// Double width and height.
  void big(bool on) => raw([_gs, 0x21, on ? 0x11 : 0]);
  void feed([int n = 1]) => raw([_esc, 0x64, n]);

  /// CODE128 barcode of the receipt number (code set B).
  void barcode(Object? value) {
    var v = ascii(value);
    if (v.length > 40) v = v.substring(0, 40);
    if (v.isEmpty) return;
    final data = [0x7b, 0x42, ...v.codeUnits];
    raw([_gs, 0x68, 50, _gs, 0x77, 2, _gs, 0x48, 0, _gs, 0x6b, 73, data.length, ...data, _lf]);
  }

  /// A QR code (model 2), as URA EFRIS receipts carry.
  void qr(Object? value, [int size = 5]) {
    final d = ascii(value).codeUnits;
    if (d.isEmpty) return;
    final n = d.length + 3;
    raw([_gs, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0, _gs, 0x28, 0x6b, 3, 0, 0x31, 0x43, size, _gs, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31, //
      _gs, 0x28, 0x6b, n & 255, n >> 8, 0x31, 0x50, 0x30, ...d, _gs, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30, _lf]);
  }

  /// Feed to the cutter, then a partial cut.
  void cut() {
    feed(3);
    raw([_gs, 0x56, 66, 0]);
  }

  Uint8List bytes() => Uint8List.fromList(_parts);
}

/// The lines EFRIS adds to a printed or sent receipt (src/efris.ts fiscalText). [f] is written by the cloud only.
List<String> fiscalText(Rec? f) {
  if (f == null) return [];
  if (f['kind'] == 'credit') {
    final cn = rec(f['creditNote']);
    return [
      'Credit note for FDN ${f['oriFdn']}',
      truthy(cn['fdn']) ? 'Credit note FDN: ${cn['fdn']}' : cn['status'] == 'pending' ? 'Waiting for URA approval' : cn['status'] == 'failed' ? 'Not sent to URA: ${cn['error'] ?? ''}' : 'URA: ${cn['status'] ?? ''}',
    ];
  }
  if (f['status'] != 'issued') return ['Fiscal receipt pending (URA EFRIS)'];
  return [
    'FDN: ${f['fdn']}', 'Verification code: ${f['code']}',
    if (truthy(f['deviceNo'])) 'Device no: ${f['deviceNo']}',
    if (truthy(rec(f['creditNote'])['fdn'])) 'Credit note FDN: ${rec(f['creditNote'])['fdn']}',
  ];
}

typedef Money = String Function(num n);
String _text(Object? v) => v is num ? jsText(v) : '${v ?? ''}';

/// The receipt as ESC/POS bytes: the same lines as the screen receipt. [settings]: the pharmacy's; [when]: the date and
/// time, already formatted; [date]: how an expiry is written; [kick]: the drawer pin to open (0: leave it); [mark]: the
/// test build's line, printed first (nothing in a real build).
Uint8List receiptBytes(Rec sale, {Rec settings = const {}, String branchName = '', String address = '', required Money fmt, required String Function(String) date, String when = '', int paper = 80, int kick = 0, bool cut = true, Rec? fiscal, String mark = ''}) {
  final s = settings, w = columnsFor(paper), e = Esc(), rule = '-' * w, number = '${sale['number'] ?? ''}';
  String m(Object? v) => fmt(tidy(num0(v)));
  void row(Object? a, Object? b) => e.lines(twoCols(a, b, w));
  final proforma = truthy(sale['proforma']) || number.startsWith('PF');
  // the drawer opens first: the cashier counts change while the receipt prints
  if (kick > 0) e.raw(drawerKick(kick));
  e.align('center');
  if (mark.isNotEmpty) e.lines(wrap(mark, w));
  e.bold(true);
  e.big(true);
  e.lines(wrap(truthy(s['name']) ? s['name'] : 'Pharmacy', w ~/ 2));
  e.big(false);
  e.bold(false);
  if (branchName.isNotEmpty) e.line(branchName);
  if (address.isNotEmpty) e.lines(wrap(address, w));
  if (truthy(s['phone'])) e.line('Tel: ${s['phone']}');
  if (truthy(s['tin'])) e.line('TIN: ${s['tin']}');
  if (proforma) e.boldLine('PROFORMA INVOICE');
  if (truthy(sale['training'])) e.boldLine('TRAINING - NOT A SALE');
  e.line('$number${when.isEmpty ? '' : ' - $when'}');
  e.line('${proforma ? 'Prepared by' : 'Served by'}: ${truthy(sale['cashier']) ? sale['cashier'] : sale['createdBy'] ?? ''}');
  if (sale['desk'] is Map) e.line('Token ${_text(rec(sale['desk'])['token'])} - dispensed by ${rec(sale['desk'])['by']}');
  if (truthy(sale['customerName']) && sale['customerName'] != 'Walk-in Customer') e.line('Customer: ${sale['customerName']}');
  e.align('left');
  e.line(rule);
  for (final i in recs(sale['items'])) {
    row(i['name'], m(num0(i['qty']) * num0(i['price'])));
    final pack = rec(i['pack']), alloc = recs(i['alloc']), first = alloc.firstOrNull ?? const {};
    final how = [
      i['pack'] is Map ? '${_text(pack['count'])} x ${pack['name']} (${_text(pack['size'])}) @ ${m(pack['price'])}' : '${_text(i['qty'])} x ${m(i['price'])}',
      if (alloc.length == 1 && truthy(first['batch'])) 'B/N ${first['batch']}',
      if (truthy(first['expiry'])) 'Exp ${date('${first['expiry']}')}',
    ];
    e.lines(wrap('  ${how.join(' - ')}', w));
    if (i['kit'] is Map) e.lines(wrap('  KIT - ${kitContents(i)}', w));
    if (i['directions'] is Map) {
      final d = rec(i['directions']), notes = d['notes'];
      final t = [d['dose'], d['freq'], if (truthy(d['days'])) 'for ${_text(d['days'])} days'].where(truthy).join(' ') + (notes is List && notes.isNotEmpty ? ' - ${notes.join(', ')}' : '');
      if (t.trim().isNotEmpty) e.lines(wrap('  $t', w));
    }
  }
  e.line(rule);
  final total = num0(sale['total']), paid = num0(sale['paid'] ?? sale['total']), tendered = num0(sale['tendered']), ins = sale['insurance'];
  final share = ins is Map ? num0(ins['share']) : 0.0, billed = share > 0 ? share : 0.0, unpaid = total - paid - billed;
  row('Subtotal', m(sale['subtotal']));
  if (num0(sale['discount']) > 0) row('Discount', '-${m(sale['discount'])}');
  for (final (l, v) in rewardLines(sale)) {
    row(l, '-${m(v)}');
  }
  if (num0(sale['tax']) > 0) row('Tax', m(sale['tax']));
  e.bold(true);
  row('TOTAL', m(total));
  e.bold(false);
  if (!proforma) {
    if (isSplit(sale)) {
      for (final p in recs(sale['payments'])) {
        row('Paid (${p['method']})', m(p['amount']));
      }
      if (tendered > paid) row('Change', m(tendered - paid));
    } else {
      final cash = sale['payment'] == 'Cash';
      row('Paid (${sale['payment'] ?? ''})', m(cash ? tendered : paid));
      if (cash && tendered > paid) row('Change', m(tendered - paid));
    }
    if (ins is Map) {
      row('${ins['insurer']} (${ins['scheme']})', m(billed));
      e.line('Member no. ${ins['memberNo']}');
    }
    if (unpaid > 0.005) row('Balance on credit', m(unpaid));
    final points = pointsLine(sale);
    if (points.isNotEmpty) e.lines(wrap(points, w));
  }
  final momo = rec(sale['momo']);
  if (truthy(momo['txid'])) row('${momo['provider'] == 'airtel' ? 'Airtel' : 'MoMo'} Ref', momo['txid']);
  if (truthy(momo['confirmed'])) {
    e.lines(wrap('Payment confirmed by the mobile network', w));
  } else if (truthy(momo['manual'])) {
    e.lines(wrap('Payment recorded by staff (transaction ID from the customer; not confirmed by the network)', w));
  }
  e.align('center');
  if (sale['status'] == 'refunded') e.boldLine('REFUNDED');
  if (truthy(sale['returnOf'])) e.boldLine('CREDIT NOTE for ${sale['returnOfNumber'] ?? ''}');
  // URA EFRIS: the fiscal document number, verification code and QR, or that they are still to come
  if (fiscal != null || (truthy(s['efrisOn']) && !proforma && !truthy(sale['training']) && !truthy(sale['returnOf']))) {
    final issued = fiscal?['status'] == 'issued';
    e.line(rule);
    if (issued) e.boldLine('URA EFRIS e-receipt${fiscal!['env'] == 'test' ? ' (TEST)' : ''}');
    for (final l in fiscal != null ? fiscalText(fiscal) : const ['Fiscal receipt pending (URA EFRIS)']) {
      e.lines(wrap(l, w));
    }
    if (issued && truthy(fiscal!['qr'])) e.qr(fiscal['qr'], paper <= 58 ? 4 : 5);
  }
  e.feed();
  if (number.isNotEmpty) e.barcode(number);
  final footer = proforma ? 'Prices valid for 7 days.' : '${s['receiptFooter'] ?? ''}';
  if (footer.isNotEmpty) e.lines(wrap(footer, w));
  e.align('left');
  cut ? e.cut() : e.feed(4);
  return e.bytes();
}

/// A short test page: the printer's name, the paper width and a ruler, so the width setting can be checked.
Uint8List testPageBytes({int paper = 80, String title = 'RxPOS test print', String detail = '', int kick = 0}) {
  final w = columnsFor(paper), e = Esc();
  if (kick > 0) e.raw(drawerKick(kick));
  e.align('center');
  e.boldLine(title);
  if (detail.isNotEmpty) e.lines(wrap(detail, w));
  e.line('$paper mm paper - $w characters a line');
  e.align('left');
  e.line(('1234567890' * (w / 10).ceil()).substring(0, w));
  e.line('-' * w);
  e.lines(twoCols('Paracetamol 500mg', '1,000', w));
  e.bold(true);
  e.lines(twoCols('TOTAL', '1,000', w));
  e.bold(false);
  e.align('center');
  e.line('If this page reads well, receipts will too.');
  e.align('left');
  e.cut();
  return e.bytes();
}
