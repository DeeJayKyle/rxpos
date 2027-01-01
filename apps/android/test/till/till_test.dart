// The till as today's (src/pages/POS.tsx): what is asked before a sale, what is refused, and what is noted. Fictional
// pharmacy and people. With RXPOS_SHOTS=<folder> the till is saved as pictures.
import 'dart:async';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/app.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/sound/sounds.dart';
import 'package:rxpos/features/auth/application/session_controller.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/madeup/madeup.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';
import 'package:rxpos/features/sales_pos/domain/cart.dart';
import 'package:rxpos/features/shifts/presentation/shift_prompts.dart' show shiftQuestions;
import 'package:rxpos/features/storage/application/weather_controller.dart';

import '../pretend_net.dart';
import '../shots.dart';

class _Silent extends Sounds {
  _Silent(super.ref);
  @override
  Future<void> play(String kind, {String? tone, double? volume}) async {}
}

void main() {
  const s = PharmacySettings();
  Product med(Map<String, Object?> more) => Product.fromRecord({'id': 'q', 'name': 'Quil', 'unit': 'Tablet', 'price': 100, 'cost': 40, 'packs': [{'name': 'Strip', 'size': 10}, {'name': 'Box', 'size': 100, 'price': 9000}], ...more});
  String why(void Function() f) {
    try {
      f();
      return '';
    } on CartProblem catch (e) {
      return e.message;
    }
  }

  group('selling units and prices', () {
    test('a medicine starts on the unit set for it; one not sold loose never goes out as singles', () {
      List<CartLine> add(Product p, double stock) => addToCart([], p, stock: stock, wholesale: false, settings: s);
      expect(add(med({}), 200).single.pack, isNull);
      expect((add(med({'sellAs': 'Strip'}), 200).single.pack!.name, add(med({'sellAs': 'Strip'}), 200).single.qty), ('Strip', 10));
      expect(add(med({'loose': false}), 200).single.pack!.name, 'Strip', reason: 'its smallest pack');
      expect(why(() => add(med({'loose': false}), 7)), 'Quil is sold only by strip or box: not a whole one in stock (7 tablets)');
      final line = add(med({'loose': false}), 200).single;
      expect(why(() => choosePack(line, med({'loose': false}), null, wholesale: false)), "Quil isn't sold as single tablets (Selling units)");
      expect((offersSingles(med({'loose': false})), offersSingles(med({}))), (false, true));
    });
    test('the branch’s own price is charged at that branch, retail only', () {
      final p = med({'wholesale': 80, 'branchPrice': {'kla': 120}}), on = PharmacySettings.fromRecord({'branchPrices': true});
      double price(String b, {bool wholesale = false, PharmacySettings? st}) => priceOf(p, wholesale: wholesale, settings: (st ?? on).raw, branchId: b);
      expect((price('kla'), price('main'), price('kla', wholesale: true), price('kla', st: s)), (120, 100, 80, 100));
    });
    test('a pack that would need expired stock is asked about too', () {
      expect(() => addToCart(addToCart([], med({'sellAs': 'Strip'}), stock: 30, sellable: 15, wholesale: false, settings: s), med({'sellAs': 'Strip'}), stock: 30, sellable: 15, wholesale: false, settings: s),
          throwsA(isA<OnlyExpiredLeft>()));
    });
    test('a negative discount never raises the total', () {
      expect(totalsOf(addToCart([], med({}), stock: 9, wholesale: false, settings: s), discount: -500, settings: s).total, 100);
    });
  });

  group('on the screen', () {
    setUpAll(loadShotFonts);
    tearDown(rootBundle.clear);
    late AppDatabase db;
    setUp(() => db = AppDatabase(NativeDatabase.memory()));
    tearDown(() => shiftQuestions = false);

    Future<void> settle(WidgetTester tester, [int n = 10]) async {
      for (var i = 0; i < n; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
        await tester.pump(const Duration(milliseconds: 100));
      }
    }

    /// Something the app's own database does while the app keeps running
    Future<T> live<T>(WidgetTester tester, Future<T> Function() f) async {
      T? out;
      var done = false;
      unawaited(f().then((v) {
        out = v;
        done = true;
      }));
      for (var i = 0; i < 200 && !done; i++) {
        await settle(tester, 1);
      }
      expect(done, isTrue);
      return out as T;
    }

    Future<List<Map<String, Object?>>> rows(WidgetTester tester, String t) => live(tester, () => RecordStore(db).rows(t));

    void stockOf(Edit d, String id, String name, {double qty = 50, Map<String, Object?> more = const {}}) {
      d.put('products', {'id': id, 'name': name, 'unit': 'Tablet', 'price': 1000, 'cost': 400, ...more});
      if (qty > 0) d.move(productId: id, qty: qty, type: 'Opening stock', branchId: 'main');
    }

    Future<ProviderContainer> till(WidgetTester tester, {required FutureOr<void> Function(Edit d) change, Size size = const Size(1280, 900), Map<String, Object?> settings = const {}, Set<String>? can}) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final asset = File(madeUpAsset).readAsStringSync();
      pretendNet();
      await tester.pumpWidget(ProviderScope(overrides: [
        appDatabaseProvider.overrideWithValue(db),
        madeUpAssetProvider.overrideWithValue(() async => asset),
        soundsProvider.overrideWith(_Silent.new),
        engageOnProvider.overrideWithValue(false),
        gpsPositionProvider.overrideWithValue(() async => null),
        if (can != null) permissionsProvider.overrideWith((ref) => Stream.value(can)),
      ], child: const RxposApp()));
      for (var i = 0; i < 200 && find.byKey(const Key('made-up')).evaluate().isEmpty; i++) {
        await settle(tester, 1);
      }
      await tester.tap(find.byKey(const Key('made-up')));
      for (var i = 0; i < 200 && find.byKey(const Key('greeting')).evaluate().isEmpty; i++) {
        await settle(tester, 1);
      }
      final at = tester.element(find.byKey(const Key('greeting'))), box = ProviderScope.containerOf(at);
      GoRouter.of(at).go('/pos');
      final store = RecordStore(db);
      await live(tester, () => store.update((d) async {
            await change(d);
            if (settings.isNotEmpty) d.saveSettings({...await store.settingsRecord(), ...settings});
          }));
      await settle(tester);
      return box;
    }

    Future<void> close(WidgetTester tester) async {
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
      await tester.runAsync(db.close);
    }

    Finder searchBox() => find.byWidgetPredicate((w) => w is TextField && '${w.decoration?.hintText}'.startsWith('Search medicine or scan'));
    Future<void> type(WidgetTester tester, String text) async {
      await tester.enterText(searchBox(), text);
      await settle(tester, 4);
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await settle(tester);
    }

    Future<void> tap(WidgetTester tester, Finder f) async {
      await tester.tap(f);
      await settle(tester);
    }

    Finder charge() => find.textContaining('Charge UGX');

    testWidgets('no sale outside a shift: Charge starts one with the float, or sells nothing', (tester) async {
      final box = await till(tester, change: (d) => stockOf(d, 'q1', 'Quilmax 5mg'));
      final had = (await rows(tester, 'sales')).length;
      shiftQuestions = true;
      await type(tester, 'Quilmax');
      expect(box.read(saleControllerProvider(false)).lines.single.name, 'Quilmax 5mg');
      expect(find.byKey(const Key('shift-needed')), findsOneWidget);
      await tap(tester, charge());
      expect(find.text('Start your shift to sell'), findsOneWidget);
      await tap(tester, find.text('Cancel'));
      expect(find.text('No sale without a shift: start your shift to charge.'), findsOneWidget);
      expect((await rows(tester, 'sales')).length, had);
      await tap(tester, charge());
      await tester.enterText(find.widgetWithText(TextField, 'Opening float (cash in the drawer)'), '20000');
      await tap(tester, find.text('Start shift and charge'));
      expect((await rows(tester, 'sales')).length, had + 1);
      expect((await rows(tester, 'shifts')).where((x) => x['closedAt'] == null && x['float'] == 20000), hasLength(1));
      await close(tester);
    });

    testWidgets('a major allergy is sold only with a reason, kept in the audit log; Cancel sells nothing', (tester) async {
      final box = await till(tester, change: (d) {
        stockOf(d, 'q1', 'Amoxilin 250mg', more: {'generic': 'Amoxicillin'});
        d.put('customers', {'id': 'cz', 'name': 'Pat Example', 'phone': '', 'allergies': 'Penicillin'});
      });
      final had = (await rows(tester, 'sales')).length;
      await type(tester, 'Amoxilin 250');
      box.read(saleControllerProvider(false).notifier).customer('cz', 'Pat Example');
      await settle(tester);
      await tap(tester, charge());
      expect(find.text('Major allergy or interaction'), findsOneWidget);
      await tap(tester, find.text('Cancel'));
      expect((await rows(tester, 'sales')).length, had);
      await tap(tester, charge());
      await tap(tester, find.text('Sell anyway'));
      await tester.enterText(find.byKey(const Key('reason')), 'Tolerated it before, doctor informed');
      await settle(tester, 2);
      await tap(tester, find.text('Confirm'));
      expect((await rows(tester, 'sales')).length, had + 1);
      final note = (await rows(tester, 'audit')).singleWhere((a) => a['action'] == 'Clinical warning overridden');
      expect('${note['details']}', allOf(contains('Amoxilin 250mg'), endsWith('· Tolerated it before, doctor informed')));
      await close(tester);
    });

    testWidgets('out of stock: one with the same ingredient is offered; else it is noted that a customer asked', (tester) async {
      final box = await till(tester, change: (d) {
        stockOf(d, 'q0', 'Zebrazol A 20mg', qty: 0, more: {'generic': 'Zebrazolum 20mg'});
        stockOf(d, 'q1', 'Zebrazol B 20mg', more: {'generic': 'Zebrazolum tablets'});
        stockOf(d, 'q2', 'Quaggavir', qty: 0, more: {'generic': 'Quaggavirum'});
      });
      await type(tester, 'Zebrazol A');
      expect(find.text('Zebrazol A 20mg is out of stock'), findsOneWidget);
      await tap(tester, find.byKey(const Key('substitute-q1')));
      expect(box.read(saleControllerProvider(false)).lines.single.id, 'q1');
      await type(tester, 'Quaggavir');
      await tap(tester, find.text('Customer asked: note it'));
      await tester.enterText(searchBox(), 'Okapi cream');
      await settle(tester, 4);
      await tap(tester, find.byKey(const Key('note-asked')));
      final asked = await rows(tester, 'missedSales');
      expect([for (final x in asked) (x['productId'], x['name'], x['branchId'])], unorderedEquals([('q2', 'Quaggavir', 'main'), (null, 'Okapi cream', 'main')]));
      await close(tester);
    });

    testWidgets('a scan that matches nothing is never guessed; "/" gives a command; an empty quantity is asked for', (tester) async {
      final box = await till(tester, change: (d) => stockOf(d, 'q1', 'Quilmax 5mg'), settings: {'cashRequired': true});
      SaleState sale() => box.read(saleControllerProvider(false));
      await type(tester, '60012345');
      expect(find.text('No medicine has the barcode 60012345'), findsOneWidget);
      expect(sale().lines, isEmpty);
      await type(tester, 'Quilmax');
      await type(tester, '/qty 1 4');
      expect(sale().lines.single.qty, 4);
      final had = (await rows(tester, 'sales')).length;
      await tester.enterText(find.byKey(const Key('qty-q1')), '');
      await tap(tester, charge());
      expect(find.text('Type the quantity first'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('qty-q1')), '999');
      await settle(tester);
      expect(sale().lines.single.qty, 50, reason: 'the most in stock');
      expect(find.text('Only 50 in stock'), findsOneWidget);
      expect(tester.widget<TextField>(find.byKey(const Key('qty-q1'))).controller!.text, '50');
      await tap(tester, charge());
      expect(find.text('Type the cash the customer gave'), findsOneWidget);
      expect((await rows(tester, 'sales')).length, had);
      await close(tester);
    });

    testWidgets('a large cash sale is asked about once, and a scanner’s Enter does not confirm it', (tester) async {
      await till(tester, change: (d) => stockOf(d, 'q1', 'Quilmax 5mg', more: {'price': 6000000}));
      final had = (await rows(tester, 'sales')).length;
      await type(tester, 'Quilmax');
      await tap(tester, charge());
      expect(find.text('Take UGX 6,000,000 in cash?'), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await settle(tester);
      expect(find.text('Take UGX 6,000,000 in cash?'), findsNothing);
      expect((await rows(tester, 'sales')).length, had);
      await tap(tester, charge());
      await tap(tester, find.text('Cash received'));
      expect((await rows(tester, 'sales')).length, had + 1);
      await close(tester);
    });

    testWidgets('a phone with no storage left: the till says so, keeps the sale, and charges it once there is room', (tester) async {
      await till(tester, change: (d) => stockOf(d, 'q1', 'Quilmax 5mg'));
      final had = (await rows(tester, 'sales')).length;
      await type(tester, 'Quilmax');
      await live(tester, () => db.customStatement("CREATE TRIGGER full BEFORE INSERT ON records WHEN NEW.t = 'sales' BEGIN SELECT RAISE(ABORT, 'no room'); END"));
      await tap(tester, charge());
      expect(find.textContaining('The sale was NOT recorded. Not saved on this device: no room'), findsOneWidget);
      expect(find.textContaining('INSERT'), findsNothing);
      expect((await rows(tester, 'sales')).length, had);
      expect((await rows(tester, 'movements')).where((m) => m['productId'] == 'q1').length, 1, reason: 'the stock did not move');
      await live(tester, () => db.customStatement('DROP TRIGGER full'));
      await tap(tester, charge());
      expect((await rows(tester, 'sales')).length, had + 1);
      await close(tester);
    });

    testWidgets('held sales: only one’s own, named, and going round them loses none', (tester) async {
      final box = await till(tester, change: (d) {
        stockOf(d, 'q1', 'Quilmax 5mg');
        stockOf(d, 'q2', 'Rexol 10mg');
        d.put('drafts', {'id': 'other', 'kind': 'sale', 'branchId': 'main', 'mode': 'retail', 'userId': 'someone-else', 'order': 1, 'title': 'Theirs', 'count': 1, 'total': 5, 'data': {'cart': [{'id': 'q1', 'name': 'Quilmax 5mg', 'qty': 1, 'price': 5}]}});
      });
      final c = box.read(saleControllerProvider(false).notifier);
      await type(tester, 'Quilmax');
      await tap(tester, find.text('Hold'));
      expect(find.text('Quilmax 5mg, UGX 1,000'), findsOneWidget);
      expect(find.byKey(const Key('held-other')), findsNothing);
      final mine = (await rows(tester, 'drafts')).singleWhere((x) => x['id'] != 'other');
      expect((mine['id'], mine['title']), ((mine['data'] as Map)['id'], 'Quilmax 5mg'));
      await tester.longPress(find.byKey(Key('held-${mine['id']}')));
      await settle(tester);
      await tester.enterText(find.widgetWithText(TextField, 'Name'), 'Lady in blue');
      await tap(tester, find.text('Save name'));
      expect(find.text('Lady in blue, UGX 1,000'), findsOneWidget);
      await type(tester, 'Rexol');
      await tap(tester, find.text('Lady in blue, UGX 1,000'));
      expect(c.lines.single.id, 'q1');
      expect(find.text('Rexol 10mg, UGX 1,000'), findsOneWidget);
      expect((await rows(tester, 'drafts')).length, 2, reason: 'one held in place of the other');
      await tester.sendKeyEvent(LogicalKeyboardKey.numpadSubtract);
      await settle(tester);
      expect(c.lines, isEmpty);
      await tap(tester, find.text('Undo'));
      expect(c.lines.single.id, 'q1', reason: 'taken back');
      await close(tester);
    });

    for (final (name, size) in [('phone', const Size(360, 740)), ('tablet', const Size(1280, 800)), ('landscape', const Size(740, 360))]) {
      testWidgets('the till fits a $name', (tester) async {
        final box = await till(tester, size: size, settings: {'branchHours': {'main': {'open': '03:00', 'close': '03:01'}}}, change: (d) {
          stockOf(d, 'q1', 'Quilmax 5mg', more: {'generic': 'Quilmaxum', 'form': 'Tablets', 'packs': [{'name': 'Strip', 'size': 10}], 'rx': true});
          stockOf(d, 'q2', 'Rexol 10mg', qty: 0, more: {'generic': 'Rexolum'});
        });
        final c = box.read(saleControllerProvider(false).notifier), d = box.read(pharmacyProvider).value!;
        await live(tester, () => c.add(d.byId['q1']!).then((_) => true));
        await tester.enterText(searchBox(), 'x');
        await settle(tester);
        expect(tester.takeException(), isNull);
        await shot(tester, 'till-$name');
        if (name == 'landscape') {
          // held sideways the sale is beside the medicines, with its total and Charge under it
          expect(find.byKey(const Key('till-sideways')), findsOneWidget);
          expect(find.text('Quilmax 5mg').hitTestable(), findsOneWidget);
          expect(find.byKey(const Key('bar-charge')).hitTestable(), findsOneWidget, reason: 'Charge without scrolling');
        } else if (size.width < 900) {
          await tap(tester, find.textContaining('1 item'));
          expect(tester.takeException(), isNull);
          await shot(tester, 'till-$name-sale');
        }
        expect(find.byKey(const Key('branch-closed')), findsOneWidget);
        await close(tester);
      });
    }
  });
}
