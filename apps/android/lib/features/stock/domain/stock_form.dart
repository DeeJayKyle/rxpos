// The Add Stock form, ported from src/pages/Purchases.jsx. The form and its lines are kept as plain maps with the React
// app's field names, so a delivery draft saved on one app can be carried on in the other:
//   form  { supplierId, invoice, invoiceTotal?, date, dateRead?, paid, bankId, notes, markup, lines, draftId?, draftStartedAt?, poId? }
//   line  { key, productId ('' | '__new__' | id), name, form, qty, cost, total, price, auto, by ('unit' | 'total'),
//           batch, expiry, recvPack?, recvSize?, basePrice?, derived?, kept?, read?, barcode? }
// Numbers typed in the boxes are kept as text (as typed), like the React inputs.
import '../../../core/rules/show_date.dart' show formatDate;
import '../../../core/theme/line_colors.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/party.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/rules/dates.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/money.dart' show round;
import '../../../core/rules/packs.dart';
import '../../../core/rules/pricing.dart';
import '../../../core/rules/stock.dart';
import 'delivery.dart';

const newMedicine = '__new__';
const medicineForms = ['Tablets', 'Capsules', 'Syrups', 'Suspensions', 'Injectables', 'Creams', 'Ointments', 'Drops', 'Sachets', 'Devices', 'Surgicals', 'Others'];
const stockColumns = {'medicine': 'Medicine', 'qty': 'Qty', 'cost': 'Unit cost', 'total': 'Line total', 'price': 'New retail price', 'batch': 'Batch', 'expiry': 'Expiry'};

/// The saved column order (unknown names dropped, missing ones added at the end).
List<String> columnOrder(List<String>? saved) {
  final ok = [for (final c in saved ?? const <String>[]) if (stockColumns.containsKey(c)) c];
  return [...ok, ...stockColumns.keys.where((c) => !ok.contains(c))];
}

typedef Line = Map<String, Object?>;

double _n(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}'.trim()) ?? 0;
bool _blank(Object? v) => v == null || '$v'.trim().isEmpty;
String _r2(double n) => _txt(jsRound(n * 100) / 100);
String _txt(num n) => jsText(n);
String numOrBlank(Object? v) => _blank(v) || double.tryParse('$v') == null ? '' : _r2(_n(v));

/// Unit cost exactly as entered: a line typed as a total keeps total ÷ qty unrounded, so qty × cost = the total.
double unitCost(Line l) => l['by'] == 'total' && !_blank(l['total']) && _n(l['qty']) > 0 ? _n(l['total']) / _n(l['qty']) : _n(l['cost']);

/// Cost of one selling unit (a box's cost divided by the units in it).
double baseCost(Line l) => unitCost(l) / (_n(l['recvSize']) > 0 ? _n(l['recvSize']) : 1);

double lineTotal(Line l) => l['by'] == 'total' && !_blank(l['total']) ? _n(l['total']) : _n(l['qty']) * _n(l['cost']);

/// The delivery's total, rounded once to the currency's decimals.
double formTotal(Map<String, Object?> form, [int decimals = 0]) => round(lines(form).fold<double>(0, (a, l) => a + (_blank(l['productId']) ? 0 : lineTotal(l))), decimals);

List<Line> lines(Map<String, Object?> form) => [for (final l in (form['lines'] as List?) ?? const []) (l as Map).cast<String, Object?>()];

Line blankLine() => {'key': uid(), 'hue': nextHue(), 'productId': '', 'name': '', 'form': 'Tablets', 'qty': '1', 'cost': '', 'total': '', 'price': '', 'auto': true, 'by': 'unit', 'batch': '', 'expiry': ''};

Map<String, Object?> blankForm(PharmacySettings s) => {
      'supplierId': '', 'invoice': '', 'invoiceTotal': '', 'date': today(), 'paid': '', 'bankId': 'cash-drawer', 'notes': '', 'markup': _txt(s.retailMarkup), 'lines': [blankLine()],
    };

