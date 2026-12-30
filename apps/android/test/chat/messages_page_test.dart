// Messages & SMS as today (src/pages/Messages.tsx): who may get news and offers. Fictional clients.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/features/people/presentation/messages_screens.dart';

import '../app_on_screen.dart';

void main() {
  tearDown(rootBundle.clear);

  test('offers go to clients who agreed; one never asked only when the sender includes them; one who said no never', () {
    bool may(Object? offers, {bool debt = false, bool unasked = false}) => mayMessage({'offers': offers}, debt: debt, unasked: unasked);
    expect([may('Agreed'), may(null), may(''), may('Does not want them')], [true, false, false, false]);
    expect([may('Agreed', unasked: true), may(null, unasked: true), may('Does not want them', unasked: true)], [true, true, false]);
    expect(may('Does not want them', debt: true), true, reason: 'a note about a debt is not an offer');
  });

  testWidgets('the page counts who is left out and says why', (t) async {
    final app = AppOnScreen(t);
    await app.open('/messages', size: const Size(412, 915), change: (d) {
      for (final (id, offers) in [('x1', 'Agreed'), ('x2', 'Does not want them'), ('x3', null)]) {
        d.put('customers', {'id': id, 'name': 'Sample $id', 'phone': '077000000${id[1]}', 'offers': ?offers});
      }
    });
    int left() => int.parse(t.widget<Text>(find.byKey(const Key('left-out'), skipOffstage: false)).data!.split(' ').first);
    int chosen() => int.parse(t.widget<Text>(find.textContaining('selected. Only clients', skipOffstage: false)).data!.split(' ').first);
    final all = left() + chosen();
    expect(chosen(), 1);
    await Scrollable.ensureVisible(t.element(find.byKey(const Key('unasked'))), alignment: .5); // clear of the menu at the bottom
    await app.settle();
    await t.tap(find.byKey(const Key('unasked')));
    await app.settle();
    expect([left(), chosen()], [1, all - 1]);
    expect(t.takeException(), isNull);
    await app.close();
  });
}
