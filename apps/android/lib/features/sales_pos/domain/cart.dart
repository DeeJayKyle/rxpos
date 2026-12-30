// The sale being rung up, and turning it into a sale record with its stock movements: ported from src/pages/POS.jsx
// (add, choosePack, setCount, totals, checkout / finalize). Pure, so the rules are tested without the screen.
import '../../../core/data/json_fields.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/product.dart';
import '../../../core/entities/settings.dart';
import '../../../core/rules/cashier_desk.dart' show deskSales;
import '../../../core/rules/branch_rules.dart';
import '../../../core/rules/fefo.dart';
import '../../../core/rules/insurance.dart';
import '../../../core/rules/js.dart' show Rec, jsRound, num0;
import '../../../core/rules/kits.dart';
import '../../../core/rules/dates.dart' show today;
import '../../../core/rules/ids.dart';
import '../../../core/rules/loyalty.dart';
import '../../../core/rules/money.dart';
import '../../../core/rules/packs.dart';
import '../../../core/rules/stock.dart';
import '../../../core/rules/tax.dart' as vat;
import '../../../core/rules/tenders.dart';

const cashDrawer = 'cash-drawer';
const walkIn = 'walk-in';

/// A line sold by the pack: [size] units per pack at [price] per pack.
class LinePack {
  const LinePack({required this.name, required this.size, required this.price});
  final String name;
  final double size, price;
  Map<String, Object?> toJson() => {'name': name, 'size': numOut(size), 'price': numOut(price)};
  factory LinePack.fromJson(Map<String, Object?> j) =>
      LinePack(name: '${j['name']}', size: (j['size'] as num).toDouble(), price: (j['price'] as num).toDouble());
}

/// 1.10 a kit on the sale (src/pages/POS.jsx kitLine): what it holds per kit, after this sale's swaps. Stored with a
/// held sale exactly as the React app stores it, so a held kit sale carries on in either app.
class KitLine {
  const KitLine({required this.icon, required this.color, this.warning = '', this.ack = false, this.services = const [], required this.components, this.swaps = const {}});
  final String icon, color, warning;
  final bool ack;
  /// [{name, price, cost}]
  final List<Map<String, Object?>> services;
  /// per kit: [{productId, name, qty, cost, swappedFrom?, swappedFromName?}]
  final List<Map<String, Object?>> components;
  /// this sale's substitutions: {productId: substituteId}
  final Map<String, String> swaps;
  Map<String, Object?> toJson() => {'icon': icon, 'color': color, 'warning': warning, 'ack': ack, 'services': services, 'components': components};
  factory KitLine.fromJson(Map<String, Object?> j, Object? swaps) => KitLine(
    icon: '${j['icon'] ?? 'package'}', color: '${j['color'] ?? '#be185d'}', warning: '${j['warning'] ?? ''}', ack: j['ack'] == true,
    services: [for (final x in (j['services'] is List ? j['services'] as List : const [])) if (x is Map) x.cast<String, Object?>()],
    components: [for (final x in (j['components'] is List ? j['components'] as List : const [])) if (x is Map) x.cast<String, Object?>()],
    swaps: swaps is Map ? {for (final e in swaps.entries) '${e.key}': '${e.value}'} : const {},
  );
}

/// One line of the sale. [qty] is always in single units; [price] is per unit.
class CartLine {
  const CartLine({
    required this.id,
    required this.name,
    required this.price,
    required this.cost,
    required this.qty,
    required this.max,
    this.pack,
    this.rx = false,
    this.controlled = false,
    this.directions,
    this.allowExpired = false,
    this.expiredReason = '',
    this.preferBatch,
    this.kit,
    this.acked = false,
    this.taxCategory,
    this.clearance,
  });

  /// A short-expiry offer given on this line: {pct, by, was} (core/rules/clearance.dart). Any other price change ends it.
  final Rec? clearance;

  /// The medicine's own VAT category (core/rules/tax.dart); null: the pharmacy's default.
  final String? taxCategory;

  /// 1.10 a kit line (one per kit: [qty] counts kits), and whether its warning was ticked as given
  final KitLine? kit;
  final bool acked;

  final String id, name;
  /// step 21: the batch of a scanned pack, sold from first (core/rules/gs1.dart)
  final String? preferBatch;
  final double price, cost, qty, max;
  final LinePack? pack;
  final bool rx, controlled;

  /// dosage directions for the label: dose, freq, days, notes (list), patient (as the React app stores them)
  final Map<String, Object?>? directions;

  /// expired stock may be sold on this line (only with a reason, recorded in the audit log)
  final bool allowExpired;
  final String expiredReason;

  /// One step of the − / + buttons: a whole pack, or one unit.
  double get step => pack?.size ?? 1;
  double get count => qty / step;
  double get total => lineTotal(price: price, qty: qty);

