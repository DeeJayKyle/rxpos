// The receipt printer against a pretend network printer: what reaches the paper, and that a printer that is off, slow or
// stops never touches a sale and never gets one twice. Bluetooth and USB go through a pretend Android side.
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/printing/escpos.dart';
import 'package:rxpos/core/printing/receipt_printer.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('rxpos/printer');
  final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  late AppDatabase db;
  late ProviderContainer box;
  ReceiptPrinter printer() => box.read(receiptPrinterProvider);
  Future<void> set(Map<String, Object?> s) async => box.read(deviceValueProvider(printerKey).notifier).set(PrinterSettings(null).change(s));

  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    box = ProviderContainer(overrides: [appDatabaseProvider.overrideWithValue(db)]);
  });
  tearDown(() async {
    messenger.setMockMethodCallHandler(channel, null);
    box.dispose();
    await db.close();
  });

  /// Collects each job a till sends
  Future<(ServerSocket, List<List<int>>)> paper() async {
    final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0), jobs = <List<int>>[];
    server.listen((s) {
      final job = <int>[];
      jobs.add(job);
      s.listen(job.addAll, onError: (_) {}, onDone: s.destroy);
    });
    return (server, jobs);
  }

  test('a network printer gets the bytes as they are, one job after the other', () async {
    final (server, jobs) = await paper();
    await set({'mode': 'network', 'host': '127.0.0.1', 'port': server.port, 'kickPin': 5});
    final a = Uint8List.fromList(List.generate(90000, (i) => i % 251)), b = Uint8List.fromList([1, 2, 3]);
    await Future.wait([printer().send(a), printer().send(b)]);
    expect(await printer().openDrawer(), isTrue);
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(jobs, [a, b, drawerKick(5)]);
    await server.close();
  });

  test('a printer that is off says so, and the next receipt still goes out', () async {
    final (server, jobs) = await paper();
    final gone = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0), dead = gone.port;
    await gone.close();
    await set({'mode': 'network', 'host': '127.0.0.1', 'port': dead});
    await expectLater(printer().send(Uint8List.fromList([1])), throwsA(isA<PrintProblem>().having((e) => (e.message, e.started), 'what', ("Can't reach the printer at 127.0.0.1: is it on?", false))));
    await set({'mode': 'network', 'host': '127.0.0.1', 'port': server.port});
    await printer().send(Uint8List.fromList([2]));
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(jobs, [[2]]);
    await server.close();
  });

  test('Bluetooth and USB: the printer chosen for that way, likely printers first; a stopped print is marked as started', () async {
    final calls = <Map<Object?, Object?>>[];
    messenger.setMockMethodCallHandler(channel, (c) async {
      calls.add({'do': c.method, ...c.arguments as Map});
      if (c.method == 'list') return [{'id': 'AA', 'name': 'Headset', 'likely': false}, {'id': 'BB', 'name': 'InnerPrinter', 'likely': true}];
      if ((c.arguments as Map)['mode'] == 'ble') throw PlatformException(code: 'print', message: 'The printer stopped before the end: check its paper', details: true);
      return null;
    });
    expect([for (final p in await printer().find('bluetooth')) p.name], ['InnerPrinter', 'Headset']);
    await set({'mode': 'bluetooth', 'address': 'BB', 'ble': 'CC', 'usb': '1:2'});
    await printer().send(Uint8List.fromList([7]));
    expect((calls.last['mode'], calls.last['id']), ('bluetooth', 'BB'));
    expect(calls.last['data'], [7]);
    await set({'mode': 'usb', 'usb': '1:2'});
    await printer().send(Uint8List.fromList([7]));
    expect((calls.last['mode'], calls.last['id']), ('usb', '1:2'));
    await set({'mode': 'ble', 'ble': 'CC'});
    await expectLater(printer().send(Uint8List.fromList([7])), throwsA(isA<PrintProblem>().having((e) => e.started, 'started', isTrue)));
    expect(calls.where((c) => c['mode'] == 'ble'), hasLength(1), reason: 'never tried again by itself');
    await set({'mode': 'bluetooth'});
    await expectLater(printer().send(Uint8List.fromList([7])), throwsA(isA<PrintProblem>()));
  });

  test('settings: defaults, a damaged setting, the drawer kept shut, the test page', () async {
    final p = PrinterSettings.read('{broken');
    expect((p.mode, p.port, p.kick, p.kickPin, p.cut, p.paperOf(58), p.paperOf(0)), ('dialog', 9100, true, 2, true, 58, 80));
    expect(PrinterSettings({'mode': 'windows'}).mode, 'dialog');
    expect(await printer().openDrawer(always: true), isFalse, reason: 'the print dialog reaches no drawer');
    final (server, jobs) = await paper();
    await set({'mode': 'network', 'host': '127.0.0.1', 'port': server.port, 'kick': false, 'paper': 58});
    expect(await printer().openDrawer(), isFalse);
    await printer().testPrint(paper: 80, when: '30/12/2026 10:00');
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(jobs.single, testPageBytes(paper: 58, detail: '127.0.0.1:${server.port} - 30/12/2026 10:00'));
    await server.close();
  });
}
