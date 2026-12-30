// The cashier desk, ported from src/cashierdesk.ts, src/deskon.ts and src/deskreport.ts: the dispenser rings up the
// medicines and sends the sale to the cashier with a token number; only someone who may accept payments takes the money;
// the dispenser then sees it PAID and hands the medicine over. A token is a record in `drafts` (kind 'desk'). That a token
// is PAID is read from the sale itself (sale.desk.id), never from the token's own word.
import 'dart:math' as math;

import 'js.dart';

const deskHoursDefault = 2, takingMs = 10 * 60000, longWait = 10;
const _dayMs = 864e5;
String _main(Object? b) => truthy(b) ? '$b' : 'main';
double _ms(Object? iso) => iso == null ? double.nan : DateTime.tryParse('$iso')?.millisecondsSinceEpoch.toDouble() ?? double.nan;
double _nowMs(DateTime? at) => (at ?? DateTime.now()).millisecondsSinceEpoch.toDouble();
String _iso(double ms) => DateTime.fromMillisecondsSinceEpoch(ms.round(), isUtc: true).toIso8601String();

/// When the desk was switched on at this branch, or '' when it is off there.
String deskSince(Rec? settings, Object? branch) => '${rec(rec(settings?['cashierDesk'])['branches'])[_main(branch)] ?? ''}';
bool deskOn(Map<String, Object?>? features, Rec? settings, Object? branch) => features?['cashierDesk'] == true && deskSince(settings, branch).isNotEmpty;

/// Who sold it: the dispenser who sent it to the cashier, else whoever rang it up.
String soldBy(Rec? sale) => truthy(rec(sale?['desk'])['by']) ? '${rec(sale?['desk'])['by']}' : '${sale?['cashier'] ?? ''}';

num deskHours(Rec? settings) {
  final h = jsNumber(rec(settings?['cashierDesk'])['hours']);
  return h > 0 && h <= 24 ? tidy(h) : deskHoursDefault;
}

/// The settings with the desk switched on or off at a branch.
Rec withDesk(Rec settings, Object? branch, {required bool on, required String at}) {
  final desk = rec(settings['cashierDesk']), branches = {...rec(desk['branches'])};
  if (!on) {
    branches.remove(_main(branch));
  } else if (!truthy(branches[_main(branch)])) {
    branches[_main(branch)] = at;
  }
  return {...settings, 'cashierDesk': {...desk, 'branches': branches}};
}

/// token id → the sale that paid it (a refunded one too)
Map<String, Rec> deskSales(Iterable<Rec> sales) => {for (final s in sales) if (truthy(rec(s['desk'])['id']) && !truthy(s['returnOf'])) '${rec(s['desk'])['id']}': s};
Iterable<Rec> _tokens(Iterable<Rec> drafts, Object? branch) => drafts.where((d) => d['kind'] == 'desk' && _main(d['branchId']) == _main(branch));
bool isExpiredToken(Rec? t, {DateTime? at}) => !(_ms(t?['expiresAt']) > _nowMs(at));

/// The cashier (not [userId]) who has this token open now, or ''.
String takenBy(Rec? t, String userId, {DateTime? at}) {
  final k = rec(t?['taking']);
  return truthy(k['byId']) && k['byId'] != userId && _nowMs(at) - _ms(k['at']) < takingMs ? (truthy(k['by']) ? '${k['by']}' : 'A cashier') : '';
}

typedef PaidToken = ({Rec token, Rec sale});
typedef DeskLists = ({List<Rec> waiting, List<Rec> expired, List<Rec> returned, List<PaidToken> paid});
const DeskLists noDesk = (waiting: [], expired: [], returned: [], paid: []);

/// The desk at a branch: waiting to pay (oldest first), run out, sent back by the cashier, and paid (to hand over).
DeskLists deskLists(Iterable<Rec> drafts, Object? branch, Map<String, Rec> sales, {DateTime? at}) {
  final waiting = <Rec>[], expired = <Rec>[], returned = <Rec>[], paid = <PaidToken>[], known = <String>{}, now = _nowMs(at);
  for (final t in _tokens(drafts, branch)) {
    known.add('${t['id']}');
    final sale = sales['${t['id']}'], past = now - _ms(t['expiresAt']);
    if (t['status'] == 'handed') continue;
    if (sale != null) {
      if (sale['status'] != 'refunded') paid.add((token: t, sale: sale));
    } else if (t['status'] == 'returned') {
      if (!(past >= 3 * _dayMs)) returned.add(t);
    } else if (isExpiredToken(t, at: at)) {
      if (past < 3 * _dayMs) expired.add(t);
    } else {
      waiting.add(t);
    }
  }
  // paid at an offline till while its dispenser took the token back: the customer has paid, so it is still to hand over
  for (final MapEntry(key: id, value: sale) in sales.entries) {
    if (known.contains(id) || sale['status'] == 'refunded' || _main(sale['branchId']) != _main(branch) || !(now - _ms(sale['date']) < 3 * _dayMs)) continue;
    final k = rec(sale['desk']);
    paid.add((
      token: {
        'id': id, 'token': k['token'], 'userId': k['byId'], 'userName': k['by'], 'branchId': sale['branchId'], 'sentAt': k['sentAt'],
        'count': recs(sale['items']).length, 'total': sale['total'], 'gone': true,
      },
      sale: sale,
    ));
  }
  int old(Rec a, Rec b) => '${a['sentAt']}'.compareTo('${b['sentAt']}');
  return (waiting: waiting..sort(old), expired: expired..sort(old), returned: returned..sort(old), paid: paid..sort((a, b) => '${a.sale['date']}'.compareTo('${b.sale['date']}')));
}

