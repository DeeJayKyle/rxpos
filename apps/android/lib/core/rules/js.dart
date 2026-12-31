// The few places where JavaScript and Dart count or write numbers differently, so that the rules ported from src/*.ts
// give the same answer here. Records are the cloud's JSON documents, whose fields may be missing or text.
import 'dart:convert';

typedef Rec = Map<String, Object?>;

/// `Number(v) || 0`: missing, text that is no number and NaN count as 0.
double num0(Object? v) {
  final n = jsNumber(v);
  return n.isNaN ? 0 : n;
}

/// `Number(v)`: NaN when it is no number (null counts as 0, as in JavaScript).
double jsNumber(Object? v) => switch (v) {
      null => 0,
      num() => v.toDouble(),
      bool() => v ? 1 : 0,
      String() => v.trim().isEmpty ? 0 : (_plain.hasMatch(v.trim()) ? double.parse(v.trim()) : double.nan),
      _ => double.nan,
    };
final _plain = RegExp(r'^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$');

/// `Math.round`: halves go up, so -2.5 gives -2 (Dart's own round gives -3).
double jsRound(double x) {
  if (!x.isFinite) return x;
  final f = x.floorToDouble();
  return x - f >= 0.5 ? f + 1 : f;
}

/// A whole number without its ".0": what JavaScript writes, in text and in records.
num tidy(num n) => n is double && n.isFinite && n == n.truncateToDouble() && n.abs() < 9007199254740992 ? n.toInt() : n;

/// The number as JavaScript writes it in text: 18, not 18.0.
String jsText(num n) => '${tidy(n)}';

/// A record with every whole number tidied, ready to be saved.
Object? tidyRec(Object? v) => switch (v) {
      num() => tidy(v),
      Map() => <String, Object?>{for (final e in v.entries) '${e.key}': tidyRec(e.value)},
      List() => [for (final x in v) tidyRec(x)],
      _ => v,
    };

/// `!!v`: missing, '', 0 and false count as no.
bool truthy(Object? v) => v != null && v != false && v != '' && !(v is num && (v == 0 || v.isNaN));

/// A list or a record's part, or an empty one when it is missing or something else.
List<Rec> recs(Object? v) => v is List ? [for (final x in v) if (x is Map) x.cast<String, Object?>()] : const [];
Rec rec(Object? v) => v is Map ? v.cast<String, Object?>() : const {};

/// `Number.isInteger(v)`
int? wholeOf(Object? v) => v is int ? v : (v is double && v.isFinite && v == v.truncateToDouble() ? v.toInt() : null);

/// The first [n] characters of a text (`String(v).slice(0, n)`).
String firstOf(Object? v, int n) {
  final t = '${v ?? ''}';
  return t.length > n ? t.substring(0, n) : t;
}

Rec copyRec(Rec r) => (jsonDecode(jsonEncode(r)) as Map).cast<String, Object?>();

/// As JavaScript sorts: equal ones keep their order (Dart's own sort may swap them).
List<T> stableSort<T>(Iterable<T> xs, int Function(T a, T b) by) => [
      for (final (_, x) in xs.indexed.toList()
        ..sort((a, b) {
          final c = by(a.$2, b.$2);
          return c != 0 ? c : a.$1 - b.$1;
        }))
        x,
    ];