/// "New pack size…" in Received as.
const newPackChoice = '__pack__';

/// The price worked out from a cost at a markup (rounded to the pharmacy's price step).
double Function(double) priceAt(Object? markup, PharmacySettings s) => (cost) => markupPrice(cost, _n(markup), s.priceRound);

/// Apply an edit to a line. The person types the quantity and the LINE TOTAL; the unit cost is never typed (the owner's
/// choice, 2026-11-13): it is shown as line total ÷ quantity (per pack when received by a pack). A line starts with the
/// medicine's last cost, its total prefilled as last cost × quantity; when the quantity changes, a typed total keeps the
/// total and works out a new cost, otherwise the total follows quantity × that cost. A `cost` patch is only made by the
/// app itself (a scanned invoice, a change of pack). The retail price is never set automatically: a medicine already
/// in the list keeps its current price until a new one is typed (clearing it goes back to that price); a new medicine
/// has none until one is typed. Cost + markup is only offered ("Use …"). As src/pages/Purchases.jsx editLine.
Line editLine(Line l, Map<String, Object?> patch) {
  final n = {...l, ...patch};
  final qty = _n(n['qty']);
  if (patch.containsKey('total')) {
    n['by'] = 'total';
    n['cost'] = !_blank(patch['total']) && qty > 0 ? numOrBlank(_n(patch['total']) / qty) : '';
  } else if (patch.containsKey('cost')) {
    n['by'] = 'unit';
    n['total'] = !_blank(patch['cost']) ? numOrBlank(_n(patch['cost']) * qty) : '';
  } else if (patch.containsKey('qty')) {
    if (n['by'] == 'total' && !_blank(n['total'])) {
      n['cost'] = qty > 0 ? numOrBlank(_n(n['total']) / qty) : '';
    } else if (!_blank(n['cost'])) {
      n['total'] = numOrBlank(_n(n['cost']) * qty);
    }
  }
  if (patch.containsKey('price')) {
    n['auto'] = _blank(patch['price']); // true: no price typed
    n['derived'] = false;
    // cleared: a medicine already in the list goes back to its current price; a new one has none
    if (_blank(patch['price'])) n['price'] = _n(n['basePrice']) > 0 ? _txt(_n(n['basePrice'])) : '';
  }
  n.remove('reprice');
  return n;
}

/// The cost + markup price offered for a line (per selling unit, also when received by the box); 0 without a cost.
/// Only applied when the person taps "Use …".
double markupFor(Line l, Object? markup, PharmacySettings s) => baseCost(l) > 0 ? priceAt(markup, s)(baseCost(l)) : 0;

/// A line for a medicine already in the list: its last cost (the line total prefilled as cost × quantity) and its
/// current price (none when it has no price: the person types one), received in its largest pack when the pharmacy
/// receives in packs (the cost is then per pack).
Line lineFor(Product p, PharmacySettings s, {Map<String, Object?> extra = const {}}) {
  final k = receiveInPacks(s) && !extra.containsKey('recvPack') ? mainPack(p) : null;
  final l = <String, Object?>{
    ...blankLine(), 'productId': p.id, 'cost': p.cost > 0 ? numOrBlank(p.cost * (k?.size ?? 1)) : '', 'price': p.price > 0 ? _txt(p.price) : '', 'basePrice': p.price, 'derived': false,
    if (k != null) 'recvPack': k.name, if (k != null) 'recvSize': k.size,
    ...extra,
  };
  return {...l, 'total': !_blank(l['cost']) ? numOrBlank(_n(l['cost']) * _n(l['qty'])) : ''};
}

/// Deliveries as today's app keeps them: the newest first.
List<Rec> newestFirst(Iterable<Rec> purchases) => [...purchases]..sort((a, b) {
      final day = '${b['date'] ?? ''}'.compareTo('${a['date'] ?? ''}');
      return day != 0 ? day : '${b['number'] ?? ''}'.compareTo('${a['number'] ?? ''}');
    });