  CartLine copyWith({
    double? price,
    double? qty,
    LinePack? pack,
    bool clearPack = false,
    Map<String, Object?>? directions,
    bool clearDirections = false,
    bool? allowExpired,
    String? expiredReason,
    double? max,
    String? preferBatch,
    KitLine? kit,
    bool? acked,
    bool? rx,
    bool? controlled,
    Rec? clearance,
  }) => CartLine(
    id: id,
    name: name,
    price: price ?? this.price,
    cost: cost,
    qty: qty ?? this.qty,
    max: max ?? this.max,
    pack: clearPack ? null : (pack ?? this.pack),
    rx: rx ?? this.rx,
    controlled: controlled ?? this.controlled,
    directions: clearDirections ? null : (directions ?? this.directions),
    allowExpired: allowExpired ?? this.allowExpired,
    expiredReason: expiredReason ?? this.expiredReason,
    preferBatch: preferBatch ?? this.preferBatch,
    kit: kit ?? this.kit,
    acked: acked ?? this.acked,
    taxCategory: taxCategory,
    clearance: clearance ?? (price == null ? this.clearance : null),
  );

  Map<String, Object?> toJson() => {
    'id': id,
    'name': name,
    'price': price,
    'cost': cost,
    'qty': qty,
    'max': max,
    if (pack != null) 'pack': pack!.toJson(),
    'rx': rx,
    'controlled': controlled,
    if (directions != null) 'directions': directions,
    if (allowExpired) 'allowExpired': true,
    if (expiredReason.isNotEmpty) 'expiredReason': expiredReason,
    'taxCategory': ?taxCategory,
    'clearance': ?clearance,
    if (kit != null) ...{'kit': kit!.toJson(), 'swaps': kit!.swaps, 'acked': acked},
  };
  factory CartLine.fromJson(Map<String, Object?> j) => CartLine(
    id: '${j['id']}',
    name: '${j['name']}',
    price: (j['price'] as num).toDouble(),
    cost: ((j['cost'] as num?) ?? 0).toDouble(),
    qty: (j['qty'] as num).toDouble(),
    max: ((j['max'] as num?) ?? 0).toDouble(),
    pack: j['pack'] is Map ? LinePack.fromJson((j['pack'] as Map).cast<String, Object?>()) : null,
    rx: j['rx'] == true,
    controlled: j['controlled'] == true,
    directions: (j['directions'] as Map?)?.cast<String, Object?>(),
    allowExpired: j['allowExpired'] == true,
    expiredReason: '${j['expiredReason'] ?? ''}',
    kit: j['kit'] is Map ? KitLine.fromJson((j['kit'] as Map).cast<String, Object?>(), j['swaps']) : null,
    acked: j['acked'] == true,
    taxCategory: j['taxCategory'] as String?,
    clearance: (j['clearance'] as Map?)?.cast<String, Object?>(),
  );
}

/// Units of each medicine the sale needs: plain lines by their quantity, kit lines by their components × kits
Map<String, double> basketDemand(Iterable<CartLine> lines) {
  final m = <String, double>{};
  for (final l in lines) {
    if (l.kit != null) {
      for (final c in l.kit!.components) {
        final id = '${c['productId']}';
        m[id] = (m[id] ?? 0) + ((c['qty'] as num?)?.toDouble() ?? 0) * l.qty;
      }
    } else {
      m[l.id] = (m[l.id] ?? 0) + l.qty;
    }
  }
  return m;
}

/// The kit's line for this sale, from what it is now ([v], with its swaps)
CartLine kitCartLine(KitView v, {required bool wholesale, required double most, Map<String, String> swaps = const {}, Map<String, String> names = const {}}) => CartLine(
  id: v.id, name: v.name, price: wholesale ? v.wholesale : v.price, cost: v.cost, qty: 1, max: most, rx: v.rx, controlled: v.controlled, taxCategory: v.rec['taxCategory'] as String?,
  kit: KitLine(
    icon: v.icon, color: v.color, warning: v.warning, ack: v.ack, swaps: swaps,
    services: [for (final x in v.services) {'name': x.name, 'price': numOut(x.price), 'cost': numOut(x.cost)}],
    components: [
      for (final c in v.components)
        {'productId': c.productId, 'name': c.name, 'qty': numOut(c.qty), 'cost': numOut(c.cost),
          if (c.swappedFrom.isNotEmpty) ...{'swappedFrom': c.swappedFrom, 'swappedFromName': names[c.swappedFrom] ?? ''}},
    ],
  ),
);

/// How many of kit [v] this sale can hold, after what its other lines already take
double kitMost(KitView v, List<CartLine> cart) {
  if (v.canMake == null) return double.infinity;
  final others = basketDemand(cart.where((l) => l.id != v.id));
  var most = v.canMake!.toDouble();
  for (final c in v.components) {
    final n = ((c.have - (others[c.productId] ?? 0) + 1e-9) / c.qty).floorToDouble();
    if (n < most) most = n;
  }
  return most < 0 ? 0 : most;
}

/// A kit that can't be made for this sale: [component] is the part that is short (offer a swap for it), null when
/// nothing can be swapped (a medicine in the kit was deleted)
class KitShort implements Exception {
  KitShort(this.message, this.component);
  final String message;
  final KitComponent? component;
  @override
  String toString() => message;
}

