// The new app's half of tool/gate-desk.mjs: the cashier desk shared with today's React app. Here Ben the cashier is paid for a
// token sent from today's app, then Amina the dispenser sends one that today's app is paid for. Fictional pharmacy only.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/core/rules/cashier_desk.dart';
import 'package:rxpos/features/cashier_desk/application/desk.dart';

import 'person.dart';

void main() {
  final out = Platform.environment['RXPOS_GATE_OUT'];
  test('one desk, two apps', () async {
    PackageInfo.setMockInitialValues(appName: 'RxPOS Test', packageName: 'com.rxpos.v2test', version: '2.0.0', buildNumber: '1', buildSignature: '');
    void tell(String what, [String text = '']) => File('$out.$what').writeAsStringSync(text);
    Future<String> hear(String what) async {
      for (var i = 0; i < 900 && !File('$out.$what').existsSync(); i++) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      return File('$out.$what').readAsStringSync();
    }

    Future<T> until<T>(Person p, Future<List<T>> Function() f) async {
      for (var i = 0; i < 20; i++) {
        await p.sync();
        final l = await f();
        if (l.isNotEmpty) return l.single;
      }
      throw StateError('${p.email} waited in vain');
    }

    final cashier = Person('ben@test.rx'), dispenser = Person('amina@test.rx');
    await cashier.signIn();
    await dispenser.signIn();
    expect(deskOnAt(await cashier.box.read(pharmacyProvider.future)), isTrue);
    await openShift(cashier);
    tell('ready');

    // a token from today's app is paid here
    final number = await hear('sent');
    final t = await until(cashier, () async => (await cashier.lists()).waiting);
    expect((t['token'], t['userName']), (number, 'Amina'));
    await cashier.till.openToken(t);
    cashier.till.method(const PaymentMethod(id: 'cash', name: 'Cash', type: 'cash'));
    final sale = await cashier.till.complete();
    await cashier.sync();
    tell('paid', '${sale['number']}');
    await hear('handed');
    for (var i = 0; i < 20 && (await cashier.lists()).paid.isNotEmpty; i++) {
      await cashier.sync();
    }
    expect((await cashier.lists()).paid, isEmpty, reason: "handed over in today's app");

    // a token from here is paid in today's app
    await dispenser.sync();
    await dispenser.ring(3);
    final mine = await dispenser.till.sendToCashier();
    await dispenser.sync();
    tell('sent-here', '${mine['token']}');
    await hear('paid-there');
    final paid = await until(dispenser, () async => (await dispenser.lists()).paid);
    expect((paid.token['token'], paid.sale['cashier']), (mine['token'], 'Ben'));
    await dispenser.desk.handOver(paid);
    await dispenser.sync();
    expect(takenBy(mine, 'x'), '');
    tell('done', '${await dispenser.stock()}');
    await cashier.close();
    await dispenser.close();
  }, skip: out == null ? 'run by tool/gate-desk.mjs' : null, timeout: const Timeout(Duration(minutes: 5)));
}
