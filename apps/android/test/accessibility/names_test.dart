// What a screen reader says where words alone don't show it: the phone's sale sheet, the open conversation, who a
// message goes to, and table headings with their order (today's app 1.57.1).
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import '../app_on_screen.dart';
import '../shots.dart';

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  testWidgets('the sale sheet, the open conversation and who gets a message have names', (tester) async {
    final app = AppOnScreen(tester), names = tester.ensureSemantics();
    await app.open('/pos', size: const Size(400, 800));
    await app.until(find.text('No items yet'));
    await tester.tap(find.text('No items yet'));
    await app.settle();
    expect(find.bySemanticsLabel('Current sale'), findsWidgets);
    await app.goTo('/messages');
    await app.settle();
    final who = tester.getSemantics(find.bySemanticsLabel(RegExp('^Who gets it\n')));
    expect(who.getSemanticsData().hasAction(SemanticsAction.tap), isTrue);
    names.dispose();
    await app.close();
  });

  testWidgets('conversations and table headings on a tablet', (tester) async {
    final app = AppOnScreen(tester), names = tester.ensureSemantics();
    await app.open('/chat', size: const Size(1280, 800));
    final team = find.byKey(const Key('conv-team'));
    await app.until(team);
    await tester.tap(team);
    await app.settle();
    expect(tester.getSemantics(team).getSemanticsData().flagsCollection.isSelected.toBoolOrNull(), isTrue);
    await app.goTo('/expiry');
    await app.settle();
    final by = tester.getSemantics(find.bySemanticsLabel(RegExp('^EXPIRY\nFirst first'))).getSemanticsData();
    expect((by.flagsCollection.isHeader, by.flagsCollection.isButton), (true, true));
    names.dispose();
    await app.close();
  });
}