/// One more of kit [v] (a new line, or one more on its line). Throws [KitShort] when the stock can't make it.
List<CartLine> addKitToCart(List<CartLine> cart, KitView v, {required bool wholesale, Map<String, String> names = const {}}) {
  final i = cart.indexWhere((l) => l.id == v.id);
  final most = kitMost(v, cart);
  final want = (i >= 0 ? cart[i].qty : 0) + 1;
  if (most < want) {
    final c = v.short.firstOrNull;
    final what = kitShortText(v);
    if (c != null && !c.missing) throw KitShort('${v.name}: ${what.isEmpty ? 'not enough stock' : what}. Swap it for another medicine for this sale, or sell fewer kits.', c);
    throw KitShort('${v.name}: ${most <= 0 ? 'none can be made' : 'only ${formatQty(most)} can be made'} (${what.isEmpty ? 'not enough stock' : what})', null);
  }
  if (i >= 0) return [...cart]..[i] = cart[i].copyWith(qty: want.toDouble(), max: most);
  return [...cart, kitCartLine(v, wholesale: wholesale, most: most, names: names)];
}

/// Swap one of a kit's medicines ([from], the kit's own) for [to] on this sale only (recommendation 3; [to] == [from]
/// puts it back). [rec]: the kit record; [now] works out the kit with swaps. Throws [CartProblem] when still short.
List<CartLine> swapKitPartIn(List<CartLine> cart, Map<String, Object?> rec, String from, String to,
    {required KitView Function(Map<String, String> swaps) now, required bool wholesale, Map<String, String> names = const {}}) {
  final id = '${rec['id']}';
  final i = cart.indexWhere((l) => l.id == id);
  final line = i >= 0 ? cart[i] : null;
  final swaps = {...?line?.kit?.swaps};
  if (to == from) {
    swaps.remove(from);
  } else {
    swaps[from] = to;
  }
  final v = now(swaps);
  final most = kitMost(v, cart);
  if (most < (line?.qty ?? 1)) throw CartProblem('Still not enough: ${kitShortText(v).isEmpty ? 'not enough stock' : kitShortText(v)}');
  final next = kitCartLine(v, wholesale: wholesale, most: most, swaps: swaps, names: names)
      .copyWith(qty: line?.qty ?? 1, price: line?.price, acked: line?.acked ?? false);
  return line == null ? [...cart, next] : ([...cart]..[i] = next);
}

/// All remaining stock of a medicine has expired: it can be sold only with a recorded reason.
class OnlyExpiredLeft implements Exception {
  OnlyExpiredLeft(this.name);
  final String name;
  @override
  String toString() => 'All remaining $name stock has expired.';
}

/// Why something cannot be done (shown to the cashier as it is).
class CartProblem implements Exception {
  CartProblem(this.message);
  final String message;
  @override
  String toString() => message;
}

/// The price of one unit: wholesale when it has one, else the branch's own retail price, else the usual one.
double priceOf(Product p, {required bool wholesale, Rec settings = const {}, String branchId = mainBranch}) =>
    wholesale && p.wholesale > 0 ? p.wholesale : retailAt({...p.raw, 'price': p.price}, branchId, settings);

String _units(Product p) => '${p.unit.isEmpty ? 'unit' : p.unit.toLowerCase()}s';

/// Add one of [p] (one more unit or pack if it is already in the sale). A new line starts on the unit set for the
/// medicine (Selling units), else retail in units and wholesale in whole packs as the pharmacy chose; one not sold loose
/// starts on its smallest pack, and is refused when no whole one is in stock.
/// [sellable] is the stock that has not expired; past it, [expiredReason] must be given (the pharmacist's reason).
List<CartLine> addToCart(
  List<CartLine> cart,
  Product p, {
  required double stock,
  required bool wholesale,
  required PharmacySettings settings,
  double? sellable,
  String? expiredReason,
  String branchId = mainBranch,
}) {
  if (stock <= 0) throw CartProblem('${p.name} is out of stock');
  final i = cart.indexWhere((l) => l.id == p.id);
  final inCart = i >= 0 ? cart[i] : null;
  final asked = (inCart?.qty ?? 0) + (inCart?.step ?? 1);
  if (inCart != null && asked > stock) throw CartProblem('Only ${formatQty(stock)} ${_units(p)} of ${p.name} in stock');
  final allowed = (inCart?.allowExpired ?? false) || (expiredReason ?? '').trim().isNotEmpty;
  // asked only when what is added now must come from expired batches
  if (!allowed && sellable != null && asked > sellable) throw OnlyExpiredLeft(p.name);
  CartLine mark(CartLine l) => allowed && !l.allowExpired ? l.copyWith(allowExpired: true, expiredReason: expiredReason!.trim()) : l;
  if (inCart != null) return [...cart]..[i] = mark(inCart.copyWith(qty: asked));
  final k = startPack(p, settings, stock, wholesale: wholesale), packs = packsOf(p);
  if (k == null && !soldLoose(p) && packs.isNotEmpty) {
    throw CartProblem('${p.name} is sold only by ${packs.map((x) => x.name.toLowerCase()).join(' or ')}: not a whole one in stock (${formatQty(stock)} ${_units(p)})');
  }
  final unit = priceOf(p, wholesale: wholesale, settings: settings.raw, branchId: branchId);
  final first = CartLine(id: p.id, name: p.name, price: unit, cost: p.cost, qty: 1, max: stock, rx: p.rx, controlled: p.controlled, taxCategory: p.raw['taxCategory'] as String?);
  if (k == null) return [...cart, mark(first)];
  final pp = packPrice(k, unit, wholesale: wholesale);
  return [...cart, mark(first.copyWith(pack: LinePack(name: k.name, size: k.size, price: pp), price: pp / k.size, qty: k.size))];
}

