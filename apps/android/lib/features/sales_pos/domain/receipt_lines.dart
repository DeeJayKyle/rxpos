// What a receipt says, line by line (src/pages/Sales.tsx Receipt and FiscalBlock): the receipt on the screen and its PDF
// both draw these, so they never differ. A return (credit note) shows what was paid back; a sale with returns lists them.
import '../../../core/data/record_store.dart';
import '../../../core/entities/settings.dart';
import '../../../core/printing/escpos.dart' show fiscalText;
import '../../../core/rules/js.dart';
import '../../../core/rules/kits.dart';
import '../../../core/rules/loyalty.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/returns.dart';
import '../../../core/rules/show_date.dart';
import '../../../core/rules/stock.dart' show mainBranch;
import '../../../core/rules/tax.dart';
import '../../../core/rules/tenders.dart';

/// What the receipt needs besides the sale itself.
typedef ReceiptExtras = ({String branch, String address, List<Rec> returns, Rec? fiscal});
const ReceiptExtras noExtras = (branch: '', address: '', returns: [], fiscal: null);

Future<ReceiptExtras> receiptExtras(RecordStore store, Rec sale) async {
  final branches = await store.rows('branches'), id = '${sale['id'] ?? ''}';
  final b = branches.length > 1 ? branches.where((b) => b['id'] == (truthy(sale['branchId']) ? sale['branchId'] : mainBranch)).firstOrNull : null;
  return (
    branch: '${b?['name'] ?? ''}', address: '${b?['address'] ?? ''}',
    returns: id.isEmpty || truthy(sale['returnOf']) ? const <Rec>[] : returnsOf(sale, await store.where('sales', 'returnOf', id)),
    fiscal: id.isEmpty ? null : await store.get('fiscal', id),
  );
}

/// An insurer's share of a sale, and what the client still owes (shown even after a refund).
double billedOf(Rec sale) {
  final v = num0(rec(sale['insurance'])['share']);
  return v > 0 ? v : 0;
}

double paidOf(Rec sale) => num0(sale['paid'] ?? sale['total']);
double unpaidOf(Rec sale) => num0(sale['total']) - paidOf(sale) - billedOf(sale);
bool isProforma(Rec sale) => truthy(sale['proforma']) || '${sale['number'] ?? ''}'.startsWith('PF');
bool _named(Rec sale) => truthy(sale['customerName']) && sale['customerName'] != 'Walk-in Customer';

/// How a medicine is taken, as written on the line ('' without directions).
String directionsText(Rec item) {
  final d = rec(item['directions']), notes = d['notes'];
  if (d.isEmpty) return '';
  return [d['dose'], d['freq'], if (truthy(d['days'])) 'for ${_n(d['days'])} days'].where(truthy).join(' ') + (notes is List && notes.isNotEmpty ? ' · ${notes.join(', ')}' : '');
}

String _n(Object? v) => v is num ? jsText(v) : '${v ?? ''}';

enum ReceiptKind { title, center, tag, rule, row, item, note, barcode, qr }

/// One line. [a] the words, [b] the amount beside them; an item's [more] are the smaller lines under it.
class ReceiptLine {
  const ReceiptLine(this.kind, [this.a = '', this.b = '', this.more = const [], this.strong = false]);
  final ReceiptKind kind;
  final String a, b;
  final List<String> more;
  final bool strong;
}

