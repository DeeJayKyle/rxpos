// Settings and This device brought up to today's app: the menu an administrator arranges, for everyone and for each
// role; the low-stock text; spreadsheets; settings that are shared; the extras, speed, history and layout of this phone.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/presentation/export.dart';
import 'package:rxpos/core/rules/js.dart';
import 'package:rxpos/core/rules/menu.dart';
import 'package:rxpos/core/speed/slow_net.dart';
import 'package:rxpos/core/speed/speed_log.dart';
import 'package:rxpos/features/settings/presentation/settings_kit.dart';
import 'package:rxpos/features/settings/presentation/your_data.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Future<void> tap(AppOnScreen a, Finder f) async {
    await a.until(f, '$f');
    ScaffoldMessenger.of(a.tester.element(find.byType(Scaffold).first)).clearSnackBars(); // a message can cover a button at the foot
    await a.settle(4);
    await a.tester.ensureVisible(f.first);
    await a.settle(2);
    await a.tester.tap(f.first);
    await a.settle(5);
  }

  Finder key(String k) => find.byKey(Key(k));
  Finder value(String k) => find.byKey(ValueKey(k));
  Future<Rec> settings(AppOnScreen a) => a.live(a.store.settingsRecord);
  bool ticked(AppOnScreen a, String k) => a.tester.widget<FilterChip>(value(k)).selected;

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('$name: Settings → Menu hides pages for everyone and chooses what a role sees first', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/settings?tab=menu', size: size);
      await a.until(key('menu-settings'));
      await shot(tester, 'settings-menu-$name');
      expect(value('show-/settings'), findsNothing, reason: 'Settings, where pages are shown again, can\'t be hidden');
      await tap(a, value('show-/quiz'));
      await tap(a, value('show-/labels'));
      expect(tester.widget<Text>(key('menu-hidden')).data, contains('2 hidden.'));
      // the cashier: Customers out; the preview follows before anything is saved
      final had = ticked(a, 'first-/customers');
      await tap(a, value('first-/customers'));
      expect(ticked(a, 'first-/customers'), !had);
      await tester.ensureVisible(key('role-preview'));
      await shot(tester, 'settings-menu-role-$name');
      expect((await settings(a))['hiddenMenu'], isNull, reason: 'nothing is saved yet');
      await tap(a, key('menu-save'));
      final s = await settings(a);
      expect(s['hiddenMenu'], ['/quiz', '/labels']);
      final own = (rec(s['roleMenus'])['cashier']! as List).cast<String>();
      expect(own.contains('/customers'), !had);
      expect(own, isNot(contains('/sync')), reason: 'a page only this app has stays out of the shared settings');
      await tap(a, key('role-standard'));
      await tap(a, key('show-every-page'));
      await tap(a, key('menu-save'));
      expect((await settings(a))['hiddenMenu'], isEmpty);
      expect(rec((await settings(a))['roleMenus']), isEmpty);
      expect([for (final x in await a.rows('audit')) if (x['details'] == 'menu') x], hasLength(2));
      await a.close();
    });

    testWidgets('$name: This device', (tester) async {
      final a = AppOnScreen(tester);
      Future<String?> kept(String k) => a.live(() => a.container.read(deviceValueProvider(k).future));
      await a.open('/device', size: size);
      await a.until(find.text('This device'));
      expect(key('speed'), findsNothing, reason: 'folded until it is needed');
      expect(key('control-centre'), findsNothing, reason: 'the extras are off on a new device');
      await shot(tester, 'device-$name');
      await tap(a, value('quick-cc'));
      expect(key('control-centre'), findsOneWidget);
      await tap(a, find.widgetWithText(ExpansionTile, 'Speed'));
      await tester.ensureVisible(key('speed'));
      await a.settle(2);
      await shot(tester, 'device-speed-$name');
      expect(a.container.read(slowNetProvider), isFalse);
      await tap(a, key('slow-net'));
      await tap(a, find.text('On').last);
      expect((await kept(slowNetKey), a.container.read(slowNetProvider)), ('on', true));
      // the layout goes back behind a warning and a last question
      await a.live(() => a.container.read(deviceValueProvider(zoomKey).notifier).set('1.15'));
      await tap(a, value("danger-Reset this device's layout"));
      await tap(a, key('danger-yes'));
      await tap(a, find.widgetWithText(FilledButton, 'Reset the layout'));
      expect(await kept(zoomKey), isNull);
      await a.close();
    });
  }

  testWidgets('the search finds a setting anywhere and opens it', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/settings', size: const Size(360, 740));
    await tester.enterText(key('settings-search'), 'slow connection');
    await a.settle(3);
    await tap(a, find.widgetWithText(ListTile, 'Speed'));
    await a.until(key('speed'));
    await a.settle(8);
    expect(tester.getTopLeft(key('speed')).dy, inInclusiveRange(0, 740), reason: 'its card is in view');
    await tester.ensureVisible(key('settings-search'));
    await tester.enterText(key('settings-search'), 'spreadsheet');
    await a.settle(3);
    await tap(a, find.widgetWithText(ListTile, 'Your data, as spreadsheets'));
    await a.until(key('your-data'));
    await a.close();
  });

  testWidgets('someone without the right to the settings finds only what they may open', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/device', size: const Size(360, 740), can: {'pos.sell'});
    await tester.enterText(key('settings-search'), 'phone');
    await a.settle(3);
    expect(find.widgetWithText(ListTile, 'Pharmacy phone number'), findsNothing);
    expect(find.widgetWithText(ListTile, 'Phone bottom bar'), findsOneWidget);
    await a.close();
  });

  testWidgets('the low-stock text: medicines, phones, and what stops it', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/settings?tab=alerts');
    await a.until(key('low-sms'));
    await tap(a, key('low-sms-on'));
    await tap(a, key('low-sms-save'));
    expect(find.text('Choose at least one medicine'), findsOneWidget);
    final p = (await a.rows('products')).firstWhere((x) => x['kit'] == null);
    await tester.enterText(key('low-sms-search'), '${p['name']}');
    await a.settle(3);
    await tap(a, value('low-sms-add-${p['id']}'));
    await tap(a, key('low-sms-save'));
    expect(find.text('Add a phone number to text'), findsOneWidget);
    await tester.enterText(key('low-sms-phones'), '0772 000 111');
    await tester.ensureVisible(key('low-sms-on'));
    await a.settle(4);
    await shot(tester, 'low-sms');
    await tap(a, key('low-sms-save'));
    expect((await settings(a))['lowSms'], {'on': true, 'ids': [p['id']], 'phones': '0772 000 111'});
    // two emails the cloud sends only when asked: not shown as on
    for (final label in ['Also email the list', "Also email last month's"]) {
      expect(tester.widget<CheckboxListTile>(find.widgetWithText(CheckboxListTile, label).hitTestable().evaluate().isEmpty ? find.ancestor(of: find.textContaining(label), matching: find.byType(CheckboxListTile)).first : find.widgetWithText(CheckboxListTile, label)).value, isFalse, reason: label);
    }
    await a.close();
  });

  testWidgets('Pharmacy and Receipts: typed prices, commission, brand colour and the receipt style are shared', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/settings', change: (d) => d.saveSettings({'name': 'Sample Pharmacy', 'currency': 'UGX', 'priceRound': 50}));
    await tap(a, key('set-roundTyped'));
    expect((await settings(a))['roundTyped'], isTrue);
    await tap(a, value('settings-receipts'));
    Finder field(String k) => find.byWidgetPredicate((w) => w is TextFormField && w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('set-$k-'));
    await tester.enterText(field('commissionPct'), '80');
    await tester.enterText(field('brandColor'), '#AA3377');
    await tap(a, find.byWidgetPredicate((w) => w is DropdownButtonFormField<String> && w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('set-receiptStyle')));
    await tap(a, find.textContaining('Compact').last);
    await tap(a, find.widgetWithText(FilledButton, 'Save').last);
    final s = await settings(a);
    expect((s['commissionPct'], s['brandColor'], s['receiptStyle']), (50, '#aa3377', 'compact'));
    await a.close();
  });

  test('a spreadsheet keeps every column and never holds a formula', () {
    final csv = toCsv(sheetRows([
      {'id': 'a', '_x': 1, 'name': '=HYPERLINK("x")', 'packs': [{'size': 10.0}]},
      {'id': 'b', 'note': 'later field', 'price': -500},
    ]));
    expect(csv.split('\n').first, 'id,name,packs,note,price');
    expect(csv, contains('"\'=HYPERLINK(""x"")"'));
    expect(csv, contains('"[{""size"":10}]"'));
    expect(csv, contains('"-500"'));
  });

  test('ticking a role\'s pages: at least one stays, a folded entry moves as one', () {
    const sell = MenuItem('/pos', 'Till'), money = MenuItem('/expenses', 'Money', pages: ['/expenses', '/banks']), set = MenuItem('/settings', 'Settings');
    const menu = [MenuGroup('Sell', [sell]), MenuGroup('Money', [money]), MenuGroup('Settings', [set])];
    expect(flipRolePage(menu, null, sell), ['/expenses', '/banks', '/settings']);
    expect(flipRolePage(menu, {'/pos'}, money), ['/pos', '/expenses', '/banks']);
    expect(flipRolePage(menu, {'/pos', '/settings'}, sell), isNull);
  });

  test('speed: the middle and slowest page, and when a line counts as slow', () {
    final log = SpeedLog();
    for (final (i, ms) in [120, 80, 1500].indexed) {
      log.add('/p$i', ms);
    }
    expect((log.median, log.slowest!.to, speedText(1500), speedVerdict(120)), (120, '/p2', '1.5 s', 'quick'));
    for (var i = 0; i < 60; i++) {
      log.add('/x', 10);
    }
    expect(log.pages, hasLength(40));
    expect(NetFacts.of({'type': 'mobile', 'down': 200}).slow, isTrue);
    expect(NetFacts.of({'type': 'mobile', 'down': 12000}).slow, isFalse);
    expect(NetFacts.of({'type': 'wifi', 'down': 200}).slow, isFalse);
    expect(NetFacts.of({'type': 'mobile', 'down': 12000, 'saveData': true}).slow, isTrue);
    expect(NetFacts.of({'type': 'mobile', 'down': 2500}).text, 'Mobile data · about 2.5 Mbps');
  });

  test('the search has a home for every setting', () {
    final homes = {for (final s in settingsSections) s.$2};
    for (final (label, _, where) in settingsIndex) {
      expect(homes, contains(where), reason: label);
    }
  });
}
