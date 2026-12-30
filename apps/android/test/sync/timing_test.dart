// When sync runs (src/sync.ts, src/store.tsx): the waits, and what one device costs the shared cloud.
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/features/sync_status/application/sync_controller.dart';

void main() {
  test('every 30 s with the live connection, 5 s without it, 60 s in the background', () {
    expect(SyncController.nextPull(background: false, live: true), const Duration(seconds: 30));
    expect(SyncController.nextPull(background: false, live: false), const Duration(seconds: 5));
    expect(SyncController.nextPull(background: true, live: true), const Duration(seconds: 60));
    expect(SyncController.nextPull(background: true, live: false), const Duration(seconds: 60));
  });
}
