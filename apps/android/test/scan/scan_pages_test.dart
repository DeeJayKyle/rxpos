// Scanning on the real screens: a Bluetooth or USB scanner with no box chosen, and the camera, on the till, Add Stock
// and a stock count. The camera itself is a stand-in; a real one is on docs/DEVICE_TESTS.md.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/platform.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';

import '../app_on_screen.dart';
import '../shots.dart';

class _Camera extends MobileScannerPlatform {
  final codes = StreamController<BarcodeCapture?>.broadcast(), torch = StreamController<TorchState>.broadcast();
  MobileScannerErrorCode? problem;
  bool lit = false;
  int stops = 0;
  @override
  Stream<BarcodeCapture?> get barcodesStream => codes.stream;
  @override
  Stream<TorchState> get torchStateStream => torch.stream;
  @override
  Stream<double> get zoomScaleStateStream => const Stream.empty();
  @override
  Widget buildCameraView() => const ColoredBox(key: Key('camera'), color: Colors.grey, child: SizedBox.expand());
  @override
  Future<MobileScannerViewAttributes> start(StartOptions startOptions) async {
    if (problem != null) throw MobileScannerException(errorCode: problem!);
    return const MobileScannerViewAttributes(cameraDirection: CameraFacing.back, currentTorchMode: TorchState.off, size: Size(720, 1280), numberOfCameras: 1);
  }
  @override
  Future<void> stop() async => stops++;
  @override
  Future<void> pause() async {}
  @override
  Future<void> dispose() async => stops++;
  @override
  Future<void> updateScanWindow(Rect? window) async {}
  @override
  Future<void> setFocusPoint(Offset position) async {}
  @override
  Future<void> toggleTorch() async => torch.add((lit = !lit) ? TorchState.on : TorchState.off);
  void sees(String code) => codes.add(BarcodeCapture(barcodes: [Barcode(rawValue: code)]));
}

const _digits = [
  LogicalKeyboardKey.digit0, LogicalKeyboardKey.digit1, LogicalKeyboardKey.digit2, LogicalKeyboardKey.digit3, LogicalKeyboardKey.digit4, //
  LogicalKeyboardKey.digit5, LogicalKeyboardKey.digit6, LogicalKeyboardKey.digit7, LogicalKeyboardKey.digit8, LogicalKeyboardKey.digit9,
];
const _phone = Size(400, 860);

