// Reading a page by AI, the interaction check and the plan card, on the real app with a pretend cloud.
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/network/api_failure.dart';
import 'package:rxpos/core/network/cloud_api.dart';
import 'package:rxpos/core/network/files.dart';
import 'package:rxpos/core/rules/dates.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/data/pharmacy_providers.dart';
import 'package:rxpos/core/entities/product.dart';
import 'package:rxpos/core/entities/sale.dart';
import 'package:rxpos/features/ai/data/scans.dart';
import 'package:rxpos/features/ai/domain/reader.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/sales_pos/application/sale_controller.dart';
import 'package:rxpos/screens/ai_vision_scanner_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

const _phone = Size(360, 640), _tablet = Size(1280, 800);
const _down = ApiFailure(ApiFailureKind.server, 'This is busy right now. Try again shortly.', status: 429);

class _Cloud extends CloudApi {
  _Cloud() : super(Dio(), '');
  final asked = <(String, String)>[]; // which reader, the picture
  final drugs = <List<String>>[];
  final paid = <(String, String)>[];
  Object? scanFails, visionFails;
  Rec reply = const {}, answer = const {'interactions': <Object>[]};
  Rec bill = const {};
  String status = 'PENDING';

  @override
  Future<Map<String, Object?>> aiScan(String kind, String image, [String text = '']) async {
    asked.add(('scan $kind', image));
    if (scanFails != null) throw scanFails!;
    return reply;
  }

  @override
  Future<Map<String, Object?>> aiVision(String kind, String image, [String text = '']) async {
    asked.add(('vision $kind', image));
    if (visionFails != null) throw visionFails!;
    return reply;
  }

  @override
  Future<Map<String, Object?>> aiDrugs(String mode, List<String> drugs) async {
    this.drugs.add(drugs);
    if (answer.isEmpty) throw const ApiFailure(ApiFailureKind.offline, 'No internet');
    return answer;
  }

  Rec get _invoice => {
        'id': 'b1', 'provider': 'mtn', 'phone': '256772123456', 'amount': 150000, 'currency': 'UGX', 'status': status, 'createdAt': '2026-12-30T09:00:00.000Z',
        'paidUntil': status == 'PAID' ? '2028-01-05' : null,
      };
  @override
  Future<Map<String, Object?>> billing() async => bill;
  @override
  Future<Map<String, Object?>> billingRenew(String provider, String phone) async {
    paid.add((provider, phone));
    return {'invoice': _invoice};
  }

  @override
  Future<Map<String, Object?>> billingStatus(String id) async => {'invoice': _invoice, 'plan': {...rec(bill['plan']), if (status == 'PAID') 'paidUntil': '2028-01-05'}};
}

