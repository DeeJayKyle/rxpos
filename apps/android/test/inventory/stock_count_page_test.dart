// The Stock Count page as today's: the mini count, packs and units, the review with its recount and approval, and what
// is hidden from someone who may not see costs or posts nothing.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/core/rules/mini_count.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 740);
const _all = {'stock.count', 'stock.adjust', 'inventory.edit', 'costs.edit', 'reports.view'};

Future<void> _tap(AppOnScreen a, Finder f) async {
  await a.until(f);
  await Scrollable.ensureVisible(a.tester.element(f.first), alignment: .5);
  await a.settle(3);
  await a.tester.tap(f.first);
  await a.settle();
}

/// Quilomol 500mg: 300 tablets at 100 in boxes of 100, and one count of it in progress
void _quilo(Edit d, {bool blind = false}) {
  d.put('products', {'id': 'q', 'name': 'Quilomol 500mg', 'form': 'Tablets', 'unit': 'Tablet', 'cost': 1000, 'price': 1500, 'shelf': 'A1', 'packs': [{'name': 'Box', 'size': 100}]});
  d.put('batches', {'id': 'qb', 'productId': 'q', 'batch': 'Q1', 'expiry': '2029-06-30', 'cost': 1000});
  d.move(productId: 'q', qty: 300, type: 'Purchase', batchId: 'qb');
  d.put('stockCounts', {'id': 'c1', 'number': 'SC-1', 'name': 'Shelf A', 'date': d.now, 'branchId': 'main', 'scope': 'shelf', 'scopeLabel': 'Shelf A1', 'productIds': ['q'], 'blind': blind, 'status': 'open', 'startedBy': 'Tia', 'startedAt': d.now});
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('today\'s mini count starts once, blind, and opens', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/stock-count', size: _phone, can: _all);
    expect(find.textContaining('10 medicines to check'), findsOneWidget);
    await shot(tester, 'count-list');
    await _tap(a, find.byKey(const Key('mini-go')));
    await a.until(find.text('0 of 10 counted (0%)'));
    final c = (await a.rows('stockCounts')).firstWhere((c) => c['id'] == miniId('main', today()));
    expect((c['scope'], c['blind'], c['scopeLabel'], (c['productIds']! as List).length), ('mini', true, "Today's 10 to check", 10));
    expect(find.text('Matches system'), findsNothing, reason: 'blind');
    await shot(tester, 'count-mini');
    await a.close();
  });

  testWidgets('a figure typed in boxes is noticed; a big line is recounted and a manager approves before it is posted', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/stock-count', size: _phone, can: _all, change: (d) {
      _quilo(d);
      d.put('roles', {'id': 'admin2', 'name': 'Approver', 'permissions': ['approve']});
      d.put('users', {'id': 'ada', 'name': 'Ada Manager', 'role': 'admin2'});
    });
    await _tap(a, find.text('Continue').last);
    final box = find.byKey(const Key('count-q-qb'));
    await a.until(box);
    await tester.enterText(box, '3');
    await a.settle();
    expect(find.textContaining('Counted by the box? 3 × 100 = 300 tablets'), findsOneWidget);
    await shot(tester, 'count-slip');
    await _tap(a, find.byKey(const Key('use-qb')));
    await _tap(a, find.text('All'));
    expect(find.text('Matches'), findsOneWidget);
    await tester.enterText(box, '200');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await a.settle();
    expect(find.text('-100'), findsOneWidget);
    expect(find.text('= 2 Boxes'), findsOneWidget);
    await _tap(a, find.text('Review & post'));
    await a.until(find.text('Recount'));
    await shot(tester, 'count-review');
    await _tap(a, find.byKey(const Key('post-count')));
    expect(find.textContaining('Recount the 1 line over'), findsOneWidget);
    await _tap(a, find.byKey(const Key('recounted')));
    await _tap(a, find.byKey(const Key('post-count')));
    await a.until(find.text('Choose the manager and enter their PIN or password.'));
    expect((await a.rows('movements')).where((m) => m['productId'] == 'q'), hasLength(1), reason: 'nothing changed');
    expect(tester.takeException(), isNull);
    await a.close();
  });

  testWidgets('someone who counts but may not post, and sees no costs', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/stock-count', size: const Size(1000, 760), can: {'stock.count'}, change: (d) {
      _quilo(d, blind: true);
      d.put('countItems', {'id': 'c1:q', 'countId': 'c1', 'productId': 'q', 'name': 'Quilomol 500mg', 'branchId': 'main', 'by': 'Tia', 'at': d.now, 'total': 290,
        'lines': [{'key': 'qb', 'batchId': 'qb', 'batch': 'Q1', 'expiry': '2029-06-30', 'cost': 1000, 'sys': 300, 'qty': 290, 'at': d.now}]});
    });
    await _tap(a, find.text('Continue').last);
    await a.until(find.text('1 of 1 counted (100%)'));
    expect(find.textContaining('short'), findsNothing);
    expect(find.text('Show system qty'), findsNothing);
    await _tap(a, find.text('Review & post'));
    await a.until(find.textContaining('permission posts the count'));
    expect(find.byKey(const Key('post-count')), findsNothing);
    expect(find.textContaining('10,000'), findsNothing);
    await shot(tester, 'count-noright');
    await a.close();
  });

  testWidgets('posting sets the stock to what was counted, once', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/stock-count', size: _phone, can: {..._all, 'approve'}, change: (d) => _quilo(d));
    await _tap(a, find.text('Continue').last);
    final box = find.byKey(const Key('count-q-qb'));
    await a.until(box);
    await tester.enterText(box, '310');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await a.settle();
    await _tap(a, find.text('Review & post'));
    await _tap(a, find.byKey(const Key('post-count')));
    await _tap(a, find.byKey(const Key('confirm-yes')));
    await a.until(find.text('History'));
    final m = (await a.rows('movements')).where((m) => m['productId'] == 'q').last;
    expect((m['qty'], m['type'], m['ref'], m['batchId']), (10, 'Stock count', 'SC-1', 'qb'));
    expect((await a.rows('stockCounts')).firstWhere((c) => c['id'] == 'c1')['status'], 'posted');
    await shot(tester, 'count-history');
    await a.close();
  });
}
