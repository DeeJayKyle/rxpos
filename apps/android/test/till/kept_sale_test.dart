// The till keeps a copy of the sale being made on the phone. The power can go the moment an action is saved: what is on
// the phone right then must be the sale saved, or the sale on the till, never both (it could be charged twice) and never
// neither (it would be lost). Fictional pharmacy and people.
import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/entities/draft.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('charged, held, opened again, quoted, sent to the cashier and taken back: the till’s own copy goes with it', (tester) async {
    final app = AppOnScreen(tester);
    await app.open('/pos', change: (d) async {
      for (final (id, name) in [('q', 'Quilmax 5mg'), ('z', 'Zedol 10mg')]) {
        d.put('products', {'id': id, 'name': name, 'unit': 'Tablet', 'price': 1000, 'cost': 400});
        d.put('batches', {'id': 'b$id', 'productId': id, 'batch': 'X1', 'expiry': '2031-06-30', 'cost': 400});
        d.move(productId: id, qty: 50, type: 'Purchase', batchId: 'b$id');
      }
      d.saveSettings(withDesk(await app.store.settingsRecord(), 'main', on: true, at: d.now));
    });
    final provider = saleControllerProvider(false), sale = app.container.read(provider.notifier);
    SaleState now() => app.container.read(provider);

    /// the medicines in the till's copy, and how many sales, held sales, quotations and tokens there are, as the phone holds them now
    Future<String> phone() async {
      final kv = await app.db.customSelect("SELECT v FROM kv WHERE k = 'device:pos-sale-retail'").getSingleOrNull();
      final cart = kv == null ? const [] : [for (final l in (jsonDecode(kv.read<String>('v')) as Map)['cart'] as List) (l as Map)['id']];
      final n = (await app.db.customSelect("SELECT (SELECT count(*) FROM records WHERE t = 'sales') s, (SELECT count(*) FROM records WHERE t = 'proformas') p, "
              "(SELECT count(*) FROM records WHERE t = 'drafts' AND json_extract(json, '\$.kind') = 'sale') h, (SELECT count(*) FROM records WHERE t = 'drafts' AND json_extract(json, '\$.kind') = 'desk') k").getSingle())
          .data;
      return 'till ${cart.join('+')}, sales ${n['s']}, held ${n['h']}, quotes ${n['p']}, tokens ${n['k']}';
    }

    /// what the phone holds the moment [act] is saved, before the till has done anything else
    Future<String> cutAfter(Future<Object?> Function() act) => app.live(() async {
          final at = Completer<String>();
          final sub = app.container.read(recordStoreProvider).saved.listen((_) => at.isCompleted ? null : at.complete(phone()));
          await act();
          final held = await at.future;
          unawaited(sub.cancel());
          return held;
        });
    Future<void> ring(String id) async {
      final d = await app.live(sale.tillData);
      await app.live(() => sale.add(d.byId[id]!));
      await app.settle(6); // its copy is kept a quarter of a second later
    }

    Future<Draft> held() async => (await app.live(sale.tillData)).drafts.singleWhere((x) => x.kind == 'sale');

    final sold = (await app.rows('sales')).length, quotes = (await app.rows('proformas')).length;
    for (final d in (await app.live(sale.tillData)).drafts.where((x) => x.kind == 'sale')) {
      await app.live(() => sale.discard(d));
    }
    String want(String till, {int s = 0, int h = 0, int q = 0, int k = 0}) => 'till $till, sales ${sold + s}, held $h, quotes ${quotes + q}, tokens $k';

    await ring('q');
    expect(await app.live(phone), want('q'));
    expect(await cutAfter(sale.hold), want('', h: 1), reason: 'held');
    await app.settle();
    final first = await held();
    expect(await cutAfter(() => sale.resume(first)), want('q'), reason: 'opened on an empty till: it was in neither place for a moment before');
    await app.settle();
    expect(now().lines.single.id, 'q');

    await app.live(sale.hold);
    await app.settle();
    await ring('z');
    final second = await held();
    expect(await cutAfter(() => sale.resume(second)), want('q', h: 1), reason: 'the sale on the till is held, the other opened');
    await app.settle();
    expect((now().lines.single.id, (await held()).title), ('q', 'Zedol 10mg'));

    expect(await cutAfter(sale.complete), want('', s: 1, h: 1), reason: 'charged: before, the sold medicines were still on the till for a moment');
    await app.settle();
    expect(now().lines, isEmpty);

    await ring('q');
    expect(await cutAfter(sale.proformaNow), want('', s: 1, h: 1, q: 1), reason: 'quoted');
    await app.settle();

    await ring('q');
    expect(await cutAfter(sale.sendToCashier), want('', s: 1, h: 1, q: 1, k: 1), reason: 'sent to the cashier');
    await app.settle();
    Future<Map<String, Object?>> token() async => (await app.rows('drafts')).singleWhere((x) => x['kind'] == 'desk');
    final t1 = await token();
    expect(await cutAfter(() => sale.takeBack(t1)), want('q', s: 1, h: 1, q: 1), reason: 'taken back to an empty till');
    await app.settle();
    await app.live(sale.sendToCashier);
    await app.settle();
    await ring('z');
    final t2 = await token();
    expect(await cutAfter(() => sale.takeBack(t2)), want('z', s: 1, h: 2, q: 1), reason: 'taken back while another sale is made: on hold');
    await app.settle();
    expect(now().lines.single.id, 'z');

    // nothing saved: the sale stays on the till and in its copy
    sale.count('z', 2);
    final gone = await app.live(() => sale.takeBack(t2).then((_) => '', onError: (Object e) => '$e'));
    expect(gone, isNotEmpty);
    await app.settle(6);
    expect(now().lines.single.qty, 2);
    expect(await app.live(phone), want('z', s: 1, h: 2, q: 1));
    await app.close();
  });
}