List<ReceiptLine> receiptLines(Rec sale, PharmacySettings st, [ReceiptExtras x = noExtras]) {
  final s = st.raw;
  String fmt(num n) => formatMoney(n, currency: st.currency, decimals: st.decimalPlaces);
  ReceiptLine row(String a, String b, {bool strong = false}) => ReceiptLine(ReceiptKind.row, a, b, const [], strong);
  const rule = ReceiptLine(ReceiptKind.rule);
  ReceiptLine c(String t) => ReceiptLine(ReceiptKind.center, t);
  ReceiptLine tag(String t) => ReceiptLine(ReceiptKind.tag, t);
  final pf = isProforma(sale), ret = truthy(sale['returnOf']), split = isSplit(sale), momo = rec(sale['momo']), ins = rec(sale['insurance']);
  final total = num0(sale['total']), paid = paidOf(sale), tendered = num0(sale['tendered']), unpaid = unpaidOf(sale), cash = sale['payment'] == 'Cash';
  final f = x.fiscal, address = x.address.isNotEmpty ? x.address : st.address;
  return [
    ReceiptLine(ReceiptKind.title, st.name),
    if (x.branch.isNotEmpty) c(x.branch),
    if (address.isNotEmpty) c(address),
    if (st.phone.isNotEmpty) c('Tel: ${st.phone}'),
    if (truthy(s['tin'])) c('TIN: ${s['tin']}'),
    if (pf) tag('PROFORMA INVOICE'),
    if (truthy(sale['training'])) tag('TRAINING - NOT A SALE'),
    if (ret) ...[tag('RETURN · CREDIT NOTE'), c('Return of ${sale['returnOfNumber']}')],
    c('${sale['number'] ?? ''} · ${showDateTime(sale['date'])}'),
    c('${pf ? 'Prepared by' : 'Served by'}: ${truthy(sale['cashier']) ? sale['cashier'] : sale['createdBy'] ?? ''}'),
    if (sale['desk'] is Map) c('Token ${_n(rec(sale['desk'])['token'])} · dispensed by ${rec(sale['desk'])['by']}'),
    if (_named(sale)) c('Customer: ${sale['customerName']}'),
    rule,
    for (final i in recs(sale['items']))
      () {
        final pack = rec(i['pack']), alloc = recs(i['alloc']), first = alloc.firstOrNull ?? const {}, mark = lineMark(sale, i), take = directionsText(i);
        return ReceiptLine(ReceiptKind.item, '${i['name'] ?? ''}', '${fmt(num0(i['qty']) * num0(i['price']))}${mark.isEmpty ? '' : ' $mark'}', [
          [
            pack.isNotEmpty ? '${_n(pack['count'])} × ${pack['name']} (${_n(pack['size'])}) @ ${fmt(num0(pack['price']))}' : '${_n(i['qty'])} × ${fmt(num0(i['price']))}',
            if (alloc.length == 1 && truthy(first['batch'])) 'B/N ${first['batch']}',
            if (truthy(first['expiry'])) 'Exp ${showDate(first['expiry'])}',
          ].join(' · '),
          if (i['kit'] is Map) 'KIT · ${kitContents(i)}',
          if (take.isNotEmpty) take,
        ]);
      }(),
    rule,
    row('Subtotal', fmt(num0(sale['subtotal']))),
    if (num0(sale['discount']) > 0) row('Discount', '-${fmt(num0(sale['discount']))}'),
    for (final (l, v) in rewardLines(sale)) row(l, '-${fmt(v)}'),
    for (final (l, v) in receiptVatRows(sale, fmt)) row(l, v),
    row('TOTAL', fmt(total), strong: true),
    if (!pf) ...[
      if (pointsLine(sale).isNotEmpty) ReceiptLine(ReceiptKind.note, pointsLine(sale)),
      if (ret) ...[
        for (final p in split ? recs(sale['payments']) : [<String, Object?>{'method': sale['payment'], 'amount': paid}])
          if (num0(p['amount']) != 0 && p['type'] != 'credit') row('Paid back (${p['method']})', fmt(-num0(p['amount']))),
        if (unpaid < -0.005) row('Taken off the balance on credit', fmt(-unpaid)),
      ] else if (split) ...[
        for (final p in recs(sale['payments'])) row(p['type'] == 'credit' ? 'On credit' : 'Paid (${p['method']})', fmt(num0(p['amount']))),
        if (tendered > paid) row('Change', fmt(tendered - paid)),
      ] else ...[
        row('Paid (${sale['payment'] ?? ''})', fmt(cash ? tendered : paid)),
        if (cash && tendered > paid) row('Change', fmt(tendered - paid)),
      ],
      if (ins.isNotEmpty) ...[row('${ins['insurer']} (${ins['scheme']})', fmt(billedOf(sale))), ReceiptLine(ReceiptKind.note, 'Member no. ${ins['memberNo']}')],
      if (!split && unpaid > 0.005) row('Balance on credit', fmt(unpaid)),
      for (final r in x.returns) row('Returned ${r['number']}${truthy(r['date']) ? ' · ${showDate(r['date'])}' : ''}', fmt(num0(r['total']))),
    ],
    if (truthy(momo['txid'])) row('${momo['provider'] == 'airtel' ? 'Airtel' : 'MoMo'} Ref', '${momo['txid']}'),
    if (truthy(momo['confirmed']))
      const ReceiptLine(ReceiptKind.note, 'Payment confirmed by the mobile network')
    else if (truthy(momo['manual']))
      const ReceiptLine(ReceiptKind.note, 'Payment recorded by staff (transaction ID from the customer; not confirmed by the network)'),
    if (sale['status'] == 'refunded') tag('REFUNDED'),
    if (!pf && !truthy(sale['training'])) ..._fiscal(sale, st, f),
    if (truthy(sale['number'])) ReceiptLine(ReceiptKind.barcode, '${sale['number']}'),
    c(pf ? 'Prices valid for 7 days.' : '${s['receiptFooter'] ?? ''}'),
  ].where((l) => l.kind != ReceiptKind.center || l.a.isNotEmpty).toList();
}

