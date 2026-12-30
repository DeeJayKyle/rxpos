// The day's requests to the cloud, by kind.
import 'package:clock/clock.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/network/request_counter.dart';

void main() {
  late AppDatabase db;
  setUp(() => db = AppDatabase(NativeDatabase.memory()));
  tearDown(() => db.close());

  test('counted by kind, kept through a restart, added to by background work, and new each day', () async {
    await withClock(Clock.fixed(DateTime(2026, 12, 30, 14, 5)), () async {
      final a = RequestCounter(db), b = RequestCounter(db); // the app, and its background work
      a..count('/api/sync')..count('/api/sync')..count('/api/snapshot/chunk')..failed('/api/sync', 'No connection');
      b..count('/api/sync')..count('/api/token/refresh');
      await a.flush();
      await b.flush();
      final c = RequestCounter(db);
      final d = await c.watch().first;
      expect(d.counts, {'Sync': 3, 'Download': 1, 'Sign-in': 1});
      expect((d.total, d.slowed, d.problem), (5, false, '14:05 Sync: No connection'));
      for (final x in [a, b, c]) {
        x.dispose();
      }
    });
    await withClock(Clock.fixed(DateTime(2026, 12, 31, 8)), () async {
      final c = RequestCounter(db)..count('/api/files');
      expect((await c.watch().first).counts, {'Files': 1});
      c.dispose();
    });
  });

  test('above 6,000 in a day the phone is slowed', () {
    final c = RequestCounter(db);
    for (var i = 0; i < slowFrom; i++) {
      c.count('/api/sync');
    }
    expect(c.now.slowed, isFalse);
    c.count('/api/sync');
    expect(c.now.slowed, isTrue);
    c.dispose();
  });
}