void main() {
  Future<void> medicine(Edit d, String id, String name, String code, {double qty = 300, Map<String, Object?> more = const {}}) async {
    d.put('products', {'id': id, 'name': name, 'unit': 'Tablet', 'price': 1000, 'cost': 400, 'barcode': code, ...more});
    if (qty > 0) {
      final b = await d.addBatch(productId: id, batch: 'B-$id', expiry: '2031-01-31', cost: 400);
      d.move(productId: id, qty: qty, type: 'Opening stock', branchId: 'main', batchId: '${b['id']}');
    }
  }

  void openShift(Edit d) => d.put('shifts', {'id': 'sh1', 'userId': 'made-up', 'user': 'Test', 'branchId': 'main', 'start': d.now, 'float': 0, 'status': 'open'});

  /// The scanner: every key at once, then Enter
  Future<void> scan(WidgetTester tester, String code) async {
    for (final c in code.split('')) {
      await tester.sendKeyEvent(_digits[int.parse(c)], character: c);
    }
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
  }

  List<String> cart(WidgetTester tester) {
    final c = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    return [for (final l in c.read(saleControllerProvider(false)).lines) l.name];
  }

  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);
  late _Camera camera;
  setUp(() {
    cameraInTests = true;
    MobileScannerPlatform.instance = camera = _Camera();
  });
  tearDown(() => cameraInTests = false);

  testWidgets('till: a Bluetooth scanner on a phone adds the medicine with no box chosen; over a dialog it presses nothing', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', size: _phone, change: (d) async {
      openShift(d);
      await medicine(d, 'z1', 'Zedol 500mg', '7019991');
    });
    FocusManager.instance.primaryFocus?.unfocus();
    await a.settle();
    await scan(tester, '7019991');
    await a.settle();
    expect(cart(tester), ['Zedol 500mg']);

    var pressed = 0;
    unawaited(showDialog<void>(
        context: tester.element(find.byType(Scaffold).last),
        builder: (c) => AlertDialog(content: const Text('Sure?'), actions: [TextButton(autofocus: true, onPressed: () => pressed++, child: const Text('Yes'))])));
    await a.settle();
    await scan(tester, '7019991');
    await a.settle();
    expect(pressed, 0, reason: 'the scan’s Enter');
    expect(cart(tester), ['Zedol 500mg'], reason: 'nothing added behind a dialog');
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    expect(pressed, 1, reason: 'a person’s Enter still works');
    await a.close();
  });

  testWidgets('till: the camera adds each pack once, says what matched nothing and refuses an expired pack', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/pos', size: _phone, change: (d) async {
      openShift(d);
      await medicine(d, 'z1', 'Zedol 500mg', '7019991');
      await medicine(d, 'z2', 'Gavix 20mg', '5012345678900');
    });
    await tester.tap(find.byTooltip('Scan with the camera'));
    await a.until(find.byKey(const Key('camera')));
    camera.sees('7019991');
    await a.settle(3);
    camera.sees('7019991'); // still held in front of it
    await a.settle();
    expect(find.text('Zedol 500mg added'), findsOneWidget);
    expect(find.text('Done (1 scanned)'), findsOneWidget);
    await shot(tester, 'camera-added');
    camera.sees('7770001');
    await a.settle();
    expect(find.text('No medicine has the barcode 7770001'), findsOneWidget);
    // a 2D pack code as the camera gives it: the separator first, expired in January 2020
    camera.sees('\x1d01050123456789001720013110OLD1');
    await a.settle();
    expect(find.textContaining('This Gavix 20mg pack expired on 31/01/2020'), findsOneWidget);
    expect(find.text('Done (1 scanned)'), findsOneWidget);
    await shot(tester, 'camera-expired');
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await a.settle(3);
    expect(tester.takeException(), isNull, reason: 'text at 200%');
    await shot(tester, 'camera-large');
    tester.platformDispatcher.clearTextScaleFactorTestValue();
    camera.sees('01050123456789001731013110B-z2');
    await a.settle();
    expect(find.text('Gavix 20mg added (batch B-z2)'), findsOneWidget);

    await tester.tap(find.byTooltip('Turn the torch on'));
    await a.settle(3);
    expect(find.byTooltip('Turn the torch off'), findsOneWidget);
    await tester.tap(find.text('Done (2 scanned)'));
    await a.settle();
    expect(find.byKey(const Key('camera')), findsNothing);
    expect(camera.stops, greaterThan(0));
    expect(cart(tester), ['Zedol 500mg', 'Gavix 20mg']);
    await a.close();
  });

  testWidgets('the camera refused: says where to allow it, and Try again starts it', (tester) async {
    final a = AppOnScreen(tester);
    camera.problem = MobileScannerErrorCode.permissionDenied;
    await a.open('/pos', size: _phone, change: openShift);
    await tester.tap(find.byTooltip('Scan with the camera'));
    await a.until(find.textContaining('may not use the camera'));
    await shot(tester, 'camera-refused');
    camera.problem = null;
    await tester.tap(find.text('Try again'));
    await a.until(find.byKey(const Key('camera')));
    await a.close();
  });

  testWidgets('Add Stock: a scanner adds a line; a new barcode starts a new medicine and shuts the camera', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/add-stock', size: _phone, change: (d) => medicine(d, 'z1', 'Zedol 500mg', '7019991'));
    FocusManager.instance.primaryFocus?.unfocus();
    await a.settle();
    await scan(tester, '7019991');
    await a.settle();
    expect(find.textContaining('Zedol 500mg'), findsWidgets);
    await tester.ensureVisible(find.byTooltip('Scan medicines into the delivery'));
    await a.settle(3);
    await tester.tap(find.byTooltip('Scan medicines into the delivery'));
    await a.until(find.byKey(const Key('camera')));
    camera.sees('7770001');
    await a.settle();
    expect(find.byKey(const Key('camera')), findsNothing);
    final kept = await a.live(() => a.store.rows('products'));
    expect(kept.where((p) => p['barcode'] == '7770001'), isEmpty, reason: 'nothing saved until the delivery is received');
    await a.close();
  });

  testWidgets('stock count: a scan finds the medicine; Scan & count adds a whole box each time, with the time it was counted', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/stock-count', size: _phone, change: (d) async {
      await medicine(d, 'z1', 'Zedol 500mg', '7019991', more: {'packs': [{'name': 'Box', 'size': 100}]});
      d.put('stockCounts', {'id': 'c1', 'number': 'SC-1', 'name': 'Shelf A', 'date': d.now, 'branchId': 'main', 'scope': 'empty', 'scopeLabel': 'Scan as you go', 'productIds': <String>[], 'blind': true, 'status': 'open', 'startedBy': 'Test', 'startedAt': d.now});
    });
    await a.until(find.text('Continue'));
    await tester.ensureVisible(find.text('Continue'));
    await a.settle(3);
    await tester.tap(find.text('Continue'));
    await a.settle();
    await a.until(find.text('Scan & count'));
    await tester.tap(find.text('Scan & count'));
    await a.until(find.byKey(const Key('camera')));
    for (final code in ['7019991', '7770001', '7019991', '7770001', '7019991']) {
      camera.sees(code);
      await a.settle();
    }
    expect(find.text('Zedol 500mg: 300 counted (batch B-z1), +1 Box of 100 tablets'), findsOneWidget);
    await tester.tap(find.text('Done (3 scanned)'));
    await a.settle();
    final line = ((await a.rows('countItems')).single['lines'] as List).single as Map;
    expect((line['qty'], line['sys']), (300, 300));
    expect(DateTime.tryParse('${line['at']}'), isNotNull);

    FocusManager.instance.primaryFocus?.unfocus();
    await a.settle();
    await scan(tester, '7019991');
    await a.settle();
    expect(tester.widget<TextField>(find.byKey(const Key('count-search'))).controller!.text, 'Zedol 500mg');
    await shot(tester, 'count-found');
    await a.close();
  });
}
