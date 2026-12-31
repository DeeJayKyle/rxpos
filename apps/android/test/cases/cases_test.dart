// The shared cases: today's TypeScript rules gave these answers (tool/make-cases.mjs), and Dart must give the same.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/rules/pro_look.dart';
import 'package:rxpos/core/rules/page_info.dart';
import 'package:rxpos/core/theme/meaning.dart' as meaning;
import 'package:rxpos/core/theme/look_schedule.dart';
import 'package:rxpos/core/theme/themes.dart' show palettes, paletteTwins, paletteById, twinOf, currentPaletteId, setBrandColor, allowedPalettes, paletteFor;
import 'package:rxpos/core/entities/party.dart' show Customer;
import 'package:rxpos/features/search/domain/find.dart' as omni;
import 'package:rxpos/features/search/domain/owner_facts.dart';
import 'package:rxpos/core/entities/people.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/data/tables.dart' show recordTables;
import 'package:rxpos/core/printing/escpos.dart' as escpos;
import 'package:rxpos/core/rules/cust_merge.dart' as cust;
import 'package:rxpos/core/rules/balances.dart' as balances;
import 'package:rxpos/core/rules/cash_moves.dart' as cash;
import 'package:rxpos/core/rules/cashier_desk.dart' as desk;
import 'package:rxpos/core/rules/slip_code.dart' as slips;
import 'package:rxpos/core/rules/day_close.dart' as days;
import 'package:rxpos/core/rules/doc_numbers.dart' as numbers;
import 'package:rxpos/core/rules/efris.dart' as efris;
import 'package:rxpos/core/rules/fefo.dart' as fefo;
import 'package:rxpos/core/rules/delivery_stock.dart' as dstock;
import 'package:rxpos/core/rules/history_window.dart' as history;
import 'package:rxpos/core/rules/home_delivery.dart' as home;
import 'package:rxpos/core/rules/insurance.dart' as insurance;
import 'package:rxpos/core/rules/clinical.dart' show safetyCheck;
import 'package:rxpos/features/people/domain/reminders.dart' show reminderActive;
import 'package:rxpos/features/prescriptions/domain/prescriptions.dart' as refills;
import 'package:rxpos/features/sales_pos/domain/cart.dart' as cart;
import 'package:rxpos/core/rules/invoice_match.dart' as naming;
import 'package:rxpos/features/stock/domain/delivery_check.dart' as scans;
import 'package:rxpos/features/stock/domain/delivery_checks.dart' as review;
import 'package:rxpos/features/stock/domain/stock_form.dart' as buying;
import 'package:rxpos/features/stock/domain/delivery.dart' as receiving;
import 'package:rxpos/features/stock/presentation/invoice_scan.dart' as reading;
import 'package:rxpos/core/presentation/export.dart' show toCsv;
import 'package:rxpos/core/rules/health_tips.dart' show tipFor;
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/features/calendar/domain/calendar.dart' as calendar;
import 'package:rxpos/features/storage/domain/weather.dart' as weather;
import 'package:rxpos/features/extras/domain/extras.dart' show storageLimits, tempInRange;
import 'package:rxpos/features/dashboard/domain/insights.dart' show insights;
import 'package:rxpos/features/engage/domain/engage.dart' show Insights, slidesFor;
import 'package:rxpos/features/engage/domain/idle_ai.dart' show IdleCards;
import 'package:rxpos/core/rules/kits.dart' as kits;
import 'package:rxpos/core/presentation/nav.dart' show navGroups;
import 'package:rxpos/core/presentation/screens.dart' show screens;
import 'package:rxpos/core/presentation/side_menu.dart' show menuBadges;
import 'package:rxpos/core/rules/landing.dart' as landing;
import 'package:rxpos/core/rules/loyalty.dart' as loyalty;
import 'package:rxpos/core/rules/menu.dart' as menu;
import 'package:rxpos/core/rules/plan.dart' as plan;
import 'package:rxpos/features/ai/data/drug_answers.dart' show infoKey;
import 'package:rxpos/features/ai/domain/reader.dart' as reader;
import 'package:rxpos/core/rules/momo_cashup.dart' as momo;
import 'package:rxpos/core/rules/money.dart' as money;
import 'package:rxpos/core/rules/packs.dart' as packs;
import 'package:rxpos/core/rules/permissions.dart' as access;
import 'package:rxpos/core/rules/returns.dart' as returns;
import 'package:rxpos/core/rules/shift_report.dart' as report;
import 'package:rxpos/core/rules/tax.dart' as tax;
import 'package:rxpos/core/rules/tenders.dart' as tenders;
import 'package:rxpos/core/rules/day_board.dart' as board;
import 'package:rxpos/core/rules/mini_count.dart' as mini;
import 'package:rxpos/core/rules/branch_rules.dart' as branches;
import 'package:rxpos/core/rules/branch_expiry.dart' as expiring;
import 'package:rxpos/core/rules/branch_compare.dart' as compare;
import 'package:rxpos/core/rules/branch_requests.dart' as asking;
import 'package:rxpos/core/rules/reassign.dart' as swap;
import 'package:rxpos/core/rules/recall.dart' as recall;
import 'package:rxpos/core/rules/supplier_score.dart' as score;
import 'package:rxpos/core/rules/fefo.dart' show BatchStock;
import 'package:rxpos/features/purchases/domain/reorder.dart' as reorder;
import 'package:rxpos/core/rules/stock_counting.dart' as counting;
import 'package:rxpos/core/rules/entry_checks.dart' as entry;
import 'package:rxpos/core/rules/missed.dart' as missed;
import 'package:rxpos/core/rules/stock_control.dart' as control;
import 'package:rxpos/core/rules/price_log.dart' as prices;
import 'package:rxpos/core/rules/clearance.dart' as clearance;
import 'package:rxpos/core/rules/stock_ledger.dart' as ledger;
import 'package:rxpos/core/rules/staff_checks.dart' as checks;
import 'package:rxpos/core/rules/pro_insight.dart' as insight;
import 'package:rxpos/features/finance/domain/ledger.dart' as finance;
import 'package:rxpos/core/rules/stock.dart' show stockValue;
import 'package:rxpos/core/rules/tax.dart' show sumBreakdowns;
import 'package:rxpos/features/reports/domain/report_summary.dart' as reports show reportLine;
import 'package:rxpos/core/rules/audit_text.dart' as audit;
import 'package:rxpos/features/reports/domain/weekly.dart' as weekly;
import 'package:rxpos/features/reports/domain/report_tabs.dart' as reports;
import 'package:rxpos/features/reports/domain/staff_performance.dart' as reports;
import 'package:rxpos/features/reports/domain/statements.dart' as reports;
import 'package:rxpos/features/notes/domain/notes.dart' as notes;
import 'package:rxpos/features/help/domain/help_faq.dart' as help;
import 'package:rxpos/core/entities/sale.dart' show Sale;
import 'package:rxpos/core/entities/sale.dart' as sales show Allocation;
import 'package:rxpos/features/dashboard/domain/clean_dashboard.dart' as dash;

/// Today's pages that this app has no page for yet, each with its place in the menu; the list only gets shorter
final _clock = DateTime.utc(2026, 12, 30, 9);
List<BatchStock> _lots(Object? l) => [for (final b in recs(l)) BatchStock(id: '${b['id']}', batch: '${b['batch']}', expiry: '${b['expiry']}', qty: num0(b['qty']).toDouble(), cost: num0(b['cost']).toDouble())];

final _deskAt = DateTime.utc(2026, 12, 30, 9);

const _notYet = <String, (String, String?, String, String?)>{};
const _before = <String, String>{};
const _badge = {...menuBadges, '/device': 'update'};
/// This app's menu with those pages in their places, to compare with today's: (path, label, badge, permission, feature)
final _nav = [
  for (final g in navGroups)
    (g, [
      for (final s in screens.where((s) => s.group == g)) ...[
        for (final e in _before.entries) if (e.value == s.path) (e.key, _notYet[e.key]!.$1, _notYet[e.key]!.$2, _notYet[e.key]!.$3, _notYet[e.key]!.$4),
        if (s.path != '/sync') (s.path, s.label, _badge[s.path], s.permission ?? '', s.feature),
      ],
    ]),
];

typedef Rule = Object? Function(List<Object?> a);

int _i(Object? v) => num0(v).toInt();
Rec? _r(Object? v) => v == null ? null : rec(v);
String _fmt(num n) => 'UGX ${jsText(n)}';
Object? _tender(tenders.Tender t) => {'method': t.method, 'type': t.type, 'amount': t.amount, 'bankId': t.bankId};
({num price, num qty, num discount}) _line(Rec l) => (price: num0(l['price']), qty: num0(l['qty']), discount: num0(l['discount']));
loyalty.LoyaltyRules? _cfg(Object? v) => v == null ? null : (on: rec(v)['on'] == true, spend: num0(rec(v)['spend']), worth: num0(rec(v)['worth']), minRedeem: _i(rec(v)['minRedeem']));
Object? _plan(({String? error, returns.ReturnPlan? plan}) x) => x.plan == null
    ? {'ok': false, 'error': x.error}
    : {
        'ok': true, 'full': x.plan!.full, 'items': x.plan!.items, 'subtotal': x.plan!.subtotal, 'discount': x.plan!.discount, 'tax': x.plan!.tax, 'total': x.plan!.total, 'insurer': x.plan!.insurer,
        'unpaid': x.plan!.unpaid, 'back': x.plan!.back, 'tenders': x.plan!.tenders.map(_tender).toList(), if (x.plan!.taxBreakdown != null) ...{'taxRate': x.plan!.taxRate, 'taxBreakdown': x.plan!.taxBreakdown},
      };
returns.ReturnPlan _planOf(Rec p) => returns.ReturnPlan(
      full: p['full'] == true, items: recs(p['items']), subtotal: num0(p['subtotal']), discount: num0(p['discount']), tax: num0(p['tax']), total: num0(p['total']), insurer: num0(p['insurer']), unpaid: num0(p['unpaid']), back: num0(p['back']),
      tenders: [for (final t in recs(p['tenders'])) (method: '${t['method']}', type: '${t['type']}', amount: num0(t['amount']), bankId: t['bankId'])],
      taxRate: p['taxRate'] == null ? null : num0(p['taxRate']), taxBreakdown: p['taxBreakdown'] == null ? null : recs(p['taxBreakdown']));