/// The sale's URA EFRIS fiscal receipt (written by the cloud only), or that it is still to come.
List<ReceiptLine> _fiscal(Rec sale, PharmacySettings st, Rec? f) {
  const rule = ReceiptLine(ReceiptKind.rule);
  if (f == null && (!truthy(st.raw['efrisOn']) || truthy(sale['returnOf']))) return const [];
  final test = f?['env'] == 'test' ? ' (TEST)' : '', cn = rec(f?['creditNote']);
  ReceiptLine c(String t) => ReceiptLine(ReceiptKind.center, t);
  if (f?['kind'] == 'credit') return [rule, ReceiptLine(ReceiptKind.tag, 'URA EFRIS credit note$test'), for (final l in fiscalText(f)) c(l)];
  if (f?['status'] == 'failed') return [c('Not fiscalised: ${f!['error'] ?? ''}')];
  if (f?['status'] != 'issued') return [c('URA EFRIS fiscal receipt pending: reprint this receipt once the till is online.')];
  return [
    rule,
    ReceiptLine(ReceiptKind.tag, 'URA EFRIS e-receipt$test'),
    for (final l in fiscalText(f)) c(l),
    if (cn.isNotEmpty && !truthy(cn['fdn'])) c('Credit note: ${cn['status'] == 'pending' ? 'waiting for URA approval' : cn['status']}${truthy(cn['error']) ? ' · ${cn['error']}' : ''}'),
    if (truthy(f!['qr'])) ReceiptLine(ReceiptKind.qr, '${f['qr']}'),
  ];
}

/// The receipt as plain text for WhatsApp or SMS (receiptText). [mark]: the test build's last line.
String receiptText(Rec sale, PharmacySettings st, {Rec? fiscal, String mark = ''}) {
  String fmt(num n) => formatMoney(n, currency: st.currency, decimals: st.decimalPlaces);
  final ins = rec(sale['insurance']), discount = num0(sale['discount']), points = pointsLine(sale);
  const rule = '--------------------------------';
  return [
    '*${st.name.isEmpty ? 'Pharmacy' : st.name}*',
    if (st.address.isNotEmpty) st.address,
    if (st.phone.isNotEmpty) 'Tel: ${st.phone}',
    'Receipt ${sale['number']} · ${showDateTime(sale['date'])}',
    if (_named(sale)) 'Customer: ${sale['customerName']}',
    rule,
    for (final i in recs(sale['items'])) ...[
      '${_n(i['qty'])} × ${i['name']} — ${fmt(num0(i['qty']) * num0(i['price']))}${lineMark(sale, i).isEmpty ? '' : ' ${lineMark(sale, i)}'}',
      if (i['kit'] is Map) '  ${kitContents(i)}',
    ],
    rule,
    if (discount > 0 || truthy(sale['rewards'])) 'Subtotal: ${fmt(num0(sale['subtotal']))}',
    if (discount > 0) 'Discount: -${fmt(discount)}',
    for (final (l, v) in rewardLines(sale)) '$l: -${fmt(v)}',
    for (final (l, v) in receiptVatRows(sale, fmt)) '$l: $v',
    '*TOTAL: ${fmt(num0(sale['total']))}*',
    truthy(sale['returnOf']) ? 'Return of ${sale['returnOfNumber']} · paid back (${payLabel(sale)}): ${fmt(-paidOf(sale))}' : 'Paid (${payLabel(sale)}): ${fmt(paidOf(sale))}',
    if (ins.isNotEmpty) '${ins['insurer']} (${ins['scheme']}, member ${ins['memberNo']}): ${fmt(billedOf(sale))}',
    if (unpaidOf(sale) > 0.005) 'Balance: ${fmt(unpaidOf(sale))}',
    if (points.isNotEmpty) points,
    if (fiscal != null) ...['', 'URA EFRIS e-receipt', ...fiscalText(fiscal)],
    '',
    truthy(st.raw['receiptFooter']) ? '${st.raw['receiptFooter']}' : 'Thank you. Get well soon!',
    if (mark.isNotEmpty) mark,
  ].join('\n');
}
