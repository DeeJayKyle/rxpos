// The Appearance page on a phone and a tablet: every choice kept on this device and seen at once, a look that follows a
// person, a look for a role, the closing time; what a person without the right doesn't see.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/data/device_settings.dart';
import 'package:rxpos/core/theme/look_host.dart';
import 'package:rxpos/core/theme/theme_choice.dart';
import 'package:rxpos/core/theme/themes.dart';
import 'package:rxpos/features/engage/presentation/watchers.dart';
import 'package:rxpos/features/settings/presentation/appearance_screen.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  ThemeData theme(WidgetTester tester) => Theme.of(tester.element(find.byKey(const Key('appearance'))));
  Future<void> tap(AppOnScreen a, String key) async {
    final f = find.byKey(Key(key));
    await a.until(f, key);
    await a.tester.ensureVisible(f);
    await a.settle(2);
    await a.tester.tap(f);
    await a.settle(5);
  }

  for (final (name, size) in const [('phone', Size(360, 740)), ('tablet', Size(1280, 800))]) {
    testWidgets('$name: every choice shows at once and is kept on this device', (tester) async {
      final a = AppOnScreen(tester);
      await a.open('/appearance', size: size);
      Future<Look> look() => a.live(() => a.container.read(lookProvider.future));
      Future<String?> kept(String k) => a.live(() => a.container.read(deviceValueProvider(k).future));
      expect(theme(tester).colorScheme.primary.toARGB32(), paletteById('standard').primary);
      await shot(tester, 'appearance-$name');
      await tap(a, 'colour-pro');
      expect((await look()).theme, 'pro');
      expect(theme(tester).scaffoldBackgroundColor.toARGB32(), paletteById('pro').bg);
      await tap(a, 'high-contrast');
      expect((await look()).theme, 'high-contrast');
      await tap(a, 'high-contrast');
      expect((await look()).theme, 'pro', reason: 'the look from before High contrast');
      await tap(a, 'friendly-dates');
      expect(await kept('friendlyDates'), '0');
      await tap(a, 'friendly-dates');
      await tap(a, 'more-choices');
      await tap(a, 'corners-crisp');
      expect(theme(tester).extension<DesignTokens>()!.radius, 4);
      await tap(a, 'accent-rose');
      expect((await look()).accent, 'rose');
      await tap(a, 'shapes');
      expect(theme(tester).extension<DesignTokens>()!.shapes, isTrue);
      await tap(a, 'side-light');
      expect(contrast(theme(tester).extension<SideColors>()!.top.toARGB32(), 0xFFFFFFFF), lessThan(1.5));
      await tap(a, 'amounts-short');
      expect(await kept(amountStyleKey), 'short');
      await tap(a, 'dark-hours');
      expect(find.byKey(const Key('dark-from')), findsOneWidget);
      await shot(tester, 'appearance-more-$name');
      await tap(a, 'dark-hours');
      await tap(a, 'colour-standard');
      expect(((await look()).theme, (await look()).system), ('standard', true));
      expect(tester.takeException(), isNull);
      await a.close();
    });
  }

  testWidgets('keep my look and my photo go on my staff record; the pharmacy\'s target, closing time and role looks', (tester) async {
    final a = AppOnScreen(tester);
    final photo = Uint8List.fromList(img.encodePng(img.Image(width: 300, height: 200)));
    facePicker = () async => [(name: 'me.png', bytes: photo)];
    addTearDown(() => facePicker = null);
    await a.open('/appearance');
    await tap(a, 'more-choices');
    Future<Map<String, Object?>> me() async => (await a.rows('users')).firstWhere((u) => u['id'] == 'mu-u1');
    await tap(a, 'keep-my-look');
    expect((await me())['look'], {'theme': 'mint-teal', 'standard': true});
    await tap(a, 'my-photo');
    final small = '${(await me())['photo']}';
    expect(small, startsWith('data:image/jpeg'));
    expect(img.decodeJpg(base64Decode(small.split(',').last))!.width, 96);
    expect((await me())['role'], 'admin', reason: 'the rest of the record is as it was');
    final field = find.byKey(const Key('sales-target'));
    await tester.ensureVisible(field);
    await tester.enterText(field, '1500000');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await a.settle();
    expect((await a.live(() => a.store.settingsRecord()))['salesTarget'], 1500000);
    final role = find.byKey(const Key('role-look-cashier'));
    await tester.ensureVisible(role);
    await a.settle(2);
    await tester.tap(role);
    await a.settle(4);
    await tester.tap(find.text('RxPos Pro').last);
    await a.settle();
    expect((await a.live(() => a.store.settingsRecord()))['lookByRole'], {'cashier': 'pro'});
    await a.close();
  });

  testWidgets('a look that follows a person opens at sign-in; without the right the pharmacy\'s part is not shown', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/appearance', can: {'dashboard', 'pos.sell'}, change: (d) async {
      final me = (await a.store.rows('users')).firstWhere((u) => u['id'] == 'mu-u1');
      d.put('users', {...me, 'look': {'theme': 'navy-teal'}});
    });
    expect(theme(tester).colorScheme.primary.toARGB32(), paletteById('standard').primary, reason: 'not in the middle of work');
    a.container.invalidate(signInLookProvider); // the next sign-in
    await a.settle();
    expect(theme(tester).scaffoldBackgroundColor.toARGB32(), paletteById('navy-teal').bg);
    await tap(a, 'more-choices');
    expect(find.byKey(const Key('keep-my-look')), findsOneWidget);
    expect(find.byKey(const Key('sales-target')), findsNothing);
    await a.close();
  });

  testWidgets('dark at set hours follows the clock', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/appearance', overrides: [lookClockProvider.overrideWithValue(() => DateTime(2026, 12, 30, 21))]);
    await tap(a, 'colour-pro');
    await tap(a, 'more-choices');
    await tap(a, 'dark-hours');
    expect(theme(tester).brightness, Brightness.dark);
    await tap(a, 'dark-hours');
    expect(theme(tester).brightness, Brightness.light);
    await a.close();
  });

  testWidgets('half an hour before closing one message says so', (tester) async {
    final a = AppOnScreen(tester);
    await a.open('/appearance', overrides: [engageClockProvider.overrideWithValue(() => DateTime(2026, 12, 30, 20, 40))], change: (d) async {
      d.saveSettings({...await a.store.settingsRecord(), 'closingTime': '21:00'});
    });
    final w = tester.state<EngageWatchersState>(find.byType(EngageWatchers))..closing();
    await a.settle(3);
    expect(find.textContaining('Closing at 21:00'), findsOneWidget);
    expect(find.text('Close my shift'), findsOneWidget);
    ScaffoldMessenger.of(tester.element(find.byKey(const Key('appearance')))).clearSnackBars();
    await a.settle();
    w.closing();
    await a.settle(3);
    expect(find.textContaining('Closing at 21:00'), findsNothing, reason: 'once a day');
    expect((minutesToClose('', DateTime(2026)), minutesToClose('00:10', DateTime(2026, 1, 1, 23, 50))), (null, -1420));
    await a.close();
  });
}