// "today" in the cases, whatever day the tests run on
final _now = DateTime.utc(2026, 12, 30, 9);
String _day(String? v) => (v ?? '').length > 10 ? v!.substring(0, 10) : v ?? '';
fefo.BatchStock _batch(Rec b) => fefo.BatchStock(id: '${b['id']}', productId: '${b['productId']}', qty: num0(b['qty']), batch: '${b['batch']}', expiry: '${b['expiry']}', cost: num0(b['cost']));
Map<String, Product> _meds(Object? l) => {for (final p in recs(l)) '${p['id']}': Product.fromRecord({...p, 'category': p['category'] ?? ''})};
double _have(Object? l, String id) => num0(recs(l).firstWhere((p) => p['id'] == id)['stock']);
/// The figures of a report: [pharmacy, medicines, from, to, branch]
weekly.WeekStats _week(List<Object?> a) => weekly.weeklyStats(recs(rec(a[0])['sales']), weekly.weekStart(DateTime(2026, 12, 30, 9), num0(a[1]).toInt()), branch: '${a[2]}');
reports.Period _period(List<Object?> a) => reports.Period(from: '${a[2]}', to: '${a[3]}', branch: '${a[4]}', sales: recs(rec(a[0])['sales']), purchases: recs(rec(a[0])['purchases']), expenses: recs(rec(a[0])['expenses']), movements: recs(rec(a[0])['movements']), day: _day);
cash.Tables _db(Object? v) => {for (final e in rec(v).entries) e.key: recs(e.value)};
Object? _sums(Map<String, Map<String, double>> m) => m;
({double mtn, double airtel, double unknown}) _momo(Object? v) => (mtn: num0(rec(v)['mtn']), airtel: num0(rec(v)['airtel']), unknown: num0(rec(v)['unknown']));
Object? _parts(kits.KitComponent c) => {'productId': c.productId, 'name': c.name, 'missing': c.missing, 'qty': c.qty, 'have': c.have, 'makes': c.makes, 'cost': c.cost, 'price': c.price, 'wholesale': c.wholesale,
      'rx': c.rx, 'controlled': c.controlled, 'expiry': c.expiry, 'swappedFrom': c.swappedFrom};
Object? _kitView(List<Object?> a) {
  final meds = {for (final p in recs(a[1])) '${p['id']}': p};
  final v = kits.kitView(rec(a[0]), {
    for (final e in meds.entries)
      e.key: (name: '${e.value['name']}', cost: num0(e.value['cost']), price: num0(e.value['price']), wholesale: num0(e.value['wholesale']), rx: e.value['rx'] == true, controlled: e.value['controlled'] == true, expiry: '${e.value['expiry']}'),
  }, (id) => num0(meds[id]?['stock']), swaps: {for (final e in rec(a[2]).entries) e.key: '${e.value}'});
  return {'canMake': v.canMake, 'cost': v.cost, 'listPrice': v.listPrice, 'price': v.price, 'wholesale': v.wholesale, 'margin': v.margin, 'expiry': v.expiry, 'rx': v.rx, 'controlled': v.controlled,
    'services': [for (final s in v.services) {'name': s.name, 'price': s.price, 'cost': s.cost}], 'components': v.components.map(_parts).toList(), 'short': [for (final c in v.short) c.productId], 'text': kits.kitShortText(v)};
}

String _dmy(String iso) => iso.split('-').reversed.join('/');

List<Role> _roles(Object? v) => recs(v).map(Role.fromRecord).toList();

// the costs the dashboard cases are made with (tool/make-cases.mjs)
final _costOf = control.costLookup({'m1': 100, 'm2': 250, 'm3': 40.5}, {'b1': 90, 'b2': 0});
String? _text(Object? v) => v == null ? null : '$v';

