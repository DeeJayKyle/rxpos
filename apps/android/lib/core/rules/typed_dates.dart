// Typing dates (src/dateformat.ts): in the device's format, and an expiry as printed on packs, whatever its format.

/// Typing dates: how this device writes them (This device → Dates), like the React DateInput.
const dateFormats = [('dmy', 'DD/MM/YYYY'), ('mdy', 'MM/DD/YYYY'), ('ymd', 'YYYY-MM-DD')];

/// A typed date in the device's format (or month/year for an expiry: the end of that month) → YYYY-MM-DD; '' when
/// it cannot be read.
String parseTypedDate(String text, String format, {bool monthYear = false}) {
  final t = text.trim();
  if (t.isEmpty) return '';
  final iso = RegExp(r'^(\d{4})-(\d{1,2})-(\d{1,2})$').firstMatch(t);
  int? y, m, d;
  if (iso != null) {
    y = int.parse(iso[1]!);
    m = int.parse(iso[2]!);
    d = int.parse(iso[3]!);
  } else {
    final parts = t.split(RegExp(r'[^0-9]+')).where((x) => x.isNotEmpty).toList();
    if (monthYear && parts.length == 2) {
      // year first (2028/06) in the YYYY-MM-DD format, otherwise month first (06/2028, 6/28)
      final yearFirst = format == 'ymd' && parts[0].length == 4;
      m = int.tryParse(yearFirst ? parts[1] : parts[0]);
      y = int.tryParse(yearFirst ? parts[0] : parts[1]);
      if (y != null && y < 100) y += 2000;
      if (m == null || y == null || m < 1 || m > 12) return '';
      d = DateTime(y, m + 1, 0).day;
    } else if (parts.length == 3) {
      final a = int.tryParse(parts[0]), b = int.tryParse(parts[1]), c = int.tryParse(parts[2]);
      if (a == null || b == null || c == null) return '';
      (y, m, d) = switch (format) { 'mdy' => (c, a, b), 'ymd' => (a, b, c), _ => (c, b, a) };
      if (y < 100) y += 2000;
    } else if (RegExp(r'^\d{6}$|^\d{8}$').hasMatch(t)) {
      // typed without separators: 06112026 / 061126 (YYYYMMDD in the YYYY-MM-DD format), as in React
      if (format == 'ymd') return t.length == 8 ? parseTypedDate('${t.substring(0, 4)}-${t.substring(4, 6)}-${t.substring(6)}', format) : '';
      final a = int.parse(t.substring(0, 2)), b = int.parse(t.substring(2, 4));
      y = int.parse(t.substring(4));
      (m, d) = format == 'mdy' ? (a, b) : (b, a);
      if (y < 100) y += 2000;
    } else {
      return '';
    }
  }
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > DateTime(y, m + 1, 0).day) return '';
  return '$y-${m.toString().padLeft(2, '0')}-${d.toString().padLeft(2, '0')}';
}

// An expiry as printed on packs and invoices, whatever its format (the owner's request, 2026-11-10), as src/dateformat.js
// parseExpiry; both are checked against tests/expiry-cases.json. 06/2028, 6/28, 2028-06, JUN 2028, 30-JUN-2028,
// 30/06/2028 or 06/30/2028, 062028, 300628, 20280630, "EXP: 06/28". Day and month are told apart when one is above 12;
// when both could be either, the device's date format decides. Month and year only: the last day of that month.
const _months = {'JAN': 1, 'FEB': 2, 'MAR': 3, 'APR': 4, 'MAY': 5, 'JUN': 6, 'JUL': 7, 'AUG': 8, 'SEP': 9, 'SEPT': 9, 'OCT': 10, 'NOV': 11, 'DEC': 12};
int? _monthOf(String w) => _months[w] ?? (w.length >= 3 ? _months[w.substring(0, 3)] : null);
int _lastDay(int y, int m) => DateTime(y, m + 1, 0).day;
String? _iso(int y, int m, int d) =>
    y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= _lastDay(y, m) ? '$y-${m.toString().padLeft(2, '0')}-${d.toString().padLeft(2, '0')}' : null;
String? _endOf(int y, int m) => y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? _iso(y, m, _lastDay(y, m)) : null;
int _year4(String y) => y.length <= 2 ? 2000 + int.parse(y) : int.parse(y);
String? _dmyOrMdy(int a, int b, int y, String fmt) =>
    a > 12 && b <= 12 ? _iso(y, b, a) : b > 12 && a <= 12 ? _iso(y, a, b) : fmt == 'mdy' ? _iso(y, a, b) : _iso(y, b, a);

/// An expiry as typed or printed → YYYY-MM-DD; '' for an empty box, null when it can't be read.
String? parseExpiry(String text, String fmt) {
  final s = text.trim().toUpperCase().replaceFirst(RegExp(r'^(EXP(IRY)?(\s*DATE)?|USE\s*BY|BEST\s*BEFORE|BB)\s*[.:-]?\s*'), '').trim();
  if (s.isEmpty) return '';
  final words = s.split(RegExp(r'[^A-Z0-9]+')).where((w) => w.isNotEmpty).toList();
  if (RegExp('[A-Z]').hasMatch(s)) {
    final at = words.indexWhere((w) => RegExp(r'^[A-Z]+$').hasMatch(w) && _monthOf(w) != null);
    if (at < 0) return null;
    final m = _monthOf(words[at])!;
    final nums = [for (var i = 0; i < words.length; i++) if (i != at) words[i]];
    if (nums.isEmpty || nums.length > 2 || nums.any((w) => !RegExp(r'^\d+$').hasMatch(w))) return null;
    if (nums.length == 1) return _endOf(_year4(nums[0]), m);
    final four = nums.indexWhere((w) => w.length == 4);
    final (d, y) = four == 0 ? (nums[1], nums[0]) : (nums[0], nums[1]);
    return _iso(_year4(y), m, int.parse(d));
  }
  final n = words.map(int.parse).toList();
  if (words.length == 3) return words[0].length == 4 ? _iso(n[0], n[1], n[2]) : _dmyOrMdy(n[0], n[1], _year4(words[2]), fmt);
  if (words.length == 2) {
    if (words[0].length == 4) return _endOf(n[0], n[1]);
    if (words[1].length == 4) return _endOf(n[1], n[0]);
    return n[0] <= 12 ? _endOf(_year4(words[1]), n[0]) : n[1] <= 12 ? _endOf(_year4(words[0]), n[1]) : null;
  }
  if (words.length != 1) return null;
  final t = words[0];
  int two(int i) => int.parse(t.substring(i, i + 2));
  int four(int i) => int.parse(t.substring(i, i + 4));
  if (t.length == 8) return (t.startsWith('20') ? _iso(four(0), two(4), two(6)) : null) ?? _dmyOrMdy(two(0), two(2), four(4), fmt);
  if (t.length == 6) {
    return (two(0) >= 1 && two(0) <= 12 && four(2) >= 2000 ? _endOf(four(2), two(0)) : null) ??
        (four(0) >= 2000 && two(4) >= 1 && two(4) <= 12 ? _endOf(four(0), two(4)) : null) ??
        _dmyOrMdy(two(0), two(2), 2000 + two(4), fmt);
  }
  if (t.length == 4) return two(0) >= 1 && two(0) <= 12 ? _endOf(2000 + two(2), two(0)) : null;
  return null;
}
