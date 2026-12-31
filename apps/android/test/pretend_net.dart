// The phone's own report about its connection (NetLink.kt), for tests: Wi-Fi unless a test says otherwise.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void pretendNet([Map<String, Object?> facts = const {'type': 'wifi', 'down': 20000, 'saveData': false}]) =>
    TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger.setMockStreamHandler(
        const EventChannel('rxpos/net'), MockStreamHandler.inline(onListen: (_, events) => events.success(facts)));