final Map<String, Map<String, Rule>> rules = {
  'dashboard': {
    'shrinkage': (a) {
      final s = control.shrinkage(recs(a[0]), from: '${a[1]}', costOf: _costOf, branch: _text(a[2]));
      return {'lost': s.lost, 'found': s.found, 'net': s.net, 'sold': s.sold, 'pct': s.pct, 'byType': s.byType, 'byReason': s.byReason, 'byPerson': s.byPerson};
    },
    'weeklyBuySell': (a) => [for (final w in control.weeklyBuySell(recs(a[0]), costOf: _costOf, today: '${a[1]}', weeks: _i(a[2]), branch: _text(a[3]))) {'week': w.week, 'bought': w.bought, 'sold': w.sold}],
    'deliveryGap': (a) => switch (control.deliveryGap(recs(a[0]), today: '${a[1]}', minDays: num0(a[2]), branch: _text(a[3]))) { null => null, final g => {'days': g.days, 'since': g.since, 'sales': g.sales, 'never': g.never} },
    'oversold': (a) => [
          for (final o in control.oversold(recs(a[0]), since: '${a[1]}', balance: (k) => num0(rec(a[2])[k])))
            {'productId': o.productId, 'batchId': o.batchId, 'balance': o.balance, 'at': o.at, 'sales': [for (final s in o.sales) {'ref': s.ref, 'user': s.user, 'date': s.date, 'qty': s.qty}]},
        ],
    'soldByText': (a) => control.soldByText([for (final s in recs(a[0])) (ref: '${s['ref']}', user: '${s['user']}', date: '${s['date']}', qty: num0(s['qty']))]),
    'adjustmentBurst': (a) => control.adjustmentBurst(recs(a[0]), '${a[1]}', '${a[2]}', minutes: _i(a[3])),
    'reasonLabel': (a) => control.reasonLabel('${a[0]}'),
    'reasonNote': (a) => control.reasonNote('${a[0]}', _text(a[1])),
    'reasonReady': (a) => control.reasonReady('${a[0]}', _text(a[1])),
    'needsApproval': (a) => control.needsApproval(num0(a[0]), rec(a[1]), approver: false),
    'orderDue': (a) => switch (control.orderDue(rec(a[0]), '${a[1]}', recs(a[2]))) { null => null, final d => {'since': d} },
    'miniSize': (a) => mini.miniSize(rec(a[0])),
    'miniCount': (a) => mini.pickMini([for (final p in recs(a[0])) (id: '${p['id']}', name: '${p['name']}', stock: num0(p['stock']), sold: num0(p['sold']), value: num0(p['value']))],
        counted: mini.lastCounted(recs(a[1]), 'main'), today: '2026-12-30', size: _i(a[2])),
    'staffBoard': (a) => [for (final r in board.staffBoard(recs(a[0]), '${a[1]}', branch: _text(a[2]))) {'name': r.name, 'total': r.total, 'n': r.n, 'share': r.share, 'leader': r.leader}],
    'momoCheck': (a) {
      final m = board.momoCheck(recs(a[0]), '${a[1]}');
      return {'n': m.n, 'total': m.total, 'confirmed': m.confirmed, 'typed': m.typed, 'noRef': m.noRef, 'toCheck': m.toCheck};
    },
    'whoIsIn': (a) => [for (final w in board.whoIsIn(recs(a[0]), '${a[1]}', branch: _text(a[2]))) {'name': w.name, 'since': w.since, 'in': w.isIn, 'left': w.left}],
    'tempsMissing': (a) => board.tempsMissing(recs(a[0]), '${a[1]}', '${a[2]}'),
    'yesterdayOpen': (a) => board.yesterdayOpen(recs(a[0]), recs(a[1]), '${a[2]}', '${a[3]}'),
    'periodRange': (a) {
      final r = dash.periodRange('${a[0]}', now: DateTime.parse('${a[1]}T10:00:00'));
      return {'from': r.from, 'to': r.to, 'prevFrom': r.prevFrom, 'prevTo': r.prevTo};
    },
    'topMedicines': (a) => [
          for (final t in dash.topMedicines(recs(a[0]).map(Sale.fromRecord), '${a[1]}', '${a[2]}', by: '${a[3]}', limit: _i(a[4])))
            {'name': t.name, 'qty': t.qty, 'amount': t.amount, 'cost': t.cost, 'profit': t.profit},
        ],
    'stockHealth': (a) {
      final list = recs(a[0]), by = {for (final p in list) '${p['id']}': p};
      final h = dash.stockHealth(list.map(Product.fromRecord), (id) => [for (final b in recs(by[id]!['lots'])) _batch(b)], (id) => num0(by[id]!['stock']), warn: _i(a[1]), now: _now);
      return {'score': h.score, 'good': h.good, 'soon': h.soon, 'expired': h.expired, 'low': h.low, 'out': h.out, 'tracked': h.tracked, 'drivers': [for (final d in h.drivers) [d.key, d.label, d.danger]], 'insight': {'title': h.title, 'text': h.text}};
    },
  },
  'deliveries': {
    'missingStock': (a) => dstock.missingStock(_r(a[0]), recs(a[1])),
    'deliveriesMissing': (a) => [for (final e in dstock.deliveriesMissing(recs(a[0]), recs(a[1]), '${a[2]}').entries) [e.key, e.value]],
    'resendOrder': (a) {
      var n = 0;
      return [for (final (ch, txn) in dstock.resendOrder(recs(a[0]), () => 'x${++n}')) [ch['t'], ch['id'], txn]];
    },
  },
  'history': {
    'keeps': (a) => history.keeps('${a[0]}', _r(a[1]), '${a[2]}'),
    'deliveryOf': (a) => home.deliveryOf(rec(a[0]), rec(a[1]), id: 'd1', user: 'Amina', userId: 'u1', branchId: 'main', at: '2026-01-05T08:00:00.000Z'),
    'deliveryProblem': (a) => home.deliveryProblem(rec(a[0])),
    'riderText': (a) => home.riderText(rec(a[0]), 'Test Pharmacy', _fmt),
  },
  'menu': {
    'nav': (a) => [for (final g in _nav) [g.$1, [for (final p in g.$2) [p.$1, p.$2, p.$3, p.$4, p.$5]]]],
    'hubs': (a) => [for (final h in menu.hubs) [h.$1, [for (final p in h.$2) if (p != '/sync') p]]], // Sync & storage: this app's own page
    'viewOf': (a) => menu.viewOf,
    'tabSets': (a) => {for (final e in menu.tabSets.entries) e.key: [for (final s in e.value) [s.$1, s.$2]]},
    'barPages': (a) => [for (final p in landing.barPages) [p.$1, p.$2, p.$3]],
    'everyday': (a) => landing.everyday,
    'homeFor': (a) => landing.homeFor('${a[0]}', (a[1]! as List).contains),
    'chosenTabs': (a) {
      final t = landing.chosenTabs((a[0]! as List).cast(), (a[1]! as List).contains, (p) => p != a[2]);
      return [t.left, t.sell, t.right];
    },
    'menu': (a) {
      final can = (a[0]! as List).cast<String>();
      final mine = [for (final g in _nav) if (g.$2.where((p) => landing.mayAny(p.$4, can.contains)).toList() case final l when l.isNotEmpty) menu.MenuGroup(g.$1, [for (final p in l) menu.MenuItem(p.$1, p.$2, badge: p.$3)])];
      final x = menu.shortMenu(menu.officeMenu(menu.foldMenu(mine, can.contains)), menu.firstPages('${a[1]}', _r(a[2])), '${a[3]}');
      return [[for (final g in x.menu) [g.name, [for (final it in g.items) [it.path, it.label, it.badge, it.all]]]], x.hidden];
    },
    'countText': (a) => menu.countText('${a[0]}', _i(a[1]), {'expired': _i(rec(a[2])['expired'])}),
    'isUrgent': (a) => menu.isUrgent('${a[0]}', {'expired': _i(rec(a[1])['expired'])}),
    'barBadges': (a) => menu.barBadges((a[0]! as List).cast(), (a[1]! as List).cast()),
  },
  'themes': {
    'ids': (a) => [[for (final p in palettes) [p.id, p.extra]], [for (final p in paletteTwins) p.id]],
    'paint': (a) => _paint('${a[0]}'),
    'twinFor': (a) => twinOf('${a[0]}', a[1] == 'dark') ?? '',
    'currentThemeId': (a) => currentPaletteId('${a[0]}'),
    'brand': (a) {
      setBrandColor('${a[0]}');
      final got = [_paint('brand'), _paint('brand-dark')];
      setBrandColor('');
      return got;
    },
    'allowedThemes': (a) => [for (final p in allowedPalettes(a[0] as Map?)) p.id],
    'paletteFor': (a) => paletteFor(a[0] == 'dark', [for (final id in a[1] as List) paletteById('$id')], '${a[2]}'),
    'daypart': (a) => daypart(DateTime.parse('${a[0]}')),
    'inHours': (a) => inHours(DateTime.parse('${a[0]}'), '${a[1]}', '${a[2]}'),
    'scheduledTheme': (a) => scheduledTheme(LookSchedule.of(a[0]), DateTime.parse('${a[1]}'), (a[2] as List).cast<String>()),
    'formColour': (a) => switch (formColour('${a[0]}')) { null => '', final c => '#${(c & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}' },
    'staffHue': (a) => staffHue('${a[0]}'),
    'lookForUser': (a) => lookForUser(rec(a[0]), rec(a[1])['lookByRole']),
  },
  'meaning': {
    'pageColour': (a) => meaning.sectionOf('${a[0]}'),
    'pageInfo': (a) => pageInfo['${a[0]}'],
    'figureLevel': (a) => meaning.figureLevel('${a[0]}', warning: a[1] == true),
    'act': (a) => meaning.actOf('${a[0]}', main: a[1] == true).name,
  },
  'aiplan': {
    'clampBox': (a) => _boxOut(reader.clampBox(_boxIn(a[0]))),
    'boxPixels': (a) {
      final p = reader.boxPixels(_boxIn(a[0]), (a[1]! as num).toInt(), (a[2]! as num).toInt());
      return {'sx': p.sx, 'sy': p.sy, 'sw': p.sw, 'sh': p.sh};
    },
    'cantAnswer': (a) => reader.cantAnswer(a[0] as int?),
    'laterMayWork': (a) => reader.laterMayWork(a[0] as int?),
    'merged': (a) => reader.merged('${a[0]}', recs(a[1])),
    'infoKey': (a) => infoKey('${a[0]}', (a[1]! as List).cast()),
    'planState': (a) {
      final r = plan.planState(a[0] == null ? null : rec(a[0]), '${a[1]}');
      return {'state': r.state, 'daysLeft': r.daysLeft};
    },
    'planLine': (a) => plan.planLine(rec(a[0]), '${a[1]}'),
  },
  'everyday': {
    'occurs': (a) => calendar.occurs(rec(a[0]), '${a[1]}'),
    'googleLink': (a) => calendar.googleLink(rec(a[0])),
    'icsFile': (a) => calendar.icsFile(recs(a[0]), '${a[1]}', now: _now),
    'monthCells': (a) => calendar.monthCells('${a[0]}'),
    'autoEvents': (a) => [
          for (final e in calendar.autoEvents(
              prescriptions: recs(rec(a[0])['prescriptions']),
              customerNames: {for (final c in recs(rec(a[0])['customers'])) '${c['id']}': '${c['name']}'},
              products: [for (final p in recs(a[1])) (id: '${p['id']}', name: '${p['name']}', stock: num0(p['stock']).toDouble())],
              batchesOf: (id) => [for (final b in recs(rec(a[2])[id])) fefo.BatchStock(id: '${b['id']}', qty: num0(b['qty']).toDouble(), batch: '${b['batch']}', expiry: '${b['expiry']}')],
              today: '2026-12-30'))
            [e['id'], e['kind'], e['date'], e['title']],
        ],
    'onDay': (a) => [for (final e in calendar.onDay(recs(a[0]), recs(a[1]), '${a[2]}')) [e['id'], e['kind']]],
    'weatherName': (a) => weather.describeWeather(a[0] as num?).$1,
    'storageLimits': (a) { final l = storageLimits(PharmacySettings.fromRecord(rec(a[0]))); return {'roomMax': l.roomMax, 'roomMin': l.roomMin, 'fridgeMin': l.fridgeMin, 'fridgeMax': l.fridgeMax, 'humidityMax': l.humidityMax, 'hotAlert': l.hotAlert}; },
    'storageAdvice': (a) => [for (final x in weather.storageAdvice(a[0] as Map?, storageLimits(PharmacySettings.fromRecord(rec(a[1]))))) [x.$1, x.$2]],
    'inRange': (a) { final r = rec(a[0]); return tempInRange('${r['place']}', num0(r['temp']).toDouble(), PharmacySettings.fromRecord(rec(a[1])), r['humidity'] as num?); },
    'sixHourReadings': (a) => [for (final r in weather.sixHourReadings(a[0] as Map?)) {'time': r.time, 'temp': r.temp, 'humidity': r.humidity}],
    'tipFor': (a) { final t = tipFor('${a[0]}', _i(a[1])); return {'text': t.text, 'source': t.source}; },
    'insights': (a) { final x = _ideas(a); return [for (final l in [x.shortExpiry, x.slow, x.highValue, x.highMargin]) [for (final i in l) [i.kind, i.p.id, i.note, i.staff]]]; },
    'slides': (a) => [
          for (final s in slidesFor(_ideas(a), _now, IdleCards.fromJson({'cards': a[2], 'tips': a[3]})))
            s.isTip ? ['tip', s.tip!.text, s.tip!.source, s.ai] : [s.item!.kind, s.item!.p.id, s.headline ?? '', false],
        ],
  },
  'find': {
    'find': (a) {
      final o = a[1] as Map, w = a[2] as Map, stock = {for (final p in recs(w['products'])) p['id']: num0(p['stock'])};
      final kept = {for (final p in recs(w['products'])) p['id']: p};
      return [
        for (final h in omni.find('${a[0]}',
            commands: [for (final c in recs(w['commands'])) (label: '${c['label']}', words: '${c['words']}', hint: '', act: '')],
            pages: [for (final p in recs(w['pages'])) (to: '${p['to']}', label: '${p['label']}', hint: '')],
            recent: [for (final r in o['recent'] as List) '$r'],
            products: [for (final p in kept.values) Product.fromJson(p)],
            stockOf: (p) => stock[p.id]!,
            clients: [for (final c in recs(w['customers'])) Customer.fromJson(c)],
            sales: recs(w['sales']), money: (n) => '$n', can: {for (final c in o['can'] as List) '$c'}, online: o['online'] == true, linked: o['linked'] == true))
          [h.section, h.label, h.dot, h.kind == omni.Found.note],
      ];
    },
    'ownerFacts': (a) {
      final stock = {for (final p in recs(a[0])) p['id']: num0(p['stock'])}, b = a[1] as Map;
      return ownerFacts([for (final p in recs(a[0])) Product.fromJson(p)], (id) => stock[id]!,
          (id) => [for (final x in recs(b[id])) fefo.BatchStock(id: '', batch: '${x['batch']}', qty: num0(x['qty']), expiry: '${x['expiry']}', cost: num0(x['cost']))], recs(a[2]), now: _now);
    },
  },
  'tools': {
    'blocks': (a) => [[for (final b in notes.blockTypes) [b.$1, b.$2, b.$3, b.$4]], notes.covers],
    'templates': (a) => [for (final t in notes.noteTemplates) [t.id, t.title, t.icon, [for (final b in t.blocks()) {...b}..remove('id')]]],
    'slashMatches': (a) => [for (final b in notes.slashMatches('${a[0]}')) b.$1],
    'shortcut': (a) => notes.shortcut('${a[0]}'),
    'readable': (a) => notes.readable(rec(a[0])),
    'progress': (a) { final p = notes.progress(rec(a[0])); return {'done': p.done, 'total': p.total}; },
    'pageText': (a) => notes.pageText(rec(a[0])),
    'numberOf': (a) => notes.numberOf(recs(a[0]), _i(a[1])),
    'childrenOf': (a) => [for (final n in notes.childrenOf(recs(a[0]), a[1] as String?)) n['id']],
    'branchIds': (a) => notes.branchIds(recs(a[0]), '${a[1]}'),
    'pathTo': (a) => [for (final n in notes.pathTo(recs(a[0]), '${a[1]}')) n['id']],
    'faqIds': (a) => [for (final f in help.faq) [f.id, f.question]],
    'searchFaq': (a) => [for (final f in help.searchFaq('${a[0]}', [for (final f in (a[1]! as List).cast<List<Object?>>()) (id: '${f[0]}', question: '${f[1]}', answer: '${f[2]}')])) f.id],
    'toCSV': (a) => toCsv(recs(a[0])),
    'supportMessage': (a) { final o = rec(a[0]); return help.supportMessage(pharmacy: '${o['pharmacy']}', user: '${o['user']}', version: '${o['version']}', extra: '${o['extra'] ?? ''}'); },
    'intlPhone': (a) => help.intlPhone('${a[0]}'),
  },
  'access': {
    'tables': (a) => recordTables,
    'groups': (a) => [for (final (g, l) in access.permissionGroups) [g, [for (final (k, t) in l) [k, t]]]],
    'costPermissions': (a) => access.costPermissions,
    'features': (a) => [for (final (k, l) in access.features) [k, l]],
    'permsVersion': (a) => access.permsVersion,
    'featureSet': (a) => access.featureSet(_r(a[0])),
    'permissionsOf': (a) => access.permissionsOf(_roles(a[0]), '${a[1]}').toList()..sort(),
    'rolesOf': (a) => [for (final r in access.rolesOf(_roles(a[0]))) [r.id, r.name, r.builtIn]],
    'maxDiscountOf': (a) => access.maxDiscountOf(_roles(a[0]), '${a[1]}'),
    'seesCosts': (a) => access.seesCosts(access.permissionsOf(_roles(a[0]), '${a[1]}')),
  },
  'receipt': {
    'ascii': (a) => escpos.ascii(a[0]),
    'wrap': (a) => escpos.wrap(a[0], _i(a[1])),
    'twoCols': (a) => escpos.twoCols(a[0], a[1], _i(a[2])),
    'drawerKick': (a) => escpos.drawerKick(_i(a[0])),
    'testPageBytes': (a) { final o = rec(a[0]); return base64Encode(escpos.testPageBytes(paper: _i(o['paper']), detail: '${o['detail'] ?? ''}', kick: _i(o['kick']))); },
    'fiscalText': (a) => escpos.fiscalText(_r(a[0])),
    'receiptBytes': (a) {
      final o = rec(a[1]);
      return base64Encode(escpos.receiptBytes(rec(a[0]), settings: rec(o['settings']), branchName: '${o['branchName']}', address: '${o['address']}', when: '${o['when']}', paper: _i(o['paper']),
          kick: _i(o['kick']), cut: o['cut'] == true, fiscal: _r(o['fiscal']), fmt: _fmt, date: _dmy));
    },
  },
  'delivery': {
    'unitForForm': (a) => receiving.unitForForm('${a[0] ?? ''}'),
    'numOrBlank': (a) => buying.numOrBlank(a[0]),
    'unitCost': (a) => buying.unitCost(rec(a[0])),
    'baseCost': (a) => buying.baseCost(rec(a[0])),
    'lineTotal': (a) => buying.lineTotal(rec(a[0])),
    'editLine': (a) {
      final l = buying.editLine(rec(a[0]), rec(a[1]));
      return {for (final k in ['qty', 'cost', 'total']) k: '${l[k] ?? ''}', 'by': l['by']};
    },
    'packSizeInName': (a) => review.packSizeInName(a[0]),
    'costUp': (a) => review.costUp(num0(a[0]), num0(a[1])),
    'farFrom': (a) => review.farFrom(num0(a[0]), num0(a[1])),
    'guessPackSize': (a) {
      final o = rec(a[0]);
      return review.guessPackSize(cost: num0(o['cost']), lastCost: num0(o['lastCost']), sizes: [for (final x in o['sizes']! as List) num0(x)], names: (o['names']! as List).cast());
    },
    'packCostSlips': (a) {
      final meds = {for (final m in recs(a[1])) '${m['id']}': m};
      return [
        for (final x in review.packCostSlips([for (final l in recs(a[0])) (productId: l['productId'] as String?, name: '${l['name']}', invoiceName: '${l['invoiceName'] ?? ''}', cost: num0(l['cost']), price: num0(l['price']))], (id) => meds[id]))
          {'name': x.name, 'cost': x.cost, 'last': x.last, 'price': x.price, 'unit': x.unit, 'size': x.size},
      ];
    },
    'deliveryReview': (a) {
      final o = rec(a[0]);
      final r = review.deliveryReview(
        lines: [for (final l in recs(o['lines'])) review.ReviewLine(productId: l['productId'] as String?, name: '${l['name']}', qty: num0(l['qty']), cost: num0(l['cost']), price: num0(l['price']), expiry: '${l['expiry']}')],
        known: {for (final m in recs(a[1])) '${m['id']}': (cost: num0(m['cost']), price: num0(m['price']))},
        purchases: recs(o['purchases']), supplierId: '${o['supplierId']}', supplierName: '${o['supplierName']}', invoice: '${o['invoice']}', date: '${o['date']}', today: '${o['today']}',
        total: num0(o['total']), invoiceTotal: o['invoiceTotal'], dateRead: o['dateRead'] == true, money: (n) => 'UGX ${jsText(jsRound(n))}', showDate: (d) => d,
      );
      return {'summary': r.summary, 'warnings': r.warnings};
    },
    'scans': (a) {
      var c = const scans.DeliveryCheck();
      final ls = recs(a[0]), ps = [for (final p in recs(a[1])) Product.fromRecord(p)], said = <Object>[];
      for (final code in a[2] as List) {
        final r = scans.scanInto(c, ls, ps, '$code');
        c = r.check;
        said.add([r.text, r.lineKey]);
      }
      final s = scans.checkSummary(c, ls, (l) => '${l['name']}');
      Object line(scans.CheckLine l) => {'name': l.name, 'got': l.got, 'want': l.want};
      return {'said': said, 'sum': {'missing': s.missing.map(line).toList(), 'over': s.over.map(line).toList(), 'extra': [for (final x in s.extra) {'code': x.code, 'name': x.name}]}};
    },
    'rankProducts': (a) {
      final ps = [for (final p in recs(a[1])) Product.fromRecord(p)], o = rec(a[2]), stock = {for (final p in recs(a[1])) '${p['id']}': num0(p['stock'])};
      return [for (final r in naming.rankProducts('${a[0]}', ps, learned: o['learned'] == null ? null : rec(o['learned']).cast(), alt: o['alt'] as String?, stockOf: (p) => stock[p.id] ?? 0)) {'id': r.p.id, 'sure': r.sure, 'why': r.why}];
    },
    'matchSupplier': (a) {
      final l = recs(a[1]), i = naming.matchSupplierName('${a[0]}', [for (final x in l) '${x['name']}']);
      return i == null ? null : l[i]['id'];
    },
    'learnedNames': (a) => naming.learnedNames(recs(a[0])),
    'fillFromLast': (a) {
      final o = rec(a[0]), last = rec(a[1]);
      final r = reading.fillFromLast(batch: '${o['batch']}', expiry: '${o['expiry']}', check: o['check']! as List, lastBatch: last['batch'] as String?, lastExpiry: last['expiry'] as String?, today: '${a[2]}');
      return {'batch': r.batch, 'expiry': r.expiry, 'used': r.used};
    },
    'normDate': (a) => reading.normDate(a[0]),
    'oldDeliveryDays': (a) => buying.oldDeliveryDays('${a[0]}', '${a[1]}'),
    'confidenceOf': (a) => switch (reading.confidenceOf(a[0])) { (final x, final y) => [x, y], _ => null },
    'needsCheck': (a) => buying.needsCheck(rec(a[0])),
    'checkText': (a) => reading.checkTextOf(rec(a[0])),
  },
  'medicines': {
    'stockLedger': (a) {
      final db = rec(a[0]), o = rec(a[1]), w = rec(db['_window']);
      return ledger.stockLedger(recs(db['movements']), productId: '${o['productId']}', branchId: '${o['branchId']}', window: o['whole'] == true ? '' : '${w['W'] ?? ''}', stock: recs(w['stock']));
    },
    'typedPrice': (a) => prices.typedPrice(a[0], rec(a[1]), a[2]),
    'priceDiff': (a) => prices.priceDiff(_r(a[0]), _r(a[1])),
    'howOf': (a) => prices.howOf('${a[0]}'),
    'withBranchReorder': (a) => branches.withBranchReorder(rec(a[0]), '${a[1]}', a[2]),
    'withBranchPrice': (a) => branches.withBranchPrice(rec(a[0]), '${a[1]}', a[2]),
    'setReorderHere': (a) => branches.setReorderHere(rec(a[0]), '${a[1]}', num0(a[2])),
    'unitPresets': (a) => [for (final k in packs.unitPresets(Product.fromRecord({'id': 'p', ...rec(a[0])}).packs)) {'name': k.name, 'size': k.size, 'note': k.note}],
    'packText': (a) => packs.packText(Product.fromRecord({'id': 'p', ...rec(a[0])}), num0(a[1])),
    'packSlip': (a) {
      final x = packs.packSlip(Product.fromRecord({'id': 'p', ...rec(a[0])}), num0(a[1]), num0(a[2]));
      return x == null ? null : {'pack': x.pack.name, 'units': x.units};
    },
    'reasonNote': (a) => control.reasonNote('${a[0]}', a[1] as String?),
    'reasonReady': (a) => control.reasonReady('${a[0]}', a[1] as String?),
    'lossOf': (a) => control.lossOf([for (final x in recs(a[0])) (qty: num0(x['qty']), cost: num0(x['cost']))]),
    'adjustmentBurst': (a) => control.adjustmentBurst(recs(a[0]), '${a[1]}', '${a[2]}'),
  },
  'putback': {
    'raisedSince': (a) => dstock.raisedSince(rec(a[0]), recs(a[1]), recs(a[2])),
    'missingValue': (a) => dstock.missingValue(recs(a[0])),
    'restoreId': (a) => dstock.restoreId(rec(a[0]), rec(a[1])),
    'restoreTime': (a) => dstock.restoreTime('${a[0]}', '${a[1]}', '${a[2]}'),
  },
  'buying': {
    'recalledBatches': (a) => recall.recalledBatches(recs(a[0]), recs(a[1]), '${a[2]}'),
    'recallRows': (a) => [for (final r in recall.recallRows(recs(a[0]), recs(a[1]))) {'s': r.sale['id'], 'qty': r.qty, 'i': r.item['id']}],
    'callList': (a) => [for (final p in recall.callList(recall.recallRows(recs(a[0]), recs(a[1])), recs(a[2])))
      {'key': p.key, 'name': p.name, 'phone': p.phone, 'idNo': p.idNo, 'qty': p.qty, 'receipts': p.receipts, 'last': p.last}],
    'reassignTargets': (a) => [for (final b in swap.reassignTargets([for (final b in recs(a[0])) BatchStock(id: '${b['id']}', batch: '', expiry: '${b['expiry']}', qty: num0(b['qty']).toDouble())], _text(a[1]), '2026-12-30')) b.id],
    'reassignPlan': (a) {
      final t = a[2] as Map?, r = swap.reassignPlan(fromId: _text(a[0]), short: num0(a[1]).toDouble(), targetId: t?['id'] as String?, targetQty: num0(t?['qty']).toDouble());
      return {'error': r.error, 'qty': r.qty, 'left': r.left};
    },
    'lowHere': (a) => asking.lowHere(recs(a[0]), (b, id) => num0(rec(a[1])['$b|$id']).toDouble(), 'main', '${a[2]}'),
    'linesToSend': (a) => asking.linesToSend(rec(a[0]), (id) => num0(rec(a[1])['main|$id']).toDouble()),
    'moveBeforeExpiry': (a) => [for (final x in expiring.moveBeforeExpiry(products: recs(a[0]), stockOf: (id) => num0(recs(a[0]).firstWhere((p) => p['id'] == id)['stock']).toDouble(),
        batchesOf: (id) => [for (final b in recs(rec(a[1])[id])) (qty: num0(b['qty']).toDouble(), expiry: '${b['expiry']}')], branch: 'main', others: ['b2', 'b3'],
        stockAt: (b, id) => num0(rec(a[2])['$b|$id']).toDouble(), sold: expiring.soldByBranch(recs(a[3]), now: DateTime.utc(2026, 12, 30, 9)), now: DateTime.utc(2026, 12, 30, 9)))
      {'id': x.p['id'], 'toId': x.toId, 'qty': x.qty, 'spare': x.spare, 'expiry': x.expiry, 'days': x.days, 'here': x.here, 'there': x.there}],
    'compareBranches': (a) {
      final d = rec(a[0]);
      return [for (final b in compare.compareBranches(branches: recs(d['branches']), sales: recs(d['sales']), expenses: recs(d['expenses']), movements: recs(d['movements']), costOf: control.costLookup({'p1': 100, 'p2': 250}, const {}),
          inPeriod: (x) => '$x'.compareTo('${a[1]}') >= 0 && '$x'.compareTo('${a[2]}') < 0, from: '${a[1]}', to: '${a[2]}'))
        {'id': b.id, 'name': b.name, 'count': b.count, 'revenue': b.revenue, 'average': b.average, 'profit': b.profit, 'margin': b.margin, 'expenses': b.expenses, 'losses': b.losses, 'lossPct': b.lossPct, 'left': b.left}];
    },
    'supplierScores': (a) => [for (final r in score.supplierScores(recs(a[0]), recs(a[1])))
      {'id': r.id, 'name': r.name, 'deliveries': r.deliveries, 'total': r.total, 'timed': r.timed, 'days': r.days, 'ordered': r.ordered, 'short': r.short, 'shortPct': r.shortPct, 'shortLines': r.shortLines,
        'priced': r.priced, 'move': r.move, 'rises': [for (final x in r.rises) {'name': x.name, 'from': x.from, 'to': x.to, 'pct': x.pct}]}],
    'deadStock': (a) => [for (final r in reorder.deadStock([for (final p in recs(a[0])) Product.fromRecord(p)], (id) => num0(recs(a[0]).firstWhere((p) => p['id'] == id)['stock']).toDouble(),
        {for (final e in rec(a[1]).entries) e.key: '${e.value}'}, arrived: reorder.lastArrivals(recs(a[2]), recs(a[3])), deadDays: _i(a[4]), now: DateTime.utc(2026, 12, 30, 9)))
      {'id': r.p.id, 'last': r.last, 'arrived': r.arrived, 'idle': r.idle, 'value': r.value}],
    'withBranchHours': (a) => branches.withBranchHours(rec(a[0]), '${a[1]}', '${a[2]}', '${a[3]}'),
    'validQty': (a) => reorder.validOrderQty('${a[0]}'),
    'roundToPack': (a) => reorder.roundToPack(num0(a[0]).toDouble(), a[1] as num?),
  },
  'entrychecks': {
    'dateWarning': (a) => entry.dateWarning(a[0], '${a[1]}') ?? '',
    'amountWarning': (a) => entry.amountWarning(a[0], a[1]! as List, (n) => 'UGX ${jsText(n)}') ?? '',
    'overpaid': (a) => entry.overpaid(num0(a[0]), num0(a[1])),
  },
  'custmerge': {
    'clientAliases': (a) => cust.clientAliases(recs(a[0])),
    'duplicateClients': (a) => [for (final g in cust.duplicateClients(recs(a[0]))) {'why': g.why, 'items': [for (final c in g.items) c['id']]}],
    'mergeDoubts': (a) => cust.mergeDoubts(recs(a[0])),
    'keptClient': (a) => cust.keptClient(rec(a[0]), recs(a[1])),
    'asKept': (a) => cust.asKept('${a[0]}', recs(a[1]), _links(a[2])),
    'ownClient': (a) => cust.ownClient('${a[0]}', rec(a[1]), rec(a[2]), cust.clientAliases(recs(a[3]))),
    'foldFigures': (a) => cust.foldFigures({for (final e in rec(a[0]).entries) e.key: num0(e.value).toDouble()}, _links(a[1])),
  },
  'insight': {
    'expiryLine': (a) => [for (final x in insight.expiryLine(_lots(a[0]), now: _clock)) {'id': x.id, 'batch': x.batch, 'expiry': x.expiry, 'qty': x.qty, 'days': x.days, 'at': x.at, 'tone': x.tone}],
    'expiryByMonth': (a) => [for (final x in insight.expiryByMonth([for (final b in _lots(a[0])) (expiry: b.expiry, qty: b.qty, cost: b.cost != 0 ? b.cost : 50.0)], from: _clock)) {'y': x.y, 'm': x.m, 'value': x.value, 'batches': x.batches}],
    'expiryOffer': (a) {
      final o = insight.expiryOffer(rec(a[0]), _lots(a[1]), num0(a[2]).toDouble(), now: _clock);
      return o == null ? null : {'pct': o.pct, 'price': o.price, 'qty': o.qty, 'batch': o.batch, 'until': o.until};
    },
    'marginOf': (a) {
      final m = insight.marginOf(rec(a[0]));
      return m == null ? null : {'pct': m.pct, 'each': m.each, 'thin': m.thin, 'loss': m.loss};
    },
    'priceTrend': (a) {
      final t = insight.priceTrend(recs(a[0]), 'p1');
      return t == null ? null : {'points': [for (final p in t.points) {'date': p.date, 'cost': p.cost, 'supplier': p.supplier}], 'change': t.change, 'min': t.min, 'max': t.max};
    },
    'soldPerDay': (a) => insight.soldPerDay(recs(a[0]), 'p1', branchId: '${a[1]}', now: _clock),
  },
  'checks': {
    'removedBy': (a) {
      final r = checks.removedBy(rec(a[0]));
      return r == null ? null : {'amount': r.amount, 'text': r.text};
    },
    'staffChecks': (a) {
      final r = checks.staffChecks(recs(a[0]), (d) => '$d'.compareTo('${a[1]}') >= 0 && '$d'.compareTo('${a[2]}') < 0, (s) => a[3] == '' || s['branchId'] == a[3]);
      return {
        'list': [for (final c in r.list) {'id': c.id, 'date': c.date, 'who': c.who, 'what': c.what, 'receipt': c.receipt, 'amount': c.amount, 'why': c.why, 'ok': c.ok}],
        'people': [for (final p in r.people) {'name': p.name, 'sold': p.sold, 'refunds': p.refunds, 'refundValue': p.refundValue, 'discounts': p.discounts, 'discountValue': p.discountValue,
          'removed': p.removed, 'removedValue': p.removedValue, 'given': p.given, 'share': p.share}],
      };
    },
    'samePhone': (a) => entry.samePhone(a[0], a[1], recs(a[2])),
  },
  'counts': {
    'movedAfter': (a) => counting.movedAfter(recs(a[0]), _lot(a[1]), '${a[2]}'),
    'lotChange': (a) => counting.lotChange(recs(a[0]), recs(a[1]), _lot(a[2])),
    'countDiff': (a) {
      final l = rec(a[0]), o = a.length > 1 && a[1] != null ? rec(a[1]) : const <String, Object?>{};
      return counting.countDiff(counted: num0(l['qty']), sys: num0(l['sys']), at: l['at'] as String?, current: num0(o['current']), after: num0(o['after']));
    },
    'scanStep': (a) => counting.scanStep(Product.fromRecord({'id': 'p', ...rec(a[0])})),
    'repack': (a) => counting.repack(rec(a[0]), a[1]),
    'soldByBranch': (a) => expiring.soldByBranch(recs(a[0]), days: 30, now: DateTime.utc(2026, 12, 30, 9)),
  },
  'till': {
    'clearanceRule': (a) {
      final r = clearance.clearanceRule(rec(a[0]));
      return r == null ? null : {'days': r.days, 'pct': r.pct, 'cashiers': r.cashiers};
    },
    'clearanceFor': (a) {
      final r = _r(a[0]);
      final o = clearance.clearanceFor(r == null ? null : (days: _i(r['days']), pct: num0(r['pct']), cashiers: r['cashiers'] == true),
          [for (final t in recs(a[1])) sales.Allocation(batchId: null, qty: num0(t['qty']), batch: '', expiry: '${t['expiry'] ?? ''}')], now: _now);
      return o == null ? null : {'short': o.short, 'all': o.all, 'days': o.days, 'pct': o.pct};
    },
    'clearancePrice': (a) => clearance.clearancePrice(num0(a[0]), num0(a[1]), num0(a[2])),
    'basketSplit': (a) => clearance.basketSplit(
          [for (final l in recs(a[0])) (id: '${l['id']}', qty: num0(l['qty']), kit: l['kit'] != null, allowExpired: l['allowExpired'] == true)],
          (id) => [for (final b in recs(rec(a[1])[id])) fefo.BatchStock(id: '${b['id']}', qty: num0(b['qty']), batch: '${b['batch']}', expiry: '${b['expiry']}')], now: _now,
        ).map((id, l) => MapEntry(id, [for (final t in l) {'batchId': t.batchId, 'qty': t.qty, 'batch': t.batch, 'expiry': t.expiry}])),
    'retailAt': (a) => branches.retailAt(rec(a[0]), '${a[1]}', rec(a[2])),
    'reorderAt': (a) => branches.reorderAt(rec(a[0]), '${a[1]}'),
    'hoursOf': (a) {
      final h = branches.hoursOf(rec(a[0]), '${a[1]}');
      return {'open': h.open, 'close': h.close};
    },
    'openNow': (a) => branches.openNow((open: '${rec(a[0])['open']}', close: '${rec(a[0])['close']}'), DateTime.parse('2026-12-30T${a[1]}:00')),
    'largeCash': (a) => entry.largeCash(num0(a[0]), rec(a[1])),
    'missedNote': (a) {
      final o = rec(a[0]);
      try {
        return missed.missedNote(id: '', date: '', productId: o['productId'] as String?, name: '${o['name'] ?? ''}', qty: o['qty'] ?? 1, user: '${o['user'] ?? ''}',
            branchId: '${o['branchId'] ?? 'main'}', reason: '${o['reason'] ?? 'out'}')..remove('id')..remove('date');
      } on missed.NothingAsked catch (e) {
        return {'error': '$e'};
      }
    },
    'lostDemand': (a) => [for (final e in missed.lostDemand(recs(a[0]), since: '${rec(a[1])['since']}', branchId: rec(a[1])['branchId'] as String?).entries) [e.key, _asked(e.value)]],
    'unstockedAsks': (a) => missed.unstockedAsks(recs(a[0]), since: '${rec(a[1])['since']}', branchId: rec(a[1])['branchId'] as String?).map(_asked).toList(),
  },
  'stock': {
    'allocate': (a) => [for (final x in fefo.allocateBooked(recs(a[0]).map(_batch).toList(), num0(a[1]), allowExpired: a[2] == true, now: _now)) {'batchId': x.batchId, 'qty': x.qty, 'batch': x.batch, 'expiry': x.expiry}],
    'removalSplit': (a) {
      try {
        return [for (final x in fefo.removalSplit(recs(a[0]).map(_batch).toList(), '${a[1]}', num0(a[2]))) {'batchId': x.batchId, 'qty': x.qty, 'batch': x.batch}];
      } on fefo.NotEnoughStock catch (e) {
        return {'error': e.message};
      }
    },
    'allocCost': (a) => fefo.allocCost([for (final x in recs(a[0])) (batchId: x['batchId'] as String?, qty: num0(x['qty']))], (id) => num0(rec(a[1])[id]), num0(a[2])),
    'mixedCost': (a) => fefo.mixedCost(num0(a[0]), num0(a[1]), num0(a[2]), num0(a[3])),
    'expiryLevel': (a) => fefo.expiryLevel('${a[0]}', today: DateTime.parse('${a[1]}')),
    'startPack': (a) {
      final p = Product.fromRecord(rec(a[0]));
      final k = packs.startPack(p, PharmacySettings.fromJson(rec(a[1])), num0(rec(a[0])['stock']), wholesale: a[2] == true);
      return k == null ? null : {'name': k.name, 'size': k.size, if (k.price > 0) 'price': k.price, if (k.wholesale > 0) 'wholesale': k.wholesale};
    },
    'packPrice': (a) => packs.packPrice(Pack.fromJson(rec(a[0])), num0(a[1]), wholesale: a[2] == true),
    'unitScaleAt': (a) => packs.unitScaleAt(rec(a[0]), a[1]),
    'unitChange': (a) {
      final o = rec(a[1]);
      try {
        final x = packs.unitChange(rec(a[0]), to: '${o['to']}', factor: num0(o['factor']), lots: recs(o['lots']), batches: recs(o['batches']), at: '${o['at']}', by: '${o['by']}', decimals: _i(o['decimals']));
        return {'product': x.product, 'moves': x.moves, 'batches': x.batches};
      } on packs.UnitChangeProblem catch (e) {
        return {'error': e.message};
      }
    },
    'kitView': _kitView,
    'kitActive': (a) => kits.kitActive(rec(a[0])),
    'stockParts': (a) => [for (final (id, b, q) in kits.kitStockParts(rec(a[0])) ?? const <(String, String?, double)>[]) {'productId': id, 'batchId': b, 'qty': q}],
    'unitsUsed': (a) => [for (final (id, q) in kits.unitsUsed(rec(a[0]))) [id, q]],
    'kitContents': (a) => kits.kitContents(rec(a[0])),
    'matchTemplate': (a) {
      final meds = [for (final p in recs(a[1])) if (!kits.isKitRecord(p)) (id: '${p['id']}', name: '${p['name']}', generic: '${p['generic'] ?? ''}', inStock: num0(p['stock']) > 0)];
      return [for (final x in kits.matchTemplate(kits.kitTemplates.firstWhere((t) => t.key == a[0]).items, meds)) {'productId': x.productId, 'qty': x.qty, 'looking': x.looking}];
    },
    'branchCode': (a) => numbers.branchCode(_r(a[0])),
    'formatNumber': (a) => numbers.formatNumber('${a[0]}', '${a[1]}', _i(a[2]), _i(a[3])),
  },
  'counter': {
    'overLimit': (a) {
      final x = rec(a[0]);
      final o = cart.overLimit(limit: num0(x['limit']), owed: num0(x['owed']), total: num0(x['total']), tendered: num0(x['tendered']));
      return o == null ? null : {'limit': o.limit, 'owed': o.owed, 'adds': o.adds};
    },
    'safetyCheck': (a) {
      final who = _r(a[2]);
      final r = safetyCheck([for (final l in recs(a[0])) '${l['id']}'], [for (final p in recs(a[1])) Product.fromRecord(p)], customerName: '${who?['name'] ?? ''}', allergies: '${who?['allergies'] ?? ''}');
      return {'level': r.level, 'findings': [for (final f in r.findings) {'level': f.level, 'kind': f.kind, 'text': f.text, 'ids': f.ids}]};
    },
    'refillsLeft': (a) => refills.refillsLeft(rec(a[0])),
    'canRecordRefill': (a) => refills.canRecordRefill(rec(a[0])),
    'reminderActive': (a) => reminderActive(rec(a[0])),
    'schemeChoices': (a) => [for (final x in insurance.schemeChoices(recs(a[0]))) {'key': x.key, 'insurer': x.insurer['id'], 'scheme': x.scheme['name']}],
    'insurerBalance': (a) => insurance.insurerBalance(recs(a[0]), recs(a[1]), '${a[2]}'),
    'basketDemand': (a) => cart.basketDemand([
          for (final l in recs(a[0]))
            cart.CartLine(max: 99, id: '${l['id']}', name: '', price: 0, cost: 0, qty: num0(l['qty']), kit: l['kit'] == null ? null : cart.KitLine(icon: '', color: '', components: recs(rec(l['kit'])['components'])))
        ]),
    'withSwaps': (a) => [for (final (id, q) in kits.withSwaps([for (final x in recs(a[0])) ('${x['productId']}', num0(x['qty']))], {for (final e in rec(a[1]).entries) e.key: '${e.value}'})) {'productId': id, 'qty': q}],
  },
  'efris': {
    'unfiscalised': (a) {
      final d = rec(a[0]);
      return [for (final x in efris.unfiscalised(settings: rec(d['settings']), sales: recs(d['sales']), fiscal: recs(d['fiscal']), now: _efrisNow)) x['id']];
    },
    'creditsToDo': (a) {
      final d = rec(a[0]), r = efris.creditsToDo(settings: rec(d['settings']), sales: recs(d['sales']), fiscal: recs(d['fiscal']), now: _efrisNow);
      return {'apply': [for (final x in r.apply) x['id']], 'check': [for (final x in r.check) x['id']]};
    },
  },
  'shifts': {
    'countedOf': (a) => report.countedOf(a[0]),
    'cashRows': (a) => [for (final (k, v) in report.cashRows(rec(a[0]))) [k, v]],
    'canEditShift': (a) => report.canEditShift({for (final p in a[0]! as List) '$p'}, _r(a[1])),
    'editedShift': (a) {
      final e = rec(a[1]), m = rec(e['momo']);
      return report.editedShift(rec(a[0]), counts: rec(e['counts']), note: '${e['note']}', reason: '${e['reason']}', mtn: m['mtn'], airtel: m['airtel'], by: 'Manager', at: '2026-12-30T09:00:00.000Z');
    },
    'shiftReportRows': (a) => [for (final (k, v, big) in report.shiftReportRows(rec(a[0]), _fmt, showMoney: a[1] == true)) [k, v, big]],
    'editLines': (a) => report.editLines(rec(a[0]), _fmt, showMoney: a[1] == true),
    'noteKey': (a) => report.noteKey(rec(a[0])),
    'notesFor': (a) => [for (final n in report.notesFor(recs(a[0]), _r(a[1]), now: DateTime.parse('2026-12-30T09:00:00Z'))) {'id': n.id, 'user': n.user, 'text': n.text, 'date': n.date}],
  },
  'reports': {
    'weeklyStats': (a) {
      final w = _week(a);
      Object item(weekly.WeekItem r) => {'id': r.id, 'name': r.name, 'qty': r.qty, 'amount': r.amount};
      List<Object?> day((String, double, double) x) => [x.$1, x.$2, x.$3];
      return {
        'start': w.start, 'end': w.end, 'total': w.total, 'prevTotal': w.prevTotal, 'count': w.count, 'prevCount': w.prevCount, 'basket': w.basket, 'profit': w.profit, 'prevProfit': w.prevProfit,
        'byDay': [for (final x in w.byDay) {'label': x.$1, 'values': [x.$2, x.$3]}], 'best': {'label': day(w.best)[0], 'values': day(w.best).sublist(1)},
        'top': [for (final r in w.top) item(r)], 'risers': [for (final r in w.risers) {...item(r) as Map, 'before': r.before, 'growth': r.growth}],
        'fallers': [for (final r in w.fallers) {'id': r.id, 'name': r.name, 'qty': r.qty, 'amount': r.before, 'now': r.amount, 'growth': r.growth}],
        'staff': [for (final (n, c, v) in w.staff) {'name': n, 'n': c, 'amount': v}], 'payments': [for (final (n, v) in w.payments) [n, v]],
      };
    },
    'weeklyText': (a) => weekly.weeklyText(_week(a), money: (n) => 'UGX ${jsText(jsRound(n.toDouble()))}', pharmacy: '${a[5]}', stock: a[3] as num?, expiring: num0(a[4]).toInt()),
    'auditSentence': (a) => audit.auditSentence(rec(a[0])),
    'auditKind': (a) => audit.auditKind(rec(a[0])),
    'ago': (a) => audit.agoText('${a[0]}', _now),
    'figures': (a) {
      final p = _period(a), by = _meds(a[1]);
      return {
        'receipts': p.receipts, 'sales': p.sales.length, 'refunds': p.refunds.length, 'returned': p.returns.length, 'refunded': p.refunded, 'revenue': p.revenue, 'tax': p.tax, 'cogs': p.cogs,
        'expTotal': p.expenseTotal, 'writeOffs': p.writeOffs(by), 'pay': [for (final (k, v) in reports.sumBy([for (final s in p.sales) ...tenders.totalByMethod(s).entries], (e) => e.key, (e) => e.value)) [k, v]],
        'days': [for (final (k, v) in p.daily()) [k, v]],
        'productRows': [for (final r in reports.salesByProduct(p.sales, by)) {'product': r.product, 'qty': r.qty, 'revenue': r.revenue, 'cost': r.cost, 'profit': r.profit}],
        'vat': sumBreakdowns([for (final s in p.sales) (s, 1)]),
      };
    },
    'profitRows': (a) => [for (final r in reports.profitRows(recs(a[0]), _meds(a[1]), byCategory: a[2] == 'category')) {'key': r.key, 'name': r.name, 'qty': r.qty, 'revenue': r.revenue, 'cost': r.cost, 'profit': r.profit, 'margin': r.margin}],
    'priceCheck': (a) => [for (final r in reports.priceCheck(_meds(a[0]).values, (id) => _have(a[0], id), num0(a[1]))) [r.p.id, r.margin]],
    'consumption': (a) {
      final r = reports.consumption(recs(a[0]), _meds(a[1]), (id) => _have(a[1], id), from: '${a[2]}', to: '${a[3]}');
      return {
        'rows': [for (final x in r.rows) {'id': x.id, 'name': x.name, 'form': x.form, 'qty': x.qty, 'revenue': x.revenue, 'cost': x.cost, 'stock': x.stock, 'value': x.value, 'perDay': x.perDay, 'daysLeft': x.daysLeft, 'cumPct': x.cumPct, 'cls': x.cls}],
        'totalValue': r.total, 'idle': [for (final x in r.idle) {'id': x.p.id, 'stock': x.stock, 'value': x.value}],
      };
    },
    'staffPerformance': (a) => [for (final r in reports.staffPerformance(recs(a[0]))) {'name': r.name, 'n': r.n, 'total': r.total, 'discount': r.discount, 'discountRate': r.discountRate, 'refunds': r.refunds, 'refundValue': r.refundValue, 'edited': r.edited, 'flags': r.flags}],
    'lossReport': (a) {
      final meds = _meds(a[1]), range = a[3]! as List;
      final r = reports.lossReport(recs(rec(a[0])['movements']), from: _day('${range[0]}'), to: DateTime.parse('${range[1]}').subtract(const Duration(days: 1)).toIso8601String().substring(0, 10), branch: a[4] as String?,
          costOf: control.costLookup({for (final p in meds.values) p.id: p.cost}, {for (final b in recs(a[2])) '${b['id']}': num0(b['cost'])}), nameOf: (id) => meds[id]?.name ?? id);
      return {'lost': r.sum.lost, 'found': r.sum.found, 'sold': r.sum.sold, 'pct': r.sum.pct, 'rows': [for (final x in r.rows) {'id': x.move['id'], 'medicine': x.medicine, 'value': x.value, 'why': x.why, 'note': x.note}]};
    },
    'reportLine': (a) {
      final d = rec(a[1]), p = _period(a.sublist(1, 3) + a.sublist(4)), by = _meds(a[2]), cats = {for (final c in recs(d['expenseCategories'])) c['id']: '${c['name']}'};
      List<BatchStock> lots(String id) => [for (final b in recs(a[3])) if (b['productId'] == id) _batch({'batch': '', ...b})];
      return reports.reportLine('${a[0]}', p, sales: recs(d['sales']), products: reports.salesByProduct(p.sales, by), categoryOf: (id) => cats[id] ?? 'Other', money: _fmt, day: _day,
          stock: a[0] == 'stock' ? stockValue(by.values.where((m) => _have(a[2], m.id) > 0), lots, now: _now) : (value: 0, expired: 0));
    },
    'balanceSheet': (a) {
      final x = rec(a[0]), st = rec(x['stock']);
      List<reports.Named> named(String k) => [for (final r in recs(x[k])) ('${r['name']}', num0(r['amount']))];
      final b = reports.balanceSheet(banks: recs(x['banks']), balances: {for (final e in rec(x['balances']).entries) e.key: num0(e.value)}, stock: (value: num0(st['value']), expired: num0(st['expired'])),
          debtors: named('debtors'), insurers: named('insurers'), creditors: named('creditors'), loans: named('loans'));
      List<Object?> groups(List<reports.SheetGroup> l) => [for (final g in l) {'key': g.key, 'label': g.label, 'rows': [for (final r in g.rows) {'name': r.$1, 'amount': r.$2}], 'total': g.total}];
      return {'assets': groups(b.assets), 'liabilities': groups(b.liabilities), 'totalAssets': b.totalAssets, 'totalLiabilities': b.totalLiabilities, 'equity': b.equity, 'expiredStock': b.expiredStock};
    },
    'cashFlow': (a) {
      final book = _book(a[0]), f = reports.cashFlow(finance.ledger(book), from: '${a[1]}', to: '${a[2]}', closingNow: finance.accountBalances(book).values.fold(0, (n, v) => n + v));
      List<Object?> lines(List<reports.Named> l) => [for (final (k, v) in l) {'label': k, 'amount': v}];
      return {'operating': lines(f.operating), 'financing': lines(f.financing), 'operatingTotal': f.operatingTotal, 'financingTotal': f.financingTotal, 'net': f.net, 'opening': f.opening, 'closing': f.closing};
    },
  },
  'cash': {
    'copayOf': (a) { final x = insurance.copayOf(_r(a[0]), num0(a[1]), decimals: _i(a[2])); return {'copay': x.copay, 'insurer': x.insurer}; },
    'insurerShare': (a) => insurance.insurerShare(rec(a[0])),
    'clientOwes': (a) => insurance.clientOwes(rec(a[0])),
    'sumEntries': (a) => _sums(balances.sumEntries(_db(a[0]))),
    'broughtForward': (a) => _sums(balances.broughtForward(_db(a[0]), '${a[1]}')),
    'ledger': (a) => [for (final e in finance.ledger(_book(a[0]))) _entry(e)],
    'accountBalances': (a) => finance.accountBalances(_book(a[0])),
    'cashBook': (a) {
      final b = finance.cashBook(_book(a[0]), '${a[1]}', from: '${a[2]}', to: '${a[3]}', day: _day);
      return {'opening': b.opening, 'rows': [for (final (e, bal) in b.rows) {..._entry(e), 'bal': bal}], 'closing': b.closing};
    },
    'cashBookWhole': (a) {
      final b = finance.cashBook(_book(a[0]), '${a[1]}', from: '${a[2]}', to: '${a[3]}', whole: _book(a[4]), day: _day);
      return {'opening': b.opening, 'rows': [for (final (e, bal) in b.rows) {..._entry(e), 'bal': bal}], 'closing': b.closing};
    },
    'reconcile': (a) {
      final b = finance.cashBook(_book(a[0]), '${a[1]}', from: '${a[2]}', to: '${a[3]}', day: _day);
      final r = finance.reconcile(b, {for (final x in a[4]! as List) '$x'}, '${a[1]}', (a[5] as num?)?.toDouble());
      return {'open': r.open, 'waiting': r.waiting, 'expected': r.expected, 'difference': r.difference};
    },
    'journal': (a) => finance.journal(_book(a[0]), '${a[1]}', '${a[2]}', day: _day),
    'entriesOf': (a) => [for (final e in balances.entriesOf('${a[0]}', rec(a[1]))) e.toJson()],
    'dayCash': (a) => cash.dayCash(_db(a[0]), a[1] as String?, '${a[2]}', dayOf: _day).toRecord(),
    'daySnapshot': (a) => days.daySnapshot(_db(a[0]), a[1] as String?, '${a[2]}', dayOf: _day),
    'shiftCash': (a) {
      final x = cash.shiftCash(_db(a[0]), rec(a[1]), '${a[2]}', dayOf: _day), float = num0(rec(a[1])['float']);
      return {...x.toRecord()..remove('net'), 'float': float, 'expected': x.expected(float)};
    },
    'momoExpected': (a) { final x = momo.momoExpected(_db(a[0]), rec(a[1]), rec(a[2]), '${a[3]}'); return {'mtn': x.mtn, 'airtel': x.airtel, 'unknown': x.unknown}; },
    'momoCashup': (a) => momo.momoCashup(_momo(a[0]), mtn: rec(a[1])['mtn'], airtel: rec(a[1])['airtel']),
    'momoAudit': (a) => momo.momoAudit(a[0], _fmt),
    'momoRows': (a) => [for (final (l, v) in momo.momoRows(a[0], _fmt, showMoney: a[1] == true)) [l, v]],
    'inClosedDay': (a) => days.inClosedDay(rec(a[0]), days.closedSet(recs(a[1])), dayOf: _day),
    'isMonth': (a) => days.isMonth(a[0]),
    'isSafeMove': (a) => cash.isSafeMove(_r(a[0])),
    'drawerLimit': (a) => cash.drawerLimit(_r(a[0])),
  },
  'money': {
    'round': (a) => money.round(num0(a[0]), _i(a[1])),
    'lineTotal': (a) => money.lineTotal(price: _line(rec(a[0])).price, qty: _line(rec(a[0])).qty, discount: _line(rec(a[0])).discount, decimals: _i(a[1])),
    'cartSubtotal': (a) => money.cartSubtotal(recs(a[0]).map(_line), _i(a[1])),
    'taxOf': (a) => money.taxOf(num0(a[0]), num0(a[1]), inclusive: a[2] == true, decimals: _i(a[3])),
    'unitPrice': (a) => money.unitPrice(num0(a[0]), num0(a[1]), _i(a[2])),
    'formatQty': (a) => money.formatQty(jsNumber(a[0]), '${a[1]}'),
    'formatMoney': (a) => money.formatMoney(num0(a[0]), currency: '${rec(a[1])['currency'] ?? ''}', decimals: _i(rec(a[1])['decimals']), locale: '${rec(a[1])['locale'] ?? 'en-UG'}'),
    'shortMoney': (a) => money.formatMoneyShort(num0(a[0]), currency: '${rec(a[1])['currency'] ?? ''}', decimals: _i(rec(a[1])['decimals']), locale: '${rec(a[1])['locale'] ?? 'en-UG'}'),
  },
  'tax': {
    'categoryOf': (a) => tax.categoryOf(_r(a[0]), rec(a[1])),
    'rateOf': (a) => tax.rateOf(a[0], a[1]),
    'shareDiscount': (a) => tax.shareDiscount([for (final n in a[0]! as List) num0(n)], num0(a[1]), _i(a[2])),
    'saleTax': (a) {
      final o = rec(a[1]), t = tax.saleTax(recs(a[0]), discount: num0(o['discount']), standardRate: o['standardRate'], decimals: _i(o['decimals']));
      return {'lines': [for (final l in t.lines) {'taxCategory': l.taxCategory, 'taxable': l.taxable, 'tax': l.tax}], 'tax': t.tax, 'breakdown': t.breakdown};
    },
    'breakdownOf': (a) => tax.breakdownOf(_r(a[0])),
    'receiptVatRows': (a) => [for (final (l, v) in tax.receiptVatRows(_r(a[0]), _fmt)) [l, v]],
    'lineMarks': (a) => [for (final i in recs(rec(a[0])['items'])) tax.lineMark(rec(a[0]), i)],
    'sumBreakdowns': (a) => tax.sumBreakdowns([for (final e in a[0]! as List) (_r((e as List)[0]), num0(e[1]))]),
  },
  'tenders': {
    'tendersOf': (a) => tenders.tendersOf(_r(a[0])).map(_tender).toList(),
    'cashOf': (a) => tenders.cashOf(_r(a[0])),
    'totalByMethod': (a) => [for (final e in tenders.totalByMethod(_r(a[0])).entries) [e.key, e.value]],
    'payLabel': (a) => tenders.payLabel(_r(a[0])),
    'isSplit': (a) => tenders.isSplit(_r(a[0])),
    'isReturn': (a) => tenders.isReturn(_r(a[0])),
    'paidWith': (a) => tenders.paidWith(_r(a[0]), '${a[1]}'),
    'byMethod': (a) => tenders.byMethod(recs(a[0])),
    'settleSplit': (a) {
      final s = tenders.settleSplit(recs(a[0]), num0(a[1]), decimals: _i(a[2]), fmt: _fmt);
      return {'ok': s.error == null, if (s.error != null) 'error': s.error, 'payments': s.payments, 'paid': s.paid, 'tendered': s.tendered, 'change': s.change, 'credit': s.credit};
    },
  },
  'desk': {
    'deskSales': (a) => [for (final e in desk.deskSales(recs(a[0])).entries) [e.key, e.value['id']]],
    'deskLists': (a) {
      final l = desk.deskLists(recs(a[0]), a[2], desk.deskSales(recs(a[1])), at: _deskAt);
      return {'waiting': l.waiting, 'expired': l.expired, 'returned': l.returned, 'paid': [for (final x in l.paid) {'token': x.token, 'sale': x.sale}]};
    },
    'reservedUnits': (a) => desk.reservedUnits(recs(a[0]), '${a[1]}'),
    'lessReserved': (a) => desk.lessReserved([for (final q in a[0]! as List) num0(q)], num0(a[1])),
    'nextToken': (a) => desk.nextToken(recs(a[0]), recs(a[1]), branch: a[2], till: '${a[3]}', last: a[4] == null ? null : rec(a[4]), at: _deskAt.toIso8601String()),
    'takenBy': (a) => desk.takenBy(rec(a[0]), '${a[1]}', at: _deskAt),
    'isExpired': (a) => desk.isExpiredToken(rec(a[0]), at: _deskAt),
    'oldTokens': (a) => [for (final t in desk.oldTokens(recs(a[0]), at: _deskAt)) t['id']],
    'deskReport': (a) {
      final r = desk.deskReport(recs(a[0]), recs(a[1]), a[2], '${a[3]}', at: _deskAt);
      return {
        'paid': r.paid, 'average': r.average, 'longest': r.longest, 'slow': r.slow, 'unpaid': r.unpaid, 'unpaidValue': r.unpaidValue, 'collectAverage': r.collectAverage,
        'byCashier': [for (final c in r.byCashier) {'cashier': c.cashier, 'paid': c.paid, 'total': c.total, 'average': c.average}],
        'collect': [for (final c in r.collect) {'id': c.id, 'token': c.token, 'sale': c.sale, 'mins': c.mins}],
      };
    },
    'soldBy': (a) => desk.soldBy(rec(a[0])),
    'deskHours': (a) => desk.deskHours(a[0] == null ? null : rec(a[0])),
    'deskOn': (a) => desk.deskOn(rec(a[0]), a[1] == null ? null : rec(a[1]), a[2]),
    'withDesk': (a) => desk.withDesk(rec(a[0]), a[1], on: a[2]! as bool, at: _deskAt.toIso8601String()),
    'asToken': (a) => desk.asToken(a[0]),
    'minutesText': (a) => desk.minutesText((a[0] as num?)?.toDouble()),
    'slipCode': (a) => slips.slipCode(a[0]),
    'asSlipCode': (a) => slips.asSlipCode(a[0]),
    'deskRecord': (a) {
      final o = rec(a[1]), u = rec(o['user']);
      return desk.deskRecord(rec(a[0]), userId: '${u['id']}', user: '${u['name']}', branch: o['branchId'], mode: '${o['mode']}', token: '${o['token']}', till: '${o['till']}', total: num0(o['total']), customerName: '${o['customerName']}', hours: num0(o['hours']), at: '${o['at']}');
    },
  },
  'loyalty': {
    'loyaltyOf': (a) { final c = loyalty.loyaltyOf(_r(a[0])); return {'on': c.on, 'spend': c.spend, 'worth': c.worth, 'minRedeem': c.minRedeem}; },
    'pointsFor': (a) => loyalty.pointsFor(num0(a[0]), _cfg(a[1]), a[2]),
    'pointsValue': (a) => loyalty.pointsValue(num0(a[0]), _cfg(a[1])!, _i(a[2])),
    'maxRedeem': (a) => loyalty.maxRedeem(num0(a[0]), num0(a[1]), _cfg(a[2])),
    'applyRewards': (a) {
      final o = rec(a[0]), x = loyalty.applyRewards(amount: num0(o['amount']), points: num0(o['points']), voucher: _r(o['voucher']), cfg: _cfg(o['cfg']), decimals: _i(o['decimals']));
      return {'points': x.points, 'pointsValue': x.pointsValue, 'voucherValue': x.voucherValue, 'total': x.total};
    },
    'normCode': (a) => loyalty.normCode(a[0]),
    'checkVoucher': (a) { final x = loyalty.checkVoucher(recs(a[0]), a[1], '${a[2]}'); return {'ok': x.error == null, if (x.voucher != null) 'voucher': x.voucher, if (x.error != null) 'error': x.error}; },
    'voucherState': (a) => loyalty.voucherState(rec(a[0]), '${a[1]}').name,
    'isUseOnly': (a) => loyalty.isUseOnly(_r(a[0]), _r(a[1])),
    'pointsEntries': (a) => loyalty.pointsEntries(_r(a[0])),
    'rewardLines': (a) => [for (final (l, v) in loyalty.rewardLines(_r(a[0]))) [l, v]],
    'pointsLine': (a) => loyalty.pointsLine(_r(a[0])),
    'rewardOf': (a) => loyalty.rewardOf(_r(a[0])),
  },
  'returns': {
    'returnsOf': (a) => returns.returnsOf(rec(a[0]), recs(a[1])),
    'returnable': (a) => [for (final x in returns.returnable(rec(a[0]), recs(a[1]))) {'line': x.line, 'item': x.item, 'sold': x.sold, 'returned': x.returned, 'left': x.left, 'step': x.step}],
    'fullyReturned': (a) => returns.fullyReturned(rec(a[0]), recs(a[1])),
    'planReturn': (a) => _plan(returns.planReturn(rec(a[0]), recs(a[1]), [for (final p in recs(a[2])) (line: _i(p['line']), qty: num0(p['qty']))], _i(a[3]))),
    'returnRecord': (a) => returns.returnRecord(rec(a[0]), _planOf(rec(a[1])), reason: '${rec(a[2])['reason'] ?? ''}', approvedBy: rec(a[2])['approvedBy']),
  },
};

