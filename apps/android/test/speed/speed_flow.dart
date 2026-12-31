// What is timed on the large made-up pharmacy: the till, a search, saving a sale, the big pages, scrolling. The same steps
// run in the widget tests (they work) and on GitHub's Android emulator with 2 GB of memory (how long they take:
// integration_test/speed_test.dart).
import 'dart:ui' show FrameTiming;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/presentation/widgets.dart' show PageSkeleton;
import 'package:rxpos/features/dashboard/presentation/dashboard_screen.dart';
import 'package:rxpos/features/inventory/presentation/inventory_screen.dart';
import 'package:rxpos/features/reports/presentation/reports_screen.dart';
import 'package:rxpos/features/sales_history/presentation/sales_screen.dart';

import 'large.dart';

class SpeedRun {
  SpeedRun(this.tester, {required this.until, required this.settle});
  final WidgetTester tester;

  /// pumps until the finder finds something
  final Future<void> Function(Finder f, String what) until;

  /// lets the app come to rest
  final Future<void> Function() settle;
  final times = <String, Object?>{};

  ProviderContainer get container => ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
  Finder get search => find.byWidgetPredicate((w) => w is TextField && (w.decoration?.hintText ?? '').startsWith('Search medicine or scan'));
  Finder on(Type page, Finder what) => find.descendant(of: find.byType(page), matching: what);
  late final medicines = on(InventoryScreen, find.textContaining('UGX')), receipts = on(SalesScreen, find.text('Walk-in Customer'));
  void go(String to) => GoRouter.of(tester.element(find.byType(Scaffold).first)).go(to);

  Future<int> timed(Future<void> Function() what) async {
    final w = Stopwatch()..start();
    await what();
    return w.elapsedMilliseconds;
  }