double _most(CartLine l) => (l.max / l.step + 1e-9).floorToDouble();

/// What to say when [count] units or packs are more than there are ('' when they are not).
String countWarning(CartLine l, double count) {
  final most = _most(l);
  if (count <= most) return '';
  if (l.kit != null) return 'Only ${formatQty(most)} ${l.name} can be made from the stock';
  return 'Only ${formatQty(most)} ${l.pack == null ? '' : '${l.pack!.name.toLowerCase()}${most == 1 ? '' : 's'} '}in stock';
}

/// Set a line to [count] units or packs, kept between 1 and what is in stock (say [countWarning] when it was more).
CartLine setCount(CartLine l, double count) {
  final most = _most(l) < 1 ? 1.0 : _most(l), n = jsRound(count).toDouble();
  return l.copyWith(qty: (n < 1 ? 1.0 : n > most ? most : n) * l.step);
}

/// Single units are offered for this medicine: it has no packs, or it is sold loose (Selling units).
bool offersSingles(Product p) => packsOf(p).isEmpty || soldLoose(p);

/// Sell a line by [pack] (a pack of the medicine) or by single units (null).
CartLine choosePack(CartLine l, Product p, Pack? pack, {required bool wholesale, Rec settings = const {}, String branchId = mainBranch}) {
  final unit = priceOf(p, wholesale: wholesale, settings: settings, branchId: branchId);
  if (pack == null) {
    if (!soldLoose(p)) throw CartProblem("${p.name} isn't sold as single ${_units(p)} (Selling units)");
    final q = l.qty < l.max ? l.qty : l.max;
    return l.copyWith(clearPack: true, price: unit, qty: q < 1 ? 1 : q);
  }
  if (pack.size > l.max) throw CartProblem('Not a whole ${pack.name.toLowerCase()} in stock (${formatQty(l.max)} left)');
  final pp = packPrice(pack, unit, wholesale: wholesale);
  return l.copyWith(pack: LinePack(name: pack.name, size: pack.size, price: pp), price: pp / pack.size, qty: pack.size);
}

/// The sale's figures, each rounded once (src/pages/POS.jsx).
class Totals {
  const Totals({required this.subtotal, required this.discount, required this.tax, required this.total, this.lines = const [], this.breakdown = const [], this.rewards = noRewards});
  final double subtotal, discount, tax, total;

  /// What the client's points and voucher take off, before tax and apart from the discount.
  final Rewards rewards;

  /// Each line's VAT category and VAT, and the sale's VAT by category (saved on the sale).
  final List<vat.TaxLine> lines;
  final List<Rec> breakdown;
}

/// What a sale's points and voucher take off (core/rules/loyalty.dart applyRewards).
typedef Rewards = ({int points, double pointsValue, double voucherValue, double total});
const Rewards noRewards = (points: 0, pointsValue: 0, voucherValue: 0, total: 0);

Totals totalsOf(List<CartLine> cart, {required double discount, required PharmacySettings settings, int points = 0, Rec? voucher}) {
  final d = settings.decimalPlaces;
  final subtotal = cartSubtotal([for (final l in cart) (price: l.price, qty: l.qty, discount: 0)], d);
  final given = round(discount, d);
  final disc = given < 0 ? 0.0 : given < subtotal ? given : subtotal; // a negative discount would raise the total
  final rw = points > 0 || voucher != null ? applyRewards(amount: subtotal - disc, points: points, voucher: voucher, cfg: loyaltyOf(settings.raw), decimals: d) : noRewards;
  // VAT line by line: exempt and zero-rated medicines carry none (src/pages/POS.tsx vat)
  final t = vat.saleTax([
    for (final l in cart) {'price': l.price, 'qty': l.qty, 'taxCategory': vat.categoryOf({'taxCategory': l.taxCategory}, settings.raw)},
  ], discount: disc + rw.total, standardRate: settings.taxRate, decimals: d);
  return Totals(subtotal: subtotal, discount: disc, tax: t.tax, total: round(subtotal - disc - rw.total + t.tax, d), lines: t.lines, breakdown: t.breakdown, rewards: rw);
}

/// The controlled-drugs register entry for a sale (patient, prescriber and prescription).
class ControlledEntry {
  const ControlledEntry({required this.patient, this.idNo = '', required this.prescriber, this.prescriberReg = '', this.rxNo = ''});
  final String patient, idNo, prescriber, prescriberReg, rxNo;
  factory ControlledEntry.fromJson(Map<String, Object?> j) => ControlledEntry(patient: '${j['patient'] ?? ''}', idNo: '${j['idNo'] ?? ''}', prescriber: '${j['prescriber'] ?? ''}', prescriberReg: '${j['prescriberReg'] ?? ''}', rxNo: '${j['rxNo'] ?? ''}');
  Map<String, Object?> toJson() => {'patient': patient, 'idNo': idNo, 'prescriber': prescriber, 'prescriberReg': prescriberReg, 'rxNo': rxNo};
}

