// A look by the clock (src/prolook.ts): a theme for each time of day, dark at set hours, a different one each day; and the
// look a person or a role starts on.
import '../rules/js.dart';

class LookSchedule {
  const LookSchedule({this.on = false, this.morning = '', this.afternoon = '', this.evening = '', this.dark = false, this.from = '19:00', this.to = '07:00', this.daily = false});
  /// [on] a theme for each time of day; [dark] dark between [from] and [to]; [daily] another allowed light theme each day
  final bool on, dark, daily;
  final String morning, afternoon, evening, from, to;
  bool get active => on || dark || daily;

  LookSchedule copyWith({bool? on, String? morning, String? afternoon, String? evening, bool? dark, String? from, String? to, bool? daily}) => LookSchedule(
      on: on ?? this.on, morning: morning ?? this.morning, afternoon: afternoon ?? this.afternoon, evening: evening ?? this.evening,
      dark: dark ?? this.dark, from: from ?? this.from, to: to ?? this.to, daily: daily ?? this.daily);

  Map<String, Object?> toJson() => {
        'schedule': {'on': on, 'morning': morning, 'afternoon': afternoon, 'evening': evening},
        'darkHours': {'on': dark, 'from': from, 'to': to},
        'themeOfDay': daily,
      };
  static LookSchedule of(Object? v) {
    final j = rec(v), s = rec(j['schedule']), d = rec(j['darkHours']);
    return LookSchedule(on: s['on'] == true, morning: '${s['morning'] ?? ''}', afternoon: '${s['afternoon'] ?? ''}', evening: '${s['evening'] ?? ''}',
        dark: d['on'] == true, from: '${d['from'] ?? '19:00'}', to: '${d['to'] ?? '07:00'}', daily: j['themeOfDay'] == true);
  }
}

/// Morning before 12:00, afternoon before 17:00, then evening
String daypart(DateTime d) => d.hour < 12 ? 'morning' : d.hour < 17 ? 'afternoon' : 'evening';

int _mins(String hhmm) {
  final p = hhmm.split(':');
  return (int.tryParse(p[0]) ?? 0) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
}

/// Whether [d] falls between two clock times (an evening-to-morning span runs over midnight)
bool inHours(DateTime d, String from, String to) {
  final n = d.hour * 60 + d.minute, a = _mins(from), b = _mins(to);
  if (a == b) return false;
  return a < b ? n >= a && n < b : n >= a || n < b;
}

/// The theme the schedule asks for now ('' when nothing does): the time of day's, else the look of the day
String scheduledTheme(LookSchedule s, DateTime now, List<String> allowedLight) {
  if (s.on) {
    final t = switch (daypart(now)) { 'morning' => s.morning, 'afternoon' => s.afternoon, _ => s.evening };
    if (t.isNotEmpty) return t;
  }
  if (!s.daily || allowedLight.isEmpty) return '';
  final day = DateTime.utc(now.year, now.month, now.day).difference(DateTime.utc(now.year).subtract(const Duration(days: 1))).inDays;
  return allowedLight[day % allowedLight.length];
}

/// The look a person starts on when they sign in: their own saved look, else their role's, else '' (the device's).
/// [mine]: this app's own name for it, for a look today's app doesn't have.
String lookForUser(Map<String, Object?>? user, Object? lookByRole, {bool mine = false}) {
  final own = rec(user?['look']);
  return firstText([if (mine) own['standard'] == true ? (own['theme'] == 'navy-teal' ? 'standard-dark' : 'standard') : '', own['theme'], rec(lookByRole)['${user?['role'] ?? ''}'.split('+').first.toLowerCase()]]);
}

/// How a look is kept on a person's record. Today's app doesn't know this app's own look, so it gets its nearest: Light or Dark.
Map<String, Object?> keptLook(String theme) => switch (theme) {
      'standard' => {'theme': 'mint-teal', 'standard': true},
      'standard-dark' => {'theme': 'navy-teal', 'standard': true},
      _ => {'theme': theme},
    };

String firstText(List<Object?> l) => l.map((x) => '${x ?? ''}').firstWhere((x) => x.isNotEmpty, orElse: () => '');