/// productId → units the waiting tokens have reserved (kits by their medicines), leaving out the token being paid.
Map<String, double> reservedUnits(Iterable<Rec> waiting, [String except = '']) {
  final m = <String, double>{};
  void add(Object? id, double n) => m['$id'] = (m['$id'] ?? 0) + n;
  for (final t in waiting) {
    if (t['id'] == except) continue;
    for (final l in recs(rec(t['data'])['cart'])) {
      if (truthy(l['kit'])) {
        for (final c in recs(rec(l['kit'])['components'])) {
          add(c['productId'], num0(c['qty']) * num0(l['qty']));
        }
      } else {
        add(l['id'], num0(l['qty']));
      }
    }
  }
  return m;
}

/// How many to leave in each batch once [reserved] is taken from them in the order they would be sold.
List<double> lessReserved(List<double> batches, double reserved) {
  var left = reserved;
  if (!(left > 0)) return batches;
  return [
    for (final q in batches)
      () {
        final n = math.min(left, math.max(0.0, q));
        left -= n;
        return q - n;
      }(),
  ];
}

const _letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
String _localDay(Object? iso) {
  final d = DateTime.tryParse('$iso')?.toLocal();
  return d == null ? 'NaN-NaN-NaN' : '${d.year}-${d.month - 1}-${d.day}';
}

/// The next token for this till: a letter for each till and a number that starts at 1 each day (A12), so two tills working
/// offline don't give the same one. [last]: the { day, token } it gave last.
String nextToken(Iterable<Rec> drafts, Iterable<Rec> sales, {required Object? branch, required String till, Rec? last, required String at}) {
  final today = _localDay(at);
  final used = [
    for (final t in _tokens(drafts, branch)) (token: t['token'], till: t['till'], at: t['sentAt']),
    for (final s in sales) if (truthy(rec(s['desk'])['token']) && _main(s['branchId']) == _main(branch)) (token: rec(s['desk'])['token'], till: rec(s['desk'])['till'], at: rec(s['desk'])['sentAt']),
  ].where((x) => truthy(x.token) && _localDay(x.at) == today).toList();
  if (last?['day'] == today && truthy(last?['token'])) used.add((token: last!['token'], till: till, at: at));
  final mine = [for (final x in used) if (x.till == till) '${x.token}'];
  var letter = mine.isEmpty ? '' : mine.last[0];
  if (letter.isEmpty) {
    final taken = {for (final x in used) '${x.token}'[0]};
    var h = 0;
    for (final c in till.codeUnits) {
      h = (h * 31 + c) & 0xFFFFFFFF;
    }
    for (var i = 0; i < _letters.length && letter.isEmpty; i++) {
      final l = _letters[(h + i) % _letters.length];
      if (!taken.contains(l)) letter = l;
    }
    if (letter.isEmpty) letter = _letters[h % _letters.length];
  }
  final top = used.where((x) => '${x.token}'[0] == letter).fold(0, (a, x) => math.max(a, int.tryParse('${x.token}'.substring(1)) ?? 0));
  return '$letter${top + 1}';
}

Rec lastToken(String token, String at) => {'day': _localDay(at), 'token': token};

/// What was typed on the desk page as a token ("a 12" → A12), or ''.
String asToken(Object? q) {
  final m = RegExp(r'^([A-HJ-NP-Z])0*(\d{1,4})$').firstMatch('${q ?? ''}'.toUpperCase().replaceAll(RegExp(r'[\s-]+'), ''));
  return m == null ? '' : '${m[1]}${m[2]}';
}

/// The till's sale (its snapshot) as a token waiting for the cashier.
Rec deskRecord(Rec snap, {required String userId, required String user, required Object? branch, required String mode, required String token, required String till, required num total, String customerName = '', required num hours, required String at}) => {
      'id': snap['id'], 'kind': 'desk', 'status': 'waiting', 'branchId': _main(branch), 'mode': mode, 'token': token, 'till': till, 'userId': userId, 'userName': user,
      'sentAt': at, 'startedAt': at, 'expiresAt': _iso(_ms(at) + hours * 36e5), 'total': tidy(total.toDouble()), 'count': recs(snap['cart']).length, 'customerName': customerName, 'data': snap,
    };