/// As it would be saved: whole numbers without ".0", in one order of fields. A field that is null counts as missing, as
/// JavaScript's `undefined` is not saved.
Object? _saved(Object? v) => switch (v) {
      num() => tidy(v),
      Map() => {for (final k in v.keys.toList()..sort()) if (v[k] != null) k: _saved(v[k])},
      List() => [for (final x in v) _saved(x)],
      _ => v,
    };

Map<String, Object?> _asked(missed.Asked x) => {'productId': x.productId, 'name': x.name, 'times': x.times, 'qty': x.qty, 'last': x.last};

String _lot(Object? v) => counting.lotKey(rec(v)['branchId'], '${rec(v)['productId']}', rec(v)['batchId']);
Map<String, List<Rec>> _book(Object? v) => {for (final MapEntry(:key, :value) in _db(v).entries) key: value.toList()};
Rec _entry(finance.LedgerEntry e) => {'ref': e.ref, 'date': e.date, 'desc': e.desc, 'in': e.inAmount, 'out': e.outAmount, 'account': e.account, 'kind': e.kind, 'party': ?e.party};

/// The idle screen's medicines, each with one batch
Insights _ideas(List<Object?> a) {
  final of = {for (final p in recs(a[0])) '${p['id']}': p}, db = rec(a[1]);
  double stock(String id) => num0(of[id]!['stock']).toDouble();
  return insights([for (final p in of.values) Product.fromRecord(p)], stock, (id) => [fefo.BatchStock(id: 'b$id', qty: stock(id), batch: '', expiry: '${of[id]!['expiry']}')],
      [for (final s in recs(db['sales'])) Sale.fromRecord(s)], PharmacySettings.fromRecord(rec(db['settings'])), now: _now);
}