/// What was done last time with this supplier: the pack this medicine came in, and the markup used. [purchases] newest first.
({Rec? pack, Object? markup})? lastFrom(Iterable<Rec> purchases, String supplierId, [String? productId]) {
  if (supplierId.isEmpty) return null;
  for (final pu in purchases) {
    if (pu['supplierId'] != supplierId) continue;
    final it = productId == null ? null : recs(pu['items']).where((x) => x['productId'] == productId).firstOrNull;
    if (productId == null || it != null) return (pack: it == null || it['pack'] == null ? null : rec(it['pack']), markup: pu['markup']);
  }
  return null;
}

/// The pack this medicine came in last time from this supplier, when it still has it (the cost then per pack too).
Map<String, Object?> habitPack(Product p, Iterable<Rec> purchases, String supplierId) {
  final k = lastFrom(purchases, supplierId, p.id)?.pack, size = num0(k?['size']);
  return size > 1 && p.packs.any((x) => x.name == k!['name'] && x.size == size) ? {'recvPack': k!['name'], 'recvSize': size, if (p.cost != 0) 'cost': numOrBlank(p.cost * size)} : const {};
}

/// Lines of a purchase order (Reorder → Receive): its quantities and costs, in single units.
List<Line> linesFromPo(Map<String, Object?> po, Map<String, Product> byId, PharmacySettings s) => [
      for (final i in ((po['items'] as List?) ?? const []).cast<Map>())
        if (byId['${i['productId']}'] case final p?)
          lineFor(p, s, extra: {
            'qty': _txt(_n(i['qty'])), 'recvPack': '', 'recvSize': 1,
            if (_n(i['cost']) > 0) 'cost': numOrBlank(i['cost']), if (_n(i['cost']) > 0) 'total': numOrBlank(_n(i['cost']) * _n(i['qty'])),
          }),
    ];

/// What a line is called (a new medicine's typed name, else the medicine's).
String lineName(Line l, Map<String, Product> byId) =>
    l['productId'] == newMedicine ? '${l['name'] ?? ''}'.trim().replaceAll(RegExp(r'\s+'), ' ') : byId['${l['productId']}']?.name ?? '${l['name'] ?? ''}';

/// A scanned line still to check (src/drafts.ts): no medicine yet, or something to check, until the person ticks "Checked".
bool needsCheck(Line l) {
  final r = l['read'];
  return r is Map && !truthy(r['ok']) && (_blank(l['productId']) || ((r['check'] as List?)?.isNotEmpty ?? false) || truthy(r['unclear']));
}

/// How many lines of a scanned delivery still need a person's eye.
int toCheck(List<Line> ls) => ls.where(needsCheck).length;

/// The checks before receiving that need the person (the rest are in [receiveDelivery]): lines read off an invoice
/// still without a medicine; "checked" not ticked on a scanned invoice. Returns what to fix, or null.
String? checkForm(Map<String, Object?> form, {bool scanned = false, bool checked = false}) {
  final unpicked = lines(form).where((l) => l['read'] != null && _blank(l['productId']) && _n(l['qty']) > 0).length;
  if (unpicked > 0) {
    return 'Choose the medicine for $unpicked line${unpicked > 1 ? 's' : ''} read from the invoice, add ${unpicked > 1 ? 'them' : 'it'} as new, or remove ${unpicked > 1 ? 'them' : 'it'}';
  }
  final check = toCheck(lines(form));
  if (check > 0) return '$check line${check == 1 ? '' : 's'} still to check: compare ${check == 1 ? 'it' : 'each'} with the invoice and tap “Checked”';
  if (scanned && !checked) return 'Tick "I have checked every line against the invoice" before saving';
  return null;
}

