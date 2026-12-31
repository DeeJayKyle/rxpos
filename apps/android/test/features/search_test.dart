// The search over the whole app (features/search): what each person finds, and what the AI may do with what they type.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/presentation/screens.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/speed/slow_net.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';
import 'package:rxpos/features/search/presentation/search_window.dart';

import '../app_on_screen.dart';
import '../sync/fake_cloud.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Finder box() => find.byKey(const Key('palette-input'));
  Finder inside(Finder f) => find.descendant(of: find.byType(SearchWindow), matching: f);
  String place(AppOnScreen a) => GoRouter.of(a.tester.element(find.byType(Scaffold).first)).routeInformationProvider.value.uri.toString();

  Future<void> search(AppOnScreen a, String text) async {
    await a.tester.tap(find.byKey(const Key('search-trigger')).first);
    await a.until(box());
    await a.tester.enterText(box(), text);
    await a.settle();
  }

  testWidgets('a made-up pharmacy: medicines are found however they are typed, with their stock, and the AI is not offered', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/', size: const Size(400, 860));
    final p = (await a.rows('products')).firstWhere((x) => '${x['name']}'.startsWith('Calmex Kintu'));
    await search(a, 'kintu CALMEX 250 mg'); // any order, case and spacing
    expect(inside(find.text('${p['name']}')), findsWidgets);
    expect(inside(find.text('Questions need this device linked to the cloud')), findsOneWidget);
    expect(find.byKey(const Key('ask-ai')), findsNothing);
    await shot(tester, 'search-phone');
    await tester.enterText(box(), '');
    await a.settle();
    expect(inside(find.text('Suggested')), findsOneWidget);
    await shot(tester, 'search-phone-empty');
    await a.close();
  });

  testWidgets('receipts are found only by people who may see all sales; commands follow the role', (tester) async {
    final a = AppOnScreen(tester);
    late String number;
    await a.open('/', can: {'pos.sell', 'dashboard'});
    number = '${(await a.rows('sales')).first['number']}';
    await search(a, number);
    expect(inside(find.text('Receipts')), findsNothing);
    await tester.enterText(box(), '/');
    await a.settle();
    expect(inside(find.text('New sale')), findsOneWidget);
    for (final c in ['Receive stock', 'Add a medicine', 'Add an expense', 'Add a customer']) {
      expect(inside(find.text(c)), findsNothing, reason: c);
    }
    await a.close();
  });

  testWidgets('an administrator: the receipt opens, and "Add an expense" opens its form', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/');
    final number = '${(await a.rows('sales')).first['number']}';
    await search(a, number);
    expect(inside(find.text('Receipts')), findsOneWidget);
    await shot(tester, 'search-tablet');
    await tester.tap(inside(find.widgetWithText(ListTile, number)).first);
    await a.settle();
    expect(place(a), '/sales?q=${Uri.encodeComponent(number)}');
    await search(a, '/expense');
    await tester.tap(inside(find.text('Add an expense')));
    await a.until(find.text('New expense'));
    await a.close();
  });

  group('the AI', () {
    late FakeCloud cloud;
    late List<Rec> asked;
    late Object? answer;
    setUp(() {
      cloud = FakeCloud();
      asked = [];
      cloud.api['ai/omnibar'] = (b) {
        asked.add(rec(b));
        return (200, rec(answer));
      };
    });

    Future<AppOnScreen> open(WidgetTester tester, {Set<String>? can}) async {
      final a = AppOnScreen(tester);
      await a.open('/', can: can, overrides: [
        cloudApiProvider.overrideWithValue(CloudApi(cloud.dio(), 'https://cloud.test')),
        linkedProvider.overrideWithValue(true),
      ]);
      return a;
    }

    Future<void> ask(AppOnScreen a, String text) async {
      await search(a, text);
      await a.tester.testTextInput.receiveAction(TextInputAction.search);
      await a.settle(20);
    }

    testWidgets('"?" asks it; the medicines go on the till for a person to sell, and nothing is sold', (tester) async {
      final a = await open(tester);
      final before = (await a.rows('sales')).length;
      final d = await a.rows('products');
      final stock = <String, double>{};
      for (final m in await a.rows('movements')) {
        if (m['branchId'] == 'main') stock['${m['productId']}'] = (stock['${m['productId']}'] ?? 0) + num0(m['qty']);
      }
      final p = d.firstWhere((x) => (stock['${x['id']}'] ?? 0) > 20 && x['kit'] == null);
      answer = {'action': 'ADD_ITEMS', 'items': [{'name': p['name'], 'qty': 2, 'unit': 'tablet'}]};
      await ask(a, '? add two ${p['name']}');
      expect(asked.single['text'], 'add two ${p['name']}');
      expect(place(a), startsWith('/pos'));
      expect(a.container.read(saleControllerProvider(false)).lines.single.id, p['id']);
      expect((await a.rows('sales')).length, before);
      await a.close();
    });

    testWidgets('it opens only a page this person has', (tester) async {
      final a = await open(tester, can: {'pos.sell', 'dashboard'});
      answer = {'action': 'NAVIGATE', 'to': '/payroll'};
      await ask(a, '? show me the payroll');
      expect(asked, hasLength(1));
      expect(place(a), isNot(contains('payroll')));
      answer = {'action': 'NAVIGATE', 'to': '/pos'};
      await tester.enterText(box(), '? open the till');
      await a.settle();
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await a.settle(20);
      expect(place(a), startsWith('/pos'));
      await a.close();
    });

    testWidgets('it may not fill the till for someone who cannot sell; its words are shown in the window', (tester) async {
      final a = await open(tester, can: {'dashboard', 'inventory.view'});
      answer = {'action': 'ADD_ITEMS', 'items': [{'name': 'Paracetamol', 'qty': 1, 'unit': 'strip'}]};
      await ask(a, '? add paracetamol');
      expect(place(a), isNot(startsWith('/pos')));
      answer = {'action': 'NONE', 'reply': 'Try a medicine’s name.'};
      await tester.enterText(box(), '? hello');
      await a.settle();
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await a.settle(20);
      expect(find.descendant(of: find.byKey(const Key('ai-answer')), matching: find.text('Try a medicine’s name.')), findsOneWidget);
      await shot(tester, 'search-answer');
      await a.close();
    });

    testWidgets('no internet: the words are searched on this phone and nothing is asked', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/', overrides: [
        cloudApiProvider.overrideWithValue(CloudApi(cloud.dio(), 'https://cloud.test')),
        linkedProvider.overrideWithValue(true),
        netFactsProvider.overrideWith((ref) => Stream.value(const NetFacts(type: 'none'))),
      ]);
      await ask(a, '? parac');
      expect(asked, isEmpty);
      expect(tester.widget<TextField>(box()).controller!.text, 'parac');
      expect(inside(find.text('Questions need the internet: the results above are from this device')), findsOneWidget);
      await a.close();
    });
  });

  test('every page the search knows by an old name is a page of the app', () {
    expect(screens.map((s) => s.path), containsAll(['/inventory', '/appearance']));
  });
}
