// The customer's second screen: the button is there only while a second screen is connected, the sale shows on it as it
// is built, and thanks at the end. Android's side (SecondScreen.kt) is played by the test.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import '../app_on_screen.dart';

void main() {
  tearDown(rootBundle.clear);

  testWidgets('customer display: only with a second screen; the till\'s sale, and thanks at the end', (tester) async {
    final shown = <Map<Object?, Object?>>[];
    var hidden = 0;
    const channel = MethodChannel('rxpos/second_screen');
    final messenger = tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(channel, (c) async {
      if (c.method == 'show') shown.add(c.arguments as Map<Object?, Object?>);
      if (c.method == 'hide') hidden++;
      return c.method == 'there' ? false : null;
    });
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
    Future<void> plug(bool there) => messenger.handlePlatformMessage(channel.name, const StandardMethodCodec().encodeMethodCall(MethodCall('changed', there)), (_) {});
    final app = AppOnScreen(tester);
    await app.open('/pos', change: (d) async {
      d.put('products', {'id': 'q1', 'name': 'Quilmax 5mg', 'price': 1000, 'cost': 500});
      d.put('batches', {'id': 'q1b', 'productId': 'q1', 'batch': 'QB1', 'expiry': '2031-01-01', 'cost': 500});
      d.put('movements', {'id': 'q1m', 'date': d.now, 'productId': 'q1', 'batchId': 'q1b', 'branchId': 'main', 'qty': 20, 'type': 'Purchase'});
    });
    Future<void> menu() async {
      await tester.tap(find.byKey(const Key('till-options')));
      await app.settle();
    }

    await tester.enterText(find.byWidgetPredicate((w) => w is TextField && '${w.decoration?.hintText}'.startsWith('Search medicine or scan')), 'Quilmax');
    await app.settle();
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await app.settle();
    await menu();
    expect(find.byKey(const Key('till-compact')), findsOneWidget);
    expect(find.byKey(const Key('pos-display')), findsNothing, reason: 'no second screen, no button');
    await tester.tap(find.byKey(const Key('till-compact'))); // any choice closes the menu
    await app.settle();
    await plug(true);
    await app.settle();
    expect(shown, isEmpty, reason: 'nobody asked for it yet');
    await menu();
    await tester.tap(find.byKey(const Key('pos-display')));
    await app.settle();
    expect(((shown.last['lines'] as List).single as Map)['name'], 'Quilmax 5mg');
    expect((shown.last['total'], '${shown.last['test']}'.startsWith('TEST')), ('UGX 1,000', true));
    await tester.tap(find.textContaining('Charge UGX').last);
    await app.settle(30);
    expect(shown.map((m) => m['done']), contains(true), reason: 'thank you after the sale');
    await app.close();
    expect(hidden, 0);
  });
}