/// Lines whose retail price is below their cost (asked before receiving).
List<String> belowCost(Map<String, Object?> form, Map<String, Product> byId) =>
    [for (final l in lines(form)) if (!_blank(l['productId']) && _n(l['price']) > 0 && _n(l['price']) < baseCost(l)) lineName(l, byId)];

/// Days a delivery date lies before [todayStr] when that is more than [days] (0 otherwise, or for an unreadable date),
/// as src/invoicedates.js oldDeliveryDays: a wrong date (often read off a scanned invoice) files the delivery away
/// from today's, so Add Stock asks before receiving with it.
const oldDeliveryDaysLimit = 3;
int oldDeliveryDays(String date, String todayStr, {int days = oldDeliveryDaysLimit}) {
  final re = RegExp(r'^\d{4}-\d{2}-\d{2}$');
  if (!re.hasMatch(date) || !re.hasMatch(todayStr)) return 0;
  final a = DateTime.tryParse('${date}T00:00:00Z'), b = DateTime.tryParse('${todayStr}T00:00:00Z');
  if (a == null || b == null) return 0;
  final n = b.difference(a).inDays;
  return n > days ? n : 0;
}

/// The form's lines as delivery lines.
List<DeliveryLine> deliveryLines(Map<String, Object?> form) => [
      for (final l in lines(form))
        if (!_blank(l['productId']))
          DeliveryLine(
            productId: l['productId'] == newMedicine ? null : '${l['productId']}',
            newName: l['productId'] == newMedicine ? '${l['name'] ?? ''}' : '',
            qty: _n(l['qty']), recvPack: '${l['recvPack'] ?? ''}', recvSize: _n(l['recvSize']) > 0 ? _n(l['recvSize']) : 1, unitCost: unitCost(l), newPack: l['newPack'] == true,
            price: _n(l['price']), batch: '${l['batch'] ?? ''}', expiry: '${l['expiry'] ?? ''}', form: '${l['form'] ?? 'Others'}', barcode: '${l['barcode'] ?? ''}',
            invoiceName: '${(l['read'] as Map?)?['name'] ?? ''}',
          ),
    ];

/// Receive the form: the delivery, a purchase order marked received, a draft removed.
Future<Map<String, Object?>> receiveForm(RecordStore store, Map<String, Object?> form, {required PharmacyData data, required String user, bool scanned = false, DateTime? now, void Function(Edit d)? also}) {
  final sup = data.suppliers.where((x) => x.id == form['supplierId']).firstOrNull;
  return receiveDelivery(store, lines: deliveryLines(form), products: data.byId, settings: data.settings, receivedBy: user, supplierId: sup?.id ?? '',
      supplierName: sup?.name ?? '', invoice: '${form['invoice'] ?? ''}', notes: '${form['notes'] ?? ''}', date: _blank(form['date']) ? null : '${form['date']}',
      paid: _blank(form['paid']) ? null : _n(form['paid']), bankId: '${form['bankId'] ?? 'cash-drawer'}', branchId: data.branch, now: now,
      poId: _blank(form['poId']) ? null : '${form['poId']}', draftId: _blank(form['draftId']) ? null : '${form['draftId']}', scanned: scanned, markup: _n(form['markup']), also: also);
}

/// An unfinished delivery as a draft record (the React app's deliveryDraft).
Map<String, Object?> deliveryDraft(Map<String, Object?> form, {required String id, required String userId, required String userName, required String branchId,
    String? supplierName, required double total, String? startedAt, Map<String, Object?>? scan}) {
  final keep = [for (final l in lines(form)) if (!_blank(l['productId']) || !_blank(l['name']) || l['read'] != null) l];
  final data = {...form, 'lines': keep}..remove('draftId')..remove('draftStartedAt');
  return {
    'id': id, 'kind': 'delivery', 'branchId': branchId, 'userId': userId, 'userName': userName, 'order': DateTime.now().millisecondsSinceEpoch,
    'startedAt': startedAt ?? DateTime.now().toUtc().toIso8601String(),
    'title': scan != null ? 'Scanned: ${supplierName ?? scan['supplier'] ?? 'invoice'}' : (supplierName == null || supplierName.isEmpty ? 'Delivery' : supplierName),
    'invoice': '${form['invoice'] ?? ''}', 'count': keep.length, 'total': total, 'data': data, 'scan': ?scan,
  };
}

