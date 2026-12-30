// The receipt printer of this phone or tablet (This device → Receipt printer), as src/printer.ts: straight to a thermal
// printer in ESC/POS with the cash drawer on it, or Android's print dialog. Printing always comes after the sale is
// saved: a printer that is off, slow or out of paper is told to the cashier and never touches the sale.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart' show defaultTargetPlatform, TargetPlatform;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/device_settings.dart';
import '../rules/js.dart';
import 'escpos.dart';

/// Something a cashier can act on. [started]: part of the slip may already be on paper, so it isn't printed again unasked.
class PrintProblem implements Exception {
  const PrintProblem(this.message, {this.started = false});
  final String message;
  final bool started;
  @override
  String toString() => message;
}

const printerModes = [('dialog', 'Print dialog'), ('bluetooth', 'Bluetooth printer (paired)'), ('ble', 'Bluetooth Low Energy printer'), ('usb', 'USB printer'), ('network', 'Network printer (IP address)')];

/// This device's printer; the names of today's app, so a copied setting reads the same.
class PrinterSettings {
  PrinterSettings(Rec? raw) : _s = raw ?? const {};
  factory PrinterSettings.read(String? json) {
    try {
      return PrinterSettings(rec(jsonDecode(json ?? '{}')));
    } catch (_) {
      return PrinterSettings(null);
    }
  }
  final Rec _s;
  String _t(String k) => '${_s[k] ?? ''}';
  String get mode => printerModes.any((m) => m.$1 == _s['mode']) ? _t('mode') : 'dialog';
  String get host => _t('host').trim();
  int get port => num0(_s['port']) > 0 ? num0(_s['port']).round() : 9100;
  String get address => _t(mode == 'ble' ? 'ble' : 'address');
  String get usb => _t('usb');
  int get paper => num0(_s['paper']).round();
  bool get kick => _s['kick'] != false;
  int get kickPin => _s['kickPin'] == 5 ? 5 : 2;
  bool get cut => _s['cut'] != false;
  bool get direct => mode != 'dialog';

  /// The name of the printer chosen, as it was in the list.
  String get label => mode == 'network' ? '$host:$port' : _t('label').isNotEmpty ? _t('label') : mode == 'usb' ? 'USB' : address;
  int paperOf(num shared) => paper > 0 ? paper : shared > 0 ? shared.round() : 80;
  String change(Rec patch) => jsonEncode({..._s, ...patch});
}

const printerKey = 'printer';

typedef FoundPrinter = ({String id, String name, bool likely});

final receiptPrinterProvider = Provider<ReceiptPrinter>(ReceiptPrinter.new);

class ReceiptPrinter {
  ReceiptPrinter(this.ref);
  final Ref ref;
  static const _android = MethodChannel('rxpos/printer');
  static const _patience = Duration(seconds: 30);
  Future<void> _last = Future.value();

  Future<PrinterSettings> settings() async => PrinterSettings.read(await ref.read(deviceValueProvider(printerKey).future));

  /// Printers this phone can see for the chosen way, the likely ones first.
  Future<List<FoundPrinter>> find(String mode) async {
    try {
      final all = await _android.invokeListMethod<Map<Object?, Object?>>('list', {'mode': mode}) ?? const [];
      final out = [for (final p in all) (id: '${p['id']}', name: '${p['name']}', likely: p['likely'] == true)];
      return [...out.where((p) => p.likely), ...out.where((p) => !p.likely)];
    } on PlatformException catch (e) {
      throw PrintProblem(e.message ?? 'Could not list the printers');
    } on MissingPluginException {
      return const [];
    }
  }

  /// Sends [bytes] once the job before it is over. Never waits for ever, never sends twice by itself.
  Future<void> send(Uint8List bytes, {PrinterSettings? to}) {
    final job = _last.then((_) async => _send(bytes, to ?? await settings()));
    _last = job.catchError((_) {});
    return job;
  }

  Future<void> _send(Uint8List bytes, PrinterSettings p) async {
    if (p.mode == 'network') return _network(bytes, p);
    if (p.mode != 'usb' && p.address.isEmpty) throw const PrintProblem('Choose the Bluetooth printer in This device → Receipt printer');
    if (defaultTargetPlatform != TargetPlatform.android) throw const PrintProblem('This device prints through the print dialog only');
    try {
      await _android.invokeMethod<void>('print', {'mode': p.mode, 'id': p.mode == 'usb' ? p.usb : p.address, 'data': bytes}).timeout(_patience);
    } on TimeoutException {
      throw const PrintProblem('The printer is not answering', started: true);
    } on PlatformException catch (e) {
      throw PrintProblem(e.message ?? 'The printer did not answer', started: e.details == true);
    } on MissingPluginException {
      throw const PrintProblem('This device prints through the print dialog only');
    }
  }

  Future<void> _network(Uint8List bytes, PrinterSettings p) async {
    if (p.host.isEmpty) throw const PrintProblem("Set the printer's IP address in This device → Receipt printer");
    if (!RegExp(r'^[A-Za-z0-9.-]{1,253}$').hasMatch(p.host)) throw const PrintProblem("The printer's address is not valid");
    final Socket socket;
    try {
      socket = await Socket.connect(p.host, p.port, timeout: const Duration(seconds: 6));
    } catch (_) {
      throw PrintProblem("Can't reach the printer at ${p.host}: is it on?");
    }
    try {
      unawaited(socket.done.catchError((_) {}));
      socket.listen((_) {}, onError: (_) {}, cancelOnError: false);
      socket.add(bytes);
      await socket.flush().timeout(const Duration(seconds: 12));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    } catch (_) {
      throw const PrintProblem('The printer stopped before the end: check its paper', started: true);
    } finally {
      socket.destroy();
    }
  }

  /// Opens the drawer alone (a cash sale whose receipt isn't printed). [always]: the button on This device. False: there
  /// is no drawer to reach.
  Future<bool> openDrawer({bool always = false}) async {
    final p = await settings();
    if (!p.direct || (!always && !p.kick)) return false;
    await send(Uint8List.fromList(drawerKick(p.kickPin)), to: p);
    return true;
  }

  Future<void> testPrint({required num paper, required String when}) async {
    final p = await settings();
    await send(testPageBytes(paper: p.paperOf(paper), detail: '${p.label} - $when'), to: p);
  }
}