/// Step 8: a credit sale that takes a client over their credit limit (src/credit.js overLimit). Null when it does not,
/// or when the client has no limit. [owed]: what they owe before this sale; [adds]: what this sale puts on credit.
({double limit, double owed, double adds})? overLimit({required double limit, required double owed, required double total, double? tendered}) {
  if (!(limit > 0)) return null;
  final paidNow = (tendered ?? 0) < total ? (tendered ?? 0) : total;
  final adds = total - (paidNow > 0 ? paidNow : 0);
  if (!(adds > 0.5)) return null; // paid in full now: this sale adds nothing to what they owe
  return owed + adds > limit + 0.5 ? (limit: limit, owed: owed, adds: adds) : null;
}

/// Everything about how the sale is paid and who it is for.
/// Step 22: the insurer and scheme billed for a sale, and the patient's member number (core/rules/insurance.dart).
class Insured {
  const Insured({required this.insurer, required this.scheme, this.memberNo = ''});
  final Map<String, Object?> insurer, scheme;
  final String memberNo;
  String get key => '${insurer['id']}|${scheme['id']}';
  String get insurerName => '${insurer['name'] ?? ''}';
  String get schemeName => '${scheme['name'] ?? ''}';
  Insured withMember(String m) => Insured(insurer: insurer, scheme: scheme, memberNo: m);
}

/// What the patient pays at the till: the co-pay on an insured sale, else the total.
double dueOf(Insured? ins, double total, PharmacySettings s) => ins == null ? total : copayOf(ins.scheme, total, decimals: s.decimalPlaces).copay;

class Checkout {
  const Checkout({
    required this.method,
    this.tendered,
    this.customerId = walkIn,
    this.customerName = 'Walk-in Customer',
    this.discount = 0,
    this.controlled,
    this.momoRef,
    this.momo,
    this.rxChecked = false,
    this.creditOver,
    this.insured,
    this.safety,
    this.parts = const [],
    this.points = 0,
    this.pointsHave = 0,
    this.voucher,
  });

  /// A split payment's parts as typed: {method, type, amount, bankId}. Used when [method] is [splitMethod].
  final List<Rec> parts;

  /// Points the client spends on this sale, and how many they had before it.
  final int points;
  final double pointsHave;

  /// The voucher taken off this sale.
  final Rec? voucher;
  /// A major allergy or interaction sold despite the warning: what was found, and why (audit log).
  final ({List<String> findings, String reason})? safety;
  /// Step 22: billed to an insurer (the patient pays the co-pay).
  final Insured? insured;
  /// Step 8: over the client's credit limit: {limit, owed, adds, reason?, finance?} (saved on the sale, audited).
  final Map<String, Object?>? creditOver;
  final PaymentMethod method;
  final double? tendered;
  final String customerId, customerName;
  final double discount;
  final ControlledEntry? controlled;

  /// typed by staff from the customer's message (recorded as "manual")
  final String? momoRef;

  /// confirmed by the network after a payment request to the customer's phone: provider, phone, ref, txid
  final Map<String, Object?>? momo;
  final bool rxChecked;
}

String _money(PharmacySettings s, num n) => formatMoney(n, currency: s.currency, decimals: s.decimalPlaces);

/// "Split pay": one sale paid several ways (core/rules/tenders.dart).
const splitMethod = PaymentMethod(id: 'split', name: split, type: 'split');

/// A split payment checked against what the client pays now; null when the sale is paid one way.
Settled? settledOf(Checkout c, double due, PharmacySettings s) => c.method.type != 'split' ? null : settleSplit(c.parts, due, decimals: s.decimalPlaces, fmt: (n) => _money(s, n));

/// The account a payment type goes into; none for credit.
String bankOf(String type, PharmacySettings s) => type == 'cash' || type == 'credit' ? cashDrawer : ((s.raw['nonCashBankId'] as String?) ?? cashDrawer);

/// What can be checked before anything is asked; throws [CartProblem] with what to fix.
void checkBasics(List<CartLine> cart, Checkout c, Totals t, {required PharmacySettings settings}) {
  if (cart.isEmpty) throw CartProblem('The sale is empty');
  // recommendation 5: a kit whose warning must be given: the cashier ticks it on the line before charging
  final unticked = cart.where((l) => l.kit != null && l.kit!.ack && !l.acked).firstOrNull;
  if (unticked != null) throw CartProblem('${unticked.name}: tick that the client was told (${unticked.kit!.warning}) before charging');
  final type = c.method.type;
  final settled = settledOf(c, dueOf(c.insured, t.total, settings), settings);
  if (settled?.error != null) throw CartProblem(settled!.error!);
  if ((type == 'credit' || (settled?.credit ?? 0) > 0) && c.customerId == walkIn) throw CartProblem('Select a registered customer for a credit sale');
  if (settings.clientCapture == 'required' && c.customerId == walkIn) throw CartProblem('Choose or add the client for this sale');
  final ins = c.insured;
  if (ins != null && c.customerId == walkIn) throw CartProblem('Choose the insured client for this sale');
  if (ins != null && ins.memberNo.trim().isEmpty) throw CartProblem('Enter the client\'s ${ins.insurerName} member number');
  final due = dueOf(ins, t.total, settings);
  if (type == 'cash' && c.tendered != null && c.tendered! < due - 1e-9) throw CartProblem('Amount tendered is less than ${ins != null ? 'the client pays' : 'the total'}');
}

