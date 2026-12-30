// Chat as today (src/pages/Chat.tsx), and what a phone says about new messages. Fictional people.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/notify/os_notifications.dart';
import 'package:rxpos/features/chat/domain/chat.dart' as chat;

import '../app_on_screen.dart';
import '../shots.dart';

class _Notices implements OsNotify {
  final shown = <(int, String, String, String?)>[];
  final taps = StreamController<String>.broadcast();
  @override
  Stream<String> get tapped => taps.stream;
  @override
  Future<String> permission() async => 'granted';
  @override
  Future<String> ask() async => 'granted';
  @override
  Future<void> show(int id, String title, String body, {int? count, String? to}) async => shown.add((id, title, body, to));
  @override
  Future<void> clear() async {}
}

void main() {
  setUpAll(loadShotFonts);
  tearDown(rootBundle.clear);

  Map<String, Object?> msg(String id, DateTime at, {String conv = 'team', String text = '', String from = 'mu-u2', String name = 'Ivan Pretend'}) =>
      {'id': id, 'date': at.toUtc().toIso8601String(), 'fromId': from, 'fromName': name, 'conv': conv, 'channel': 'team', 'text': text.isEmpty ? 'Message $id' : text};

  testWidgets('a long chat on a phone: the newest are drawn, older ones as you read back; the menu; Back goes to the list', (t) async {
    final app = AppOnScreen(t), start = DateTime.now().subtract(const Duration(hours: 60));
    await app.open('/chat', size: const Size(360, 640), change: (d) {
      for (var i = 0; i < 300; i++) {
        d.put('messages', msg('t$i', start.add(Duration(minutes: 10 * i))));
      }
      d.put('chatPins', {'id': 'team:t5', 'conv': 'team', 'msgId': 't5', 'by': 'Ivan Pretend', 'at': d.now});
    });
    expect(find.text('Clients get theirs on WhatsApp or SMS'), findsOneWidget);
    await t.tap(find.byKey(const ValueKey('conv-team')));
    await app.settle();
    expect(t.takeException(), isNull);
    expect(find.text('Message t299'), findsOneWidget);
    expect([find.text('Message t239', skipOffstage: false).evaluate().length, find.text('Message t240', skipOffstage: false).evaluate().length], [0, 1], reason: '60 are drawn');
    expect(find.textContaining('stay on this device'), findsOneWidget, reason: 'made-up data is never sent');
    await shot(t, 'chat-conversation');
    // reading back
    for (var i = 0; i < 8; i++) {
      await t.drag(find.byType(SingleChildScrollView).last, const Offset(0, 1500), warnIfMissed: false);
      await app.settle(2);
    }
    expect(find.text('Message t239', skipOffstage: false), findsOneWidget);
    // the pinned one is far back
    await t.tap(find.textContaining('Pinned · Message t5'));
    await app.settle();
    expect(find.text('Message t5').hitTestable(), findsOneWidget);
    await app.settle(20);
    // holding the words of a message opens its menu
    await t.longPress(find.text('Message t5'));
    await app.settle();
    expect([for (final x in ['Reply', 'Copy', 'Forward', 'Unpin', 'Star', 'Info', 'Delete']) if (find.text(x).evaluate().isEmpty) x], isEmpty);
    expect(find.text('Edit'), findsNothing, reason: "a colleague's message");
    await shot(t, 'chat-menu');
    await t.tap(find.text('Reply'));
    await app.settle();
    await t.enterText(find.byKey(const ValueKey('chat-input')), 'Yes, on the top shelf');
    await app.settle(2);
    await t.tap(find.byTooltip('Send'));
    await app.settle();
    final sent = (await app.live(() => app.store.rows('messages'))).firstWhere((m) => m['text'] == 'Yes, on the top shelf');
    expect([sent['conv'], (sent['replyTo']! as Map)['id'], (sent['replyTo']! as Map)['text']], ['team', 't5', 'Message t5']);
    // the phone's own Back: the list, not the page before
    await t.binding.handlePopRoute();
    await app.settle();
    expect(find.byKey(const ValueKey('conv-team')), findsOneWidget);
    await app.close();
  });

  testWidgets('an edit keeps what changed meanwhile, and never brings a deleted message back', (t) async {
    final app = AppOnScreen(t);
    await app.open('/chat');
    final old = msg('e1', DateTime.now(), text: 'Ordr 5', from: 'mu-u1');
    await app.live(() => app.store.update((d) => d.put('messages', {...old, 'note': 'newer'})));
    await app.live(() => chat.editMessage(app.store, old, 'Order 5'));
    var now = (await app.live(() => app.store.get('messages', 'e1')))!;
    expect([now['text'], now['note'], now['editedAt'] != null], ['Order 5', 'newer', true]);
    await app.live(() => chat.unsend(app.store, old));
    await app.live(() => chat.editMessage(app.store, old, 'Order 6'));
    now = (await app.live(() => app.store.get('messages', 'e1')))!;
    expect([now['text'], now['deleted']], ['', true]);
    await app.close();
  });

  testWidgets('behind another app: who wrote, never what; one notice for a conversation; a tap opens Chat', (t) async {
    final app = AppOnScreen(t), os = _Notices();
    var here = true;
    await app.open('/chat', engage: true, overrides: [osNotifyProvider.overrideWithValue(os), appInForegroundProvider.overrideWithValue(() => here)]);
    final now = DateTime.now().add(const Duration(seconds: 5));
    await app.live(() => app.store.update((d) => d.put('messages', msg('n1', now, text: 'Mrs Sample has malaria'))));
    await app.settle();
    expect(os.shown, isEmpty, reason: 'Chat is on screen');
    here = false;
    await app.live(() => app.store.update((d) => d.put('messages', msg('n2', now.add(const Duration(seconds: 1)), text: 'Mrs Sample has malaria', conv: 'dm:mu-u1:mu-u2'))));
    await app.settle();
    await app.live(() => app.store.update((d) {
      d
        ..put('messages', {...msg('n3', now.add(const Duration(seconds: 2)), text: 'My ulcers again', conv: 'client:mu-c1', from: 'client:mu-c1', name: 'Mrs Sample'), 'channel': 'reply'})
        ..put('messages', {...msg('n4', now.add(const Duration(seconds: 3)), conv: 'dm:mu-u1:mu-u2'), 'text': null, 'call': {'status': 'no answer', 'secs': 0}});
    }));
    await app.settle();
    final said = os.shown.where((n) => n.$2 != 'RxPOS').toList(); // stock alerts have their own notice
    expect([for (final n in said) (n.$2, n.$3, n.$4)], [
      ('Ivan Pretend · Private', 'New message', '/chat'),
      ('Missed call from Ivan Pretend', 'Open RxPOS to call back', '/chat'),
    ]);
    expect({for (final n in said) n.$1}, hasLength(1), reason: 'the newer takes the place of the one before');
    here = true;
    GoRouter.of(t.element(find.byType(Scaffold).first)).go('/inventory');
    await app.settle();
    expect(find.byKey(const ValueKey('conv-team')), findsNothing);
    os.taps.add('/chat');
    await app.settle();
    expect(find.byKey(const ValueKey('conv-team')), findsOneWidget);
    await app.close();
  });
}
