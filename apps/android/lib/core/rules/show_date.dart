// Dates shown the way the pharmacy writes them (src/showdate.ts, src/dateformat.ts formatDate): this device's date
// format, DD/MM/YYYY at first. Records always keep YYYY-MM-DD, and spreadsheets are given that too.
import 'dates.dart';

/// This device's date format: 'dmy' | 'mdy' | 'ymd' (set as the app builds, from the device setting `dateFormat`)
String dateOrder = 'dmy';

final _iso = RegExp(r'^(\d{4})-(\d{2})-(\d{2})');

/// YYYY-MM-DD as the person reads it ('' when it isn't a date)
String formatDate(String iso, [String order = 'dmy']) {
  final m = _iso.firstMatch(iso);
  if (m == null) return '';
  return switch (order) { 'mdy' => '${m[2]}/${m[3]}/${m[1]}', 'ymd' => '${m[1]}-${m[2]}-${m[3]}', _ => '${m[3]}/${m[2]}/${m[1]}' };
}

/// A plain date or an ISO time in the chosen format
String showDate(Object? v, {String? order}) => v == null ? '' : formatDate(dayOf('$v'), order ?? dateOrder);

/// A date and its time (24-hour HH:MM), where the pharmacy is
String showDateTime(Object? v, {String? order}) {
  final s = '${v ?? ''}';
  // like JavaScript, a plain day is midnight UTC here
  final d = DateTime.tryParse(RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(s) ? '${s}T00:00:00Z' : s)?.toLocal();
  if (d == null) return '';
  String two(int n) => '$n'.padLeft(2, '0');
  return '${formatDate(localDate(d), order ?? dateOrder)} ${two(d.hour)}:${two(d.minute)}';
}

/// Off on Appearance → Dates: lists show the date itself.
bool friendlyDates = true;

/// "Today", "Yesterday" or "Tomorrow" when it is one of them, else ''
String friendlyWord(Object? v, {DateTime? now}) {
  if (!friendlyDates) return '';
  final d = DateTime.tryParse(dayOf('${v ?? ''}')), n = DateTime.tryParse(today(now));
  if (d == null || n == null) return '';
  return switch (DateTime.utc(d.year, d.month, d.day).difference(DateTime.utc(n.year, n.month, n.day)).inDays) { 0 => 'Today', -1 => 'Yesterday', 1 => 'Tomorrow', _ => '' };
}