/// Check the sale can be completed; throws [CartProblem] with what to fix (src/pages/POS.jsx checkout()).
void checkCheckout(List<CartLine> cart, Checkout c, Totals t, {required PharmacySettings settings}) {
  checkBasics(cart, c, t, settings: settings);
  final type = c.method.type;
  if (cart.any((l) => l.controlled) && c.controlled == null) throw CartProblem('Fill in the controlled-drugs register for this sale');
  if (cart.any((l) => l.rx) && !cart.any((l) => l.controlled) && !c.rxChecked) throw CartProblem('Confirm that a valid prescription was checked');
  if (type == 'momo' && c.momo == null && (c.momoRef ?? '').trim().isEmpty) {
    throw CartProblem('Type the Mobile Money transaction ID from the customer\'s message');
  }
}

/// Every medicine of the sale (kits included) must be in stock at [branchId]; throws [CartProblem] with the first short one.
void checkStock(List<CartLine> cart, StockView stock, {required String branchId, DateTime? now}) {
  final want = basketDemand(cart);
  final kitIds = {for (final l in cart) if (l.kit != null) for (final c in l.kit!.components) '${c['productId']}'};
  for (final e in want.entries) {
    final l = cart.where((x) => x.id == e.key).firstOrNull;
    final name = l?.name ?? cart.expand((x) => x.kit?.components ?? const <Map<String, Object?>>[]).firstWhere((c) => '${c['productId']}' == e.key)['name'];
    final have = sellable(stock.batchesOf(e.key, atBranch: branchId), allowExpired: cart.any((x) => x.id == e.key && x.allowExpired), now: now);
    if (e.value > have + stockTolerance) {
      final aside = stock.kept[e.key] ?? 0;
      if (aside > 0) throw CartProblem('$name: this sale needs ${formatQty(e.value)} but only ${formatQty(have)} can be sold (${formatQty(aside)} kept for customers at the cashier)');
      throw CartProblem(kitIds.contains(e.key)
          ? '$name: this sale needs ${formatQty(e.value)} (kits included) but only ${formatQty(have)} can be sold'
          : 'Only ${formatQty(have)} $name in stock here: lower the quantity or remove it.');
    }
  }
}

