// The local day of a moment, worked out from a kept offset (lib/core/rules/dates.dart), is what the system itself says.
//   for z in Africa/Kampala America/New_York Australia/Lord_Howe Pacific/Apia; do TZ=$z flutter test test/rules/local_day_test.dart; done
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/rules/dates.dart';

void main() {
  test('the local day, for moments over 20 years and around every hour the clocks change', () {
    String system(DateTime d) {
      final l = d.toLocal();
      return '${l.year}-${'${l.month}'.padLeft(2, '0')}-${'${l.day}'.padLeft(2, '0')}';
    }

    final dice = Random(3), start = DateTime.utc(2011).millisecondsSinceEpoch;
    for (var i = 0; i < 60000; i++) {
      final d = DateTime.fromMillisecondsSinceEpoch(start + (dice.nextDouble() * 20 * 365 * 864e5).round(), isUtc: i.isEven);
      expect(localDate(d), system(d), reason: d.toUtc().toIso8601String());
    }
    // every half hour of three years
    for (var h = 0; h < 3 * 366 * 48; h++) {
      final d = DateTime.utc(2025).add(Duration(minutes: 30 * h));
      expect(localDate(d), system(d), reason: d.toIso8601String());
    }
    expect(today(), system(DateTime.now()));
    expect(dayOf('2026-11'), '2026-11-01');
    expect(localDate(DateTime.utc(1969, 12, 31, 12)), system(DateTime.utc(1969, 12, 31, 12)));
  });
}