/// A photo of a prescription as a phone's camera saves it: on its side, with a note to turn it. Seen upright, its top
/// third (the patient) is red and the rest (the medicines) is blue.
Uint8List _photo() {
  final seen = img.Image(width: 300, height: 400);
  img.fill(seen, color: img.ColorRgb8(0, 0, 255));
  img.fillRect(seen, x1: 0, y1: 0, x2: 299, y2: 133, color: img.ColorRgb8(255, 0, 0));
  final side = img.copyRotate(seen, angle: -90);
  side.exif.imageIfd.orientation = 6;
  side.exif.imageIfd['Make'] = 'SecretPhone';
  return img.encodeJpg(side, quality: 95);
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Future<void> tap(AppOnScreen a, Finder f) async {
    await a.until(f);
    await a.tester.ensureVisible(f.first);
    await a.settle(2);
    await a.tester.tap(f.first);
    await a.settle();
  }

  /// A medicine of the made-up pharmacy that needs no prescription, in stock
  Future<Product> plain(AppOnScreen a) async {
    final d = await a.live(() => a.container.read(pharmacyProvider.future));
    return d.products.firstWhere((p) => !p.rx && !p.controlled && p.price > 0 && d.stockOf(p.id) > 50);
  }

  test('a photo is turned upright, loses what the camera wrote in it, and is cut to the box', () {
    final up = uprightJpeg('data:image/jpeg;base64,${base64Encode(_photo())}'), whole = img.decodeImage(up)!;
    expect((whole.width, whole.height), (300, 400));
    expect(whole.getPixel(150, 20).r, greaterThan(200)); // the patient at the top
    final part = dataUrlBytes(cropPicture(up, (x: .05, y: .35, w: .9, h: .5))), cut = img.decodeImage(part)!;
    expect((cut.width, cut.height), (270, 200));
    for (final p in cut) {
      expect(p.r, lessThan(60));
    }
    expect(latin1.decode(part).contains('SecretPhone'), isFalse);
    expect(latin1.decode(up).contains('SecretPhone'), isFalse);
  });

  test('a sale from today’s app keeps its scanned directions, written as plain text', () {
    expect(SaleItem.fromJson({'id': 'x', 'name': 'X', 'qty': 1, 'price': 1, 'directions': '1 tablet twice a day'}).directions, {'dose': '1 tablet twice a day'});
    expect(SaleItem.fromJson({'id': 'x', 'name': 'X', 'qty': 1, 'price': 1}).directions, null);
  });

  for (final (name, size) in [('phone', _phone), ('tablet', _tablet)]) {
    testWidgets('a prescription at the till on a $name: only the box is sent, checked by a person, then on the sale', (tester) async {
      final a = AppOnScreen(tester), cloud = _Cloud()..scanFails = const ApiFailure(ApiFailureKind.server, 'Not set up', status: 503);
      await a.open('/pos', size: size, overrides: [
        cloudApiProvider.overrideWithValue(cloud), hasCameraProvider.overrideWithValue(true), cameraPictureProvider.overrideWithValue(() async => _photo()),
      ]);
      final med = await plain(a);
      cloud.reply = {
        'patient': '', 'prescriber': 'Dr Sample',
        'items': [
          {'name': med.name, 'qty': 2, 'unit': 'tablet', 'directions': '1 three times a day', 'confidence': .93},
          {'name': 'Zzyzx unknown', 'qty': 1, 'unit': 'odd', 'confidence': .4},
        ],
      };
      await tap(a, find.byKey(const Key('scan-rx')));
      await tap(a, find.byKey(const Key('scan-camera')));
      await a.until(find.byKey(const Key('rx-crop')));
      expect(cloud.asked, isEmpty); // nothing leaves before the box is confirmed
      FilledButton use() => tester.widget(find.byKey(const Key('crop-use')));
      expect(use().onPressed, isNull);
      await shot(tester, 'crop-$name');
      await tap(a, find.byKey(const Key('crop-sure')));
      expect(use().onPressed, isNotNull);
      // moving the box asks again
      await tester.ensureVisible(find.byKey(const Key('crop-box')));
      await a.settle(2);
      final before = tester.getRect(find.byKey(const Key('crop-box')));
      await tester.timedDrag(find.byKey(const Key('crop-box')), const Offset(0, 12), const Duration(milliseconds: 200));
      await a.settle(3);
      expect(tester.getRect(find.byKey(const Key('crop-box'))).top - before.top, closeTo(12, 1.5));
      expect(use().onPressed, isNull);
      await tester.timedDrag(find.byKey(const Key('crop-corner')), const Offset(-30, -10), const Duration(milliseconds: 200));
      await a.settle(3);
      expect(tester.getRect(find.byKey(const Key('crop-box'))).width, closeTo(before.width - 30, 1.5));
      await tap(a, find.byKey(const Key('crop-sure')));
      await tap(a, find.byKey(const Key('crop-use')));
      await a.until(find.text('Read clearly 93%'));
      expect([for (final x in cloud.asked) x.$1], ['scan prescription', 'vision prescription']); // the second reader answered
      for (final (_, picture) in cloud.asked) {
        for (final p in img.decodeImage(dataUrlBytes(picture))!) {
          expect(p.r, lessThan(60)); // no patient in either
        }
      }
      expect(find.text('Hard to read 40%'), findsOneWidget);
      await shot(tester, 'rx-read-$name');
      await tap(a, find.byKey(const Key('scan-use')));
      final s = a.container.read(saleControllerProvider(false));
      expect([for (final l in s.lines) (l.id, l.qty, l.directions?['dose'])], [(med.id, 2.0, '1 three times a day')]);
      await a.close();
    });
  }

  testWidgets('no answer now: the invoice waits on the phone, is read later, and a person checks it', (tester) async {
    final a = AppOnScreen(tester), cloud = _Cloud()..scanFails = _down..visionFails = _down;
    await a.open('/add-stock', size: _tablet, engage: true, overrides: [
      cloudApiProvider.overrideWithValue(cloud), hasCameraProvider.overrideWithValue(true), cameraPictureProvider.overrideWithValue(() async => _photo()),
    ]);
    final med = await plain(a);
    await tap(a, find.byKey(const Key('ai-scan-invoice')));
    await tap(a, find.byKey(const Key('scan-camera')));
    await a.until(find.textContaining('waiting to be read'));
    await shot(tester, 'scan-waits');
    final store = a.container.read(scanStoreProvider);
    expect([for (final s in await a.live(store.all)) (s.kind, s.state, s.pages.length)], [('invoice', 'waiting', 1)]);
    cloud
      ..scanFails = null
      ..reply = {'lines': [{'name': med.name, 'batch': 'B77', 'expiry': '2028-06-30', 'boxes': 3, 'unitsPerBox': 10, 'unitCostUGX': 80, 'confidence': .7}]};
    await a.live(() => tester.state<EngageWatchersState>(find.byType(EngageWatchers, skipOffstage: false)).readScans());
    await a.until(find.textContaining('read, ready to check'));
    await tap(a, find.text('Check it'));
    await a.until(find.text('Check 70%'));
    await shot(tester, 'invoice-read');
    await tap(a, find.byKey(const Key('scan-use')));
    await a.until(find.textContaining('B77'));
    expect(await a.live(store.all), isEmpty);
    await a.close();
  });

  testWidgets('a refusal is said, not kept; a scan is forgotten after 7 days; 12 at most', (tester) async {
    final a = AppOnScreen(tester), cloud = _Cloud()..scanFails = const ApiFailure(ApiFailureKind.refused, 'Only staff who receive stock can do this.', status: 403);
    await a.open('/', overrides: [cloudApiProvider.overrideWithValue(cloud)]);
    final store = a.container.read(scanStoreProvider);
    await a.live(() => store.keep('invoice', ['data:,x']));
    expect(await a.live(() => store.readWaiting(cloud)), 0);
    expect([for (final s in await a.live(store.all)) (s.state, s.error)], [('failed', 'Only staff who receive stock can do this.')]);
    expect(cloud.asked.length, 1); // no second reader after a refusal
    await a.live(() => a.db.customStatement("UPDATE kv SET v = json_set(v, '\$.at', ${DateTime.now().subtract(const Duration(days: 8)).millisecondsSinceEpoch}) WHERE k LIKE 'ai:scan:%'"));
    expect(await a.live(store.all), isEmpty);
    Object? full;
    await a.live(() async {
      for (var i = 0; i < 12; i++) {
        await store.keep('invoice', ['data:,x']);
      }
      try {
        await store.keep('invoice', ['data:,x']);
      } on Exception catch (e) {
        full = e;
      }
    });
    expect('$full', contains('12 scans are already waiting'));
    await a.close();
  });

  testWidgets('check interactions: asked with a tap, medicine names only, kept for next time, gone when the sale changes', (tester) async {
    final a = AppOnScreen(tester), cloud = _Cloud();
    cloud.answer = {'interactions': [{'severity': 'major', 'drugs': ['One', 'Two'], 'effect': 'Made-up bleeding risk.', 'advice': 'Ask the prescriber.'}]};
    await a.open('/pos', size: _tablet, overrides: [cloudApiProvider.overrideWithValue(cloud)]);
    final sale = a.container.read(saleControllerProvider(false).notifier), d = await a.live(() => a.container.read(pharmacyProvider.future));
    final seen = <String>{}, meds = [for (final p in d.products) if (d.stockOf(p.id) > 5 && !p.controlled && p.generic.isNotEmpty && seen.add(p.generic)) p].take(3).toList();
    await a.live(() => sale.add(meds[0]));
    expect(find.byKey(const Key('ai-interactions')), findsNothing);
    await a.live(() => sale.add(meds[1]));
    await tap(a, find.byKey(const Key('ai-interactions')));
    await a.until(find.textContaining('Made-up bleeding risk. Ask the prescriber.'));
    expect(cloud.drugs, [[meds[0].generic, meds[1].generic]]);
    await shot(tester, 'interactions');
    await tap(a, find.byTooltip('Close'));
    await tap(a, find.byKey(const Key('ai-interactions')));
    expect(cloud.drugs.length, 1); // answered from this phone
    await a.live(() => sale.add(meds[2]));
    expect(find.byKey(const Key('ai-interactions-answer')), findsNothing);
    cloud.answer = const {};
    await tap(a, find.byKey(const Key('ai-interactions')));
    await a.until(find.textContaining("can't be reached now"));
    await a.close();
  });

  for (final (name, size) in [('phone', _phone), ('tablet', _tablet)]) {
    testWidgets('the plan on a $name: reminded, renewed with Mobile Money, moved on once paid', (tester) async {
      final a = AppOnScreen(tester), cloud = _Cloud(), until = localDate(DateTime.now().add(const Duration(days: 5)));
      final plan = {'name': 'Standard', 'price': 150000, 'currency': 'UGX', 'period': 'year', 'paidUntil': until};
      cloud.bill = {'plan': plan, 'networks': {'mtn': true, 'airtel': true}, 'invoices': <Object>[
        {'id': 'own-1', 'provider': 'owner', 'method': 'Cash', 'receipt': 'R-0007', 'currency': 'UGX', 'amount': 90000, 'status': 'PAID', 'createdAt': '2026-12-01T09:00:00.000Z', 'paidUntil': '2027-01-01'},
      ]};
      await a.open('/', size: size, change: (d) => d.put('license', {'id': 'license', 'plan': plan}), overrides: [cloudApiProvider.overrideWithValue(cloud)]);
      await a.until(find.byKey(const Key('plan-notice')));
      expect(find.textContaining('renewal is due in 5 days (UGX 150,000)'), findsOneWidget);
      await shot(tester, 'plan-notice-$name');
      await tap(a, find.text('Renew'));
      await a.until(find.byKey(const Key('plan-card')));
      expect(find.textContaining('Cash, receipt R-0007 · paid until'), findsOneWidget); // one the RxPOS provider wrote down
      await tester.enterText(find.byKey(const Key('plan-phone')), '0772 123456');
      await a.settle(2);
      await tap(a, find.byKey(const Key('plan-renew')));
      expect(cloud.paid, [('mtn', '0772 123456')]);
      await a.until(find.textContaining('MTN MoMo is asking 256772123456 to pay UGX 150,000'));
      expect(find.byKey(const Key('plan-renew')), findsNothing); // never asked twice while one waits
      await tester.ensureVisible(find.byKey(const Key('plan-payment')));
      await a.settle(3);
      await shot(tester, 'plan-card-$name');
      cloud.status = 'PAID';
      await tester.pump(const Duration(seconds: 6));
      await a.until(find.textContaining('Your plan now runs until 05/01/2028'));
      await tap(a, find.text('Later'));
      expect(find.byKey(const Key('plan-notice')), findsNothing);
      await a.close();
    });
  }
}