/// Save the sale: the sale record, a stock movement per batch taken (first expiry first out) and an audit line for a
/// discount, in ONE transaction (records written exactly as the React app writes them).
Future<Map<String, Object?>> completeSale(
  RecordStore store, {
  required List<CartLine> cart,
  required Checkout c,
  required PharmacySettings settings,
  required StockView stock,
  required bool wholesale,
  required String cashier,
  String branchId = mainBranch,
  DateTime? now,
  void Function(Edit d, Map<String, Object?> sale)? also,
  String? proformaId,
  Rec? desk,
  Rec? payApproval,
  String? saleId,
}) async {
  final points = c.customerId == walkIn ? 0 : c.points < c.pointsHave ? c.points : c.pointsHave.floor();
  final t = totalsOf(cart, discount: c.discount, settings: settings, points: points, voucher: c.voucher), rw = t.rewards;
  checkCheckout(cart, c, t, settings: settings);
  // The stock may have changed since a line was added (another device's sale arrived by sync, a held sale resumed
  // later): a sale can't go beyond the stock this device knows of. Checked per medicine, before anything is saved.
  // (a kit's medicines count too: a kit and a plain line, or two kits, may share a medicine)
  checkStock(cart, stock, branchId: branchId, now: now);
  final type = c.method.type;
  final credit = type == 'credit';
  final ins = c.insured;
  final due = dueOf(ins, t.total, settings);
  final settled = settledOf(c, due, settings);
  final paid = settled?.paid ?? (credit ? [c.tendered ?? 0, due].reduce((a, b) => a < b ? a : b) : due);
  final loyalty = loyaltyOf(settings.raw), earns = pointsFor(due, loyalty, c.customerId);
  return store.update((d) async {
    if (desk != null && deskSales(await store.rows('sales')).containsKey('${desk['id']}')) throw CartProblem('Token ${desk['token']} has just been paid at another till.');
    final number = await d.number('R', branchId: branchId);
    // the voucher as it is now on this device: another till may have used it since it was entered
    Rec? voucher;
    if (rw.voucherValue > 0) {
      voucher = await store.get('vouchers', '${c.voucher!['id']}');
      final problem = voucher == null ? 'The voucher is no longer there' : checkVoucher([voucher], voucher['code'], today(now)).error;
      if (problem != null) throw CartProblem('$problem. Remove it from the sale and charge again.');
    }
    // what one line takes from a batch is not offered to the next (a kit and a plain line may share a medicine)
    final used = <String, double>{};
    List<Map<String, Object?>> take(String pid, double qty, {bool allowExpired = false, String? prefer}) {
      final left = [
        for (final b in preferFirst(stock.batchesOf(pid, atBranch: branchId), prefer))
          BatchStock(id: b.id, qty: b.qty - (used[b.id] ?? 0), productId: b.productId, batch: b.batch, expiry: b.expiry, cost: b.cost, legacy: b.legacy),
      ];
      final out = allocate(left, qty, allowExpired: allowExpired, now: now);
      for (final a in out) {
        if (a.batchId != null) used[a.batchId!] = (used[a.batchId!] ?? 0) + a.qty;
      }
      return [for (final a in out) {'batchId': a.batchId, 'qty': numOut(a.qty), 'batch': a.batch, 'expiry': a.expiry}];
    }
    Rec taxed(int k) => {'taxCategory': t.lines[k].taxCategory, 'tax': numOut(t.lines[k].tax)};
    // each batch at its own delivery's cost (core/rules/fefo.dart allocCost)
    double costOf(CartLine l, List<Rec> alloc) {
      final costs = {for (final b in stock.batchesOf(l.id, atBranch: branchId)) b.id: b.cost};
      return allocCost([for (final a in alloc) (batchId: a['batchId'] as String?, qty: (a['qty']! as num).toDouble())], (id) => costs[id], l.cost);
    }

    final items = [
      for (final (k, l) in cart.indexed)
        if (l.kit != null)
          // a kit: one line on the receipt; its medicines leave stock from their own batches (src/pages/POS.jsx)
          {
            ...taxed(k),
            'id': l.id,
            'name': l.name,
            'price': numOut(l.price),
            'cost': numOut(l.cost),
            'qty': numOut(l.qty),
            if (l.controlled) 'controlled': true,
            'alloc': const <Object?>[],
            'kit': {
              'icon': l.kit!.icon,
              'color': l.kit!.color,
              if (l.kit!.ack) ...{'warning': l.kit!.warning, 'acked': l.acked},
              'services': l.kit!.services,
              'components': [
                for (final c in l.kit!.components)
                  {
                    'id': c['productId'],
                    'name': c['name'],
                    'per': c['qty'],
                    'qty': numOut(((c['qty'] as num?)?.toDouble() ?? 0) * l.qty),
                    'cost': c['cost'],
                    if ('${c['swappedFrom'] ?? ''}'.isNotEmpty) ...{'swappedFrom': c['swappedFrom'], 'swappedFromName': c['swappedFromName'] ?? ''},
                    'alloc': take('${c['productId']}', ((c['qty'] as num?)?.toDouble() ?? 0) * l.qty),
                  },
              ],
            },
          }
        else if (take(l.id, l.qty, allowExpired: l.allowExpired, prefer: l.preferBatch) case final alloc)
        {
          ...taxed(k),
          'id': l.id,
          'name': l.name,
          'price': numOut(l.price),
          'cost': numOut(costOf(l, alloc)),
          'qty': numOut(l.qty),
          if (l.controlled) 'controlled': true,
          if (l.directions != null) 'directions': l.directions,
          if (l.clearance != null) 'clearance': {'pct': l.clearance!['pct'], 'by': l.clearance!['by']},
          if (l.pack != null)
            'pack': {'name': l.pack!.name, 'size': numOut(l.pack!.size), 'count': numOut(l.qty / l.pack!.size), 'price': numOut(l.price * l.pack!.size)},
          'alloc': alloc,
        },
    ];
    final sale = d.put('sales', {
      'id': saleId ?? uid(),
      'number': number,
      'date': d.now,
      'type': wholesale ? 'wholesale' : 'retail',
      'branchId': branchId,
      'items': items,
      'subtotal': numOut(t.subtotal),
      'discount': numOut(t.discount),
      'tax': numOut(t.tax),
      'taxRate': numOut(settings.taxRate),
      'taxBreakdown': t.breakdown,
      'total': numOut(t.total),
      'payment': c.method.name,
      'paid': numOut(paid),
      'tendered': numOut(type == 'cash' ? (c.tendered ?? due) : settled?.tendered ?? paid),
      // a split sale: each part into its own account; the sale's own account is its first part's
      if (settled != null) 'payments': settled.payments,
      'bankId': settled == null ? bankOf(type, settings) : settled.payments.map((p) => p['bankId']).whereType<String>().firstOrNull ?? cashDrawer,
      'customerId': c.customerId,
      'customerName': c.customerName,
      'cashier': cashier,
      'status': 'completed',
      if (c.controlled != null) 'controlled': c.controlled!.toJson(),
      if (type == 'momo')
        'momo': c.momo != null ? (c.momo!['manual'] == true ? c.momo! : {...c.momo!, 'confirmed': true}) : {'txid': c.momoRef!.trim(), 'manual': true},
      if (cart.any((l) => l.allowExpired)) 'expiredOverride': true,
      // the cloud does not flag a proforma's discount and prices: they were set by whoever made the quotation
      'proformaId': ?proformaId,
      if (desk != null) 'desk': {'id': desk['id'], 'token': desk['token'], 'till': desk['till'], 'by': desk['userName'], 'byId': desk['userId'], 'sentAt': desk['sentAt']},
      'payApproval': ?payApproval,
      'creditOver': ?c.creditOver,
      if (ins != null)
        'insurance': {
          'insurerId': ins.insurer['id'],
          'insurer': ins.insurerName,
          'schemeId': ins.scheme['id'],
          'scheme': ins.schemeName,
          'memberNo': ins.memberNo.trim(),
          'share': numOut(copayOf(ins.scheme, t.total, decimals: settings.decimalPlaces).insurer),
        },
      if (rw.total > 0)
        'rewards': {
          if (rw.points > 0) ...{'points': rw.points, 'pointsValue': numOut(rw.pointsValue)},
          if (voucher != null) ...{'voucherId': voucher['id'], 'voucherCode': voucher['code'], 'voucherValue': numOut(rw.voucherValue)},
        },
      if (earns > 0) 'pointsEarned': earns,
      if (c.customerId != walkIn && loyalty.on && (earns > 0 || rw.points > 0 || c.pointsHave != 0)) 'pointsBalance': numOut(c.pointsHave - rw.points + earns),
    });
    if (voucher != null) d.put('vouchers', {...voucher, 'usedAt': sale['date'], 'usedSaleId': sale['id'], 'usedNumber': number, 'usedBy': cashier});
    for (final i in items) {
      // a kit line's stock: each of its medicines, from the batches they came from
      final kit = i['kit'];
      if (kit is Map) {
        for (final c in (kit['components'] as List).cast<Map<String, Object?>>()) {
          for (final a in (c['alloc'] as List).cast<Map<String, Object?>>()) {
            d.move(productId: '${c['id']}', qty: -(a['qty'] as num).toDouble(), type: 'Sale', ref: number, user: cashier, batchId: a['batchId'] as String?, branchId: branchId);
          }
        }
        // the warning given (recommendation 5) and any medicine swapped for this sale (recommendation 3)
        if (kit['acked'] == true) d.audit(cashier, 'Kit warning given', '$number: ${i['name']}: ${kit['warning']}', branchId);
        final sw = (kit['components'] as List).cast<Map<String, Object?>>().where((c) => '${c['swappedFrom'] ?? ''}'.isNotEmpty).toList();
        if (sw.isNotEmpty) d.audit(cashier, 'Kit item swapped', '$number: ${i['name']}: ${sw.map((c) => '${c['name']} instead of ${c['swappedFromName']}').join(', ')}', branchId);
        continue;
      }
      for (final a in (i['alloc'] as List).cast<Map<String, Object?>>()) {
        d.move(
          productId: i['id'] as String,
          qty: -(a['qty'] as num).toDouble(),
          type: 'Sale',
          ref: number,
          user: cashier,
          batchId: a['batchId'] as String?,
          branchId: branchId,
        );
      }
    }
    also?.call(d, sale);
    if (desk != null) {
      final token = await store.get('drafts', '${desk['id']}');
      if (token != null) d.put('drafts', {...token, 'status': 'paid', 'taking': null, 'saleId': sale['id'], 'saleNumber': number, 'paidBy': cashier, 'paidAt': sale['date']});
      d.audit(cashier, 'Token paid', '$number: token ${desk['token']} from ${desk['userName']}, ${_money(settings, t.total)}', branchId);
      final quoted = proformaId == null ? null : await store.get('proformas', proformaId);
      if (quoted != null) d.put('proformas', {...quoted, 'status': 'Converted', 'saleNumber': number});
    }
    if (payApproval != null) d.audit(cashier, 'Payment without the cashier', '$number: ${_money(settings, t.total)}, approved by ${payApproval['by']}', branchId);
    final expired = cart.where((l) => l.allowExpired).toList();
    if (expired.isNotEmpty) {
      d.audit(
        cashier,
        'Expired stock sold',
        '$number: ${expired.map((l) => '${l.name} (${l.expiredReason.isEmpty ? 'no reason given' : l.expiredReason})').join('; ')}',
        branchId,
      );
    }
    if (t.discount > 0) {
      d.audit(cashier, 'Discount given', '$number: ${formatMoney(t.discount, currency: settings.currency, decimals: settings.decimalPlaces)}${desk == null ? '' : ', by ${desk['userName']}'}', branchId);
    }
    if (rw.points > 0) d.audit(cashier, 'Loyalty points spent', '$number: ${c.customerName}, ${rw.points} points = ${_money(settings, rw.pointsValue)}', branchId);
    if (voucher != null) d.audit(cashier, 'Voucher used', '$number: ${voucher['code']}, ${_money(settings, rw.voucherValue)}', branchId);
    final offers = cart.where((l) => l.clearance != null);
    if (offers.isNotEmpty) {
      d.audit(cashier, 'Short-expiry offer given', '$number: ${offers.map((l) => '${l.name} ${numOut(num0(l.clearance!['pct']))}% off (${_money(settings, num0(l.clearance!['was']))} → ${_money(settings, l.price)} each, by ${l.clearance!['by']})').join('; ')}', branchId);
    }
    final over = c.creditOver;
    if (over != null) {
      String m(Object? v) => formatMoney((v as num?) ?? 0, currency: settings.currency, decimals: settings.decimalPlaces);
      d.audit(cashier, 'Credit limit exceeded', '$number: ${c.customerName} owed ${m(over['owed'])}, + ${m(over['adds'])} on credit, limit ${m(over['limit'])}${over['reason'] != null ? ' · ${over['reason']}' : ''}', branchId);
    }
    final safety = c.safety;
    if (safety != null) d.audit(cashier, 'Clinical warning overridden', '$number: ${safety.findings.join('; ')} · ${safety.reason}${desk == null ? '' : ' (${desk['userName']})'}', branchId);
    return sale;
  });
}

/// Pack helpers used by the screen.
List<Pack> sellablePacks(Product p) => packsOf(p);