/// Save the form as a draft (synced: finish it later or on another device).
Future<Map<String, Object?>> saveDeliveryDraft(RecordStore store, Map<String, Object?> form, {required PharmacyData data, required String userId, required String userName,
    Map<String, Object?>? scan, void Function(Edit d)? also}) async {
  if (!lines(form).any((l) => !_blank(l['productId']))) throw DeliveryProblem('Add at least one medicine before saving a draft');
  final sup = data.suppliers.where((x) => x.id == form['supplierId']).firstOrNull;
  final rec = deliveryDraft(form, id: _blank(form['draftId']) ? uid() : '${form['draftId']}', userId: userId, userName: userName, branchId: data.branch,
      supplierName: sup?.name, total: formTotal(form, data.settings.decimalPlaces), startedAt: _blank(form['draftStartedAt']) ? null : '${form['draftStartedAt']}', scan: scan);
  await store.update((d) {
    also?.call(d);
    d.put('drafts', rec);
  });
  return rec;
}

/// A draft carried on (Purchase History → Drafts → Continue): its form, with the draft's id to replace it.
Map<String, Object?> formFromDraft(Map<String, Object?> draft, PharmacySettings s) {
  final data = (draft['data'] as Map?)?.cast<String, Object?>() ?? const {};
  final ls = lines(data);
  return {
    ...blankForm(s), ...data, 'draftId': draft['id'], 'draftStartedAt': draft['startedAt'],
    'lines': ls.isEmpty ? [blankLine()] : [for (final l in ls) {...l, 'key': l['key'] ?? uid()}],
  };
}

/// Add a supplier from Add Stock (chosen at once); an existing one with the same name is chosen instead.
Future<({String id, bool existed})> addSupplier(RecordStore store, List<Supplier> suppliers, {required String name, String phone = '', String contact = '', String email = '',
    required String user, String branchId = mainBranch}) async {
  final clean = name.trim().replaceAll(RegExp(r'\s+'), ' ');
  if (clean.length < 2) throw DeliveryProblem("Type the supplier's name");
  final dup = suppliers.where((x) => x.name.trim().toLowerCase() == clean.toLowerCase()).firstOrNull;
  if (dup != null) return (id: dup.id, existed: true);
  final id = uid();
  await store.update((d) {
    d.put('suppliers', {'id': id, 'name': clean, 'contact': contact.trim(), 'phone': phone.trim(), 'email': email.trim(), 'address': ''});
    d.audit(user, 'Supplier added', '$clean (from Add Stock)', branchId);
  });
  return (id: id, existed: false);
}

/// Rename a medicine everywhere (the medicine list, the till, reports, every device).
Future<void> renameMedicine(RecordStore store, Product p, String typed, List<Product> all, {required String user, String branchId = mainBranch}) async {
  final name = typed.trim().replaceAll(RegExp(r'\s+'), ' ');
  if (name.length < 2) throw DeliveryProblem("Type the medicine's name");
  if (name == p.name) return;
  final dup = all.where((x) => x.id != p.id && x.name.trim().toLowerCase() == name.toLowerCase()).firstOrNull;
  if (dup != null) throw DeliveryProblem('"${dup.name}" is already in your medicine list');
  await store.update((d) {
    d.put('products', {...p.toRecord(), 'name': name});
    d.audit(user, 'Medicine renamed', '${p.name} → $name', branchId);
  });
}

/// YYYY-MM-DD shown in the device's format.
String showDate(String iso, String format) => formatDate(iso, format);