/// Tokens done with: handed over a week ago, or not paid for 31 days (kept that long for the desk's report).
List<Rec> oldTokens(Iterable<Rec> drafts, {DateTime? at}) {
  final now = _nowMs(at);
  return [
    for (final d in drafts)
      if (d['kind'] == 'desk' &&
          ((d['status'] == 'handed' && now - _ms(truthy(d['handedAt']) ? d['handedAt'] : d['sentAt']) > 7 * _dayMs) ||
              ((d['status'] == 'waiting' || d['status'] == 'returned') && now - _ms(d['expiresAt']) > 31 * _dayMs)))
        d,
  ];
}

// ---- the desk's report (src/deskreport.ts) ----
double? _mins(Object? from, Object? to) {
  final m = (_ms(to) - _ms(from)) / 60000;
  return m.isFinite && m >= 0 ? m : null;
}

double? _avg(List<double> l) => l.isEmpty ? null : l.fold(0.0, (a, x) => a + x) / l.length;

typedef CashierTokens = ({String cashier, int paid, double total, double? average});
typedef DeskReport = ({
  int paid, double? average, double? longest, int slow, List<CashierTokens> byCashier, List<Rec> unpaid, double unpaidValue,
  List<({String id, String token, Rec sale, double mins})> collect, double? collectAverage,
});

/// How long customers waited to pay, tokens nobody paid, medicine paid for and not collected, from [from] (ISO time).
DeskReport deskReport(Iterable<Rec> drafts, Iterable<Rec> allSales, Object? branch, String from, {DateTime? at}) {
  bool here(Rec r) => _main(r['branchId']) == _main(branch);
  final tokens = {for (final d in drafts) if (d['kind'] == 'desk' && here(d)) '${d['id']}': d}, sales = deskSales(allSales), nowIso = _iso(_nowMs(at));
  final who = <String, ({int paid, double total, double mins, int n})>{}, waits = <double>[], given = <double>[], collect = <({String id, String token, Rec sale, double mins})>[];
  var paid = 0;
  for (final MapEntry(key: id, value: s) in sales.entries) {
    if (!here(s)) continue;
    final t = tokens[id], k = rec(s['desk']);
    if (s['status'] != 'refunded' && t != null && t['status'] != 'handed') collect.add((id: id, token: '${k['token']}', sale: s, mins: _mins(s['date'], nowIso) ?? 0));
    if ('${s['date']}'.compareTo(from) < 0) continue;
    paid++;
    final w = _mins(k['sentAt'], s['date']), name = truthy(s['cashier']) ? '${s['cashier']}' : '—', c = who[name] ?? (paid: 0, total: 0.0, mins: 0.0, n: 0);
    who[name] = (paid: c.paid + 1, total: c.total + (s['status'] == 'refunded' ? 0 : num0(s['total'])), mins: c.mins + (w ?? 0), n: c.n + (w == null ? 0 : 1));
    if (w != null) waits.add(w);
    final g = truthy(t?['handedAt']) ? _mins(s['date'], t!['handedAt']) : null;
    if (g != null) given.add(g);
  }
  final unpaid = [
    for (final t in tokens.values)
      if (!sales.containsKey('${t['id']}') && (t['status'] == 'waiting' || t['status'] == 'returned') && isExpiredToken(t, at: at) && '${t['sentAt']}'.compareTo(from) >= 0) t,
  ]..sort((a, b) => '${b['sentAt']}'.compareTo('${a['sentAt']}'));
  return (
    paid: paid, average: _avg(waits), longest: waits.isEmpty ? null : waits.reduce(math.max), slow: waits.where((w) => w > longWait).length,
    byCashier: [for (final e in who.entries) (cashier: e.key, paid: e.value.paid, total: e.value.total, average: e.value.n > 0 ? e.value.mins / e.value.n : null)]..sort((a, b) => b.paid - a.paid),
    unpaid: unpaid, unpaidValue: unpaid.fold(0.0, (a, t) => a + num0(t['total'])), collect: collect..sort((a, b) => b.mins.compareTo(a.mins)), collectAverage: _avg(given),
  );
}

String minutesText(double? m) => m == null
    ? '—'
    : m < 1
        ? 'under a minute'
        : m < 60
            ? '${jsRound(m).toInt()} min'
            : m < 1440
                ? '${m ~/ 60} h ${jsRound(m % 60).toInt()} min'
                : '${m ~/ 1440} day${m >= 2880 ? 's' : ''}';