/// A theme as today's app writes it in its style sheet
List<Object?> _paint(String id) {
  final p = paletteById(id), d = p.duo!, g = p.glossy!;
  String css(int c) => c >>> 24 == 255 ? '#${(c & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}' : 'rgba(${c >> 16 & 255}, ${c >> 8 & 255}, ${c & 255}, ${(c >>> 24)})';
  return [p.id, p.name, p.group, p.dark, {
    'bg': css(p.bg), 'surface': css(p.surface), 'surface-2': css(p.surface2), 'border': css(p.border), 'border-strong': css(p.borderStrong), 'text': css(p.text), 'primary': css(p.primary), 'primary-2': css(p.primary2),
    'sidebar': css(p.sidebar), 'sidebar-2': css(p.sidebar2), 'sidebar-text': p.sidebarText == null ? '' : css(p.sidebarText!), 'ok': css(d.ok), 'warn': css(d.warn), 'danger': css(d.danger), 'info': css(d.info), 'violet': css(d.violet),
    'pill': css(d.pill), 'pill-on': css(d.pillOn), 'logo-2': css(d.logo2), 'side-top': css(g.sideTop), 'side-bottom': css(g.sideBottom), 'hero-a': css(g.hero[0]), 'hero-b': css(g.hero[1]), 'hero-on': css(g.hero[2]), 'chart-line': css(g.chartLine),
    for (var n = 0; n < 4; n++) for (final (i, k) in const ['a', 'b', 'on', 'sub', 'icon', 'glyph'].indexed) 'kpi-${n + 1}-$k': css(g.kpi[n * 6 + i]),
    for (var n = 0; n < 8; n++) 'hue-$n': css(d.hues[n]),
  }];
}