  /// Types as the phone's keyboard does. WidgetTester.enterText works only in debug builds: a timed build ignores it.
  Future<void> typeIn(Finder field, String text) async {
    await tester.showKeyboard(field);
    tester.state<EditableTextState>(find.descendant(of: field, matching: find.byType(EditableText), matchRoot: true)).updateEditingValue(TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length)));
    await tester.idle();
  }

  static int median(List<int> l) => ([...l]..sort())[l.length ~/ 2];

  Future<void> notNow() async {
    if (find.text('Cancel').evaluate().isEmpty) return;
    await tester.tap(find.text('Cancel').first);
    await settle();
  }

  /// What is written on the screen, for a step that can't go on
  String get onScreen => {for (final e in find.byType(Text).hitTestable().evaluate()) (e.widget as Text).data ?? ''}.where((x) => x.isNotEmpty).take(40).join(' | ');

  /// Taps it once nothing lies over it. "Start your shift?" is asked a moment after opening, later on a slow phone: not now.
  Future<void> tapOn(Finder f, String what) async {
    for (var i = 0; i < 20 && f.hitTestable().evaluate().isEmpty; i++) {
      if (find.text('Start your shift?').evaluate().isNotEmpty) await notNow();
      await settle();
    }
    if (f.hitTestable().evaluate().isEmpty) fail('$what can\'t be tapped; on screen: $onScreen');
    await tester.tap(f.hitTestable().last);
  }

  /// A page asked for, until its own content is there
  Future<void> openPage(String to, Finder ready) async {
    go(to);
    await until(ready, to);
    if (find.byType(PageSkeleton).evaluate().isNotEmpty) await until(_NoSkeleton(ready), '$to filled in');
  }

  Future<void> till() async {
    times['till'] = await timed(() => openPage('/pos', search));
    await settle();
    await notNow();
    final found = <int>[];
    for (final (typed, name) in const [('sample medicine 12', 'Sample Medicine 12 500mg'), ('7000000077', 'Sample Medicine 77 250mg'), ('sample medicine 1999', 'Sample Medicine 1999 100ml')]) {
      await typeIn(search, '');
      await settle();
      found.add(await timed(() async {
        await typeIn(search, typed);
        await until(find.text(name), name);
      }));
    }
    times['search'] = median(found);
    final saved = <int>[];
    for (var i = 0; i < 6; i++) {
      await _sell(i, saved);
    }
    times['sale'] = median(saved);
  }

  Future<void> _sell(int i, List<int> saved) async {
    final name = 'Sample Medicine ${20 + 4 * i} 500mg';
    await typeIn(search, 'sample medicine ${20 + 4 * i} ');
    await until(find.text(name), name);
    await tapOn(find.text(name), name);
    await settle();
    final bar = find.byKey(const Key('bar-charge')), phone = bar.evaluate().isNotEmpty;
    if (phone && i == 0) {
      await tapOn(find.text('1 item'), 'the sale bar'); // the first through the sheet, the others straight from the bar
      await settle();
    }
    await tapOn(phone && i > 0 ? bar : find.textContaining('Charge UGX'), 'the charge button');
    if (i == 0) {
      await until(find.byWidgetPredicate((w) => w is Text && (w.data == 'Start shift and charge' || w.data == 'Sale complete')), 'the shift question or the receipt');
      await settle(); // it slides in
    }
    if (i == 0 && find.text('Start shift and charge').evaluate().isNotEmpty) {
      await typeIn(find.widgetWithText(TextField, 'Opening float (cash in the drawer)'), '20000');
      await tapOn(find.text('Start shift and charge'), 'start shift and charge');
      await until(find.text('Sale complete'), 'the receipt');
    } else if (i > 0) {
      saved.add(await timed(() => until(find.text('Sale complete'), 'the receipt'))); // the first one also starts the shift
    }
    await settle();
    await tapOn(find.text('New sale'), 'new sale');
    await settle();
    expect(find.text('Current sale').evaluate().isEmpty || !phone, isTrue, reason: 'on a phone the sale closes with it');
  }

  Future<void> pages() async {
    final all = <String, int>{};
    for (final (to, ready) in [
      ('/inventory', medicines),
      ('/sales', receipts),
      ('/reports', on(ReportsScreen, find.textContaining('UGX'))),
      ('/', on(DashboardScreen, find.textContaining('UGX'))),
    ]) {
      all[to] = await timed(() => openPage(to, ready));
      await settle();
    }
    times['pages'] = all;
  }

  /// The slow frames while a list is thrown up and down: how many took over 16 ms to work out, of how many
  Future<void> scroll(String to, Finder ready, String name) async {
    await openPage(to, ready);
    await settle();
    final frames = <FrameTiming>[];
    void take(List<FrameTiming> l) => frames.addAll(l);
    tester.binding.addTimingsCallback(take);
    final view = tester.view.physicalSize / tester.view.devicePixelRatio;
    for (final up in [true, true, true, false, false]) {
      await tester.flingFrom(Offset(view.width / 2, view.height * (up ? .75 : .35)), Offset(0, view.height * (up ? -.4 : .4)), 3000);
      await settle();
    }
    await settle();
    tester.binding.removeTimingsCallback(take);
    if (frames.isEmpty) return; // a test without a screen
    final build = [for (final f in frames) f.buildDuration.inMicroseconds]..sort(), draw = [for (final f in frames) f.rasterDuration.inMicroseconds]..sort();
    double ms(List<int> l, double part) => l[(l.length * part).floor().clamp(0, l.length - 1)] / 1000;
    times['scroll $name'] = {
      'frames': frames.length, 'work p50': ms(build, .5), 'work p90': ms(build, .9), 'work p99': ms(build, .99), 'work over 16 ms': build.where((x) => x > 16000).length,
      'draw p50': ms(draw, .5), 'draw p90': ms(draw, .9),
    };
  }

  /// The app's own part of a search and of a sale: the same steps with nothing painted. An emulator without a graphics
  /// chip paints each picture with its processor, a quarter of a second a time, which a phone doesn't do. The limits are
  /// still held against the whole times above.
  Future<void> withoutPainting() async {
    await openPage('/pos', search);
    await settle();
    final binding = tester.binding
      ..resetFirstFrameSent()
      ..deferFirstFrame();
    final found = <int>[], saved = <int>[];
    try {
      for (final n in const [301, 402, 503]) {
        await typeIn(search, '');
        await settle();
        found.add(await timed(() async {
          await typeIn(search, 'sample medicine $n');
          await until(find.textContaining('Sample Medicine $n '), 'medicine $n');
        }));
      }
      for (var i = 6; i < 10; i++) {
        await _sell(i, saved);
      }
    } finally {
      binding.allowFirstFrame();
    }
    times['without painting'] = {'search': median(found), 'sale': median(saved)};
  }

  Future<void> all() async {
    await till();
    await pages();
    await scroll('/inventory', medicines, 'medicines');
    await scroll('/sales', receipts, 'sales');
    times['delivery'] = await timed(() => openPage('/add-stock?draft=long', find.byKey(const ValueKey('line-k0'))));
    await scroll('/add-stock?draft=long', find.byKey(const ValueKey('line-k0')), 'a delivery of 120 lines');
    await withoutPainting();
  }
}

class _NoSkeleton extends ChainedFinder {
  _NoSkeleton(super.parent);
  @override
  String get description => '${parent.describeMatch(Plurality.many)}, with nothing still loading';
  @override
  Iterable<Element> filter(Iterable<Element> parentCandidates) => find.byType(PageSkeleton).evaluate().isEmpty ? parentCandidates : const [];
}

Future<void> addEverything(RecordStore store, {int products = largeProducts, int sales = largeSales}) async {
  await addLargePharmacy(store.db, products: products, sales: sales);
  await addLongDelivery(store.db, userId: 'mu-u1');
}