void main() {
  final files = Directory('cases').listSync().whereType<File>().toList()..sort((a, b) => a.path.compareTo(b.path));
  test('every area has its Dart rules', () => expect({for (final f in files) f.uri.pathSegments.last.replaceFirst('.json', '')}, rules.keys.toSet()));
  for (final f in files) {
    final area = f.uri.pathSegments.last.replaceFirst('.json', ''), byRule = <String, List<Rec>>{};
    for (final c in recs(jsonDecode(f.readAsStringSync()))) {
      (byRule['${c['f']}'] ??= []).add(c);
    }
    for (final MapEntry(key: name, value: cases) in byRule.entries) {
      test('$area: $name, ${cases.length} cases', () {
        final rule = rules[area]![name]!, wrong = <String>[];
        for (final c in cases) {
          final r = c['r'];
          // where a tap leads is written differently in each app
          if (name == 'stockHealth') (rec(r)['insight']! as Map).remove('to');
          if (name == 'stockHealth') rec(r)['drivers'] = [for (final d in recs(rec(r)['drivers'])) [d['key'], d['label'], d['tone'] == 'danger']];
          final want = jsonEncode(_saved(r)), got = jsonEncode(_saved(rule(c['a']! as List)));
          if (want != got) wrong.add('${jsonEncode(c['a'])}\n  today: $want\n  Dart:  $got');
        }
        expect(wrong, isEmpty, reason: '${wrong.length} of ${cases.length} differ');
      });
    }
  }
}

reader.Box _boxIn(Object? b) => (x: num0(rec(b)['x']).toDouble(), y: num0(rec(b)['y']).toDouble(), w: num0(rec(b)['w']).toDouble(), h: num0(rec(b)['h']).toDouble());
Rec _boxOut(reader.Box b) => {'w': b.w, 'h': b.h, 'x': b.x, 'y': b.y};
Map<String, String> _links(Object? m) => {for (final e in rec(m).entries) e.key: '${e.value}'};
final _efrisNow = DateTime.parse('2026-12-30T09:00:00Z').millisecondsSinceEpoch;
