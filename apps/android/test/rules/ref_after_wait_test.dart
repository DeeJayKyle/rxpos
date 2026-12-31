// A provider asks for everything it needs before it waits for anything. After a wait it may have been closed or rebuilt
// (someone signs out, a page closes), and asking then is an error that ends in the person's face on a slow phone. Found
// by the speed run on the emulator with Build 14.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

final _starts = RegExp(r'(?:Provider[\w.]*(?:<[^;{}()]*(?:\([^)]*\))?[^;{}()]*>)?\(\s*\((?:ref|_)(?:, \w+)?\) async\*? ?'
    r'|(?:Future|Stream)<[^{};=]*> \w+\(Ref ref[^)]*\) async\*? ?|(?:Future|FutureOr|Stream)<[^{};=]*> build\([^)]*\) async\*? ?)');

/// Where in [s] a provider uses its ref after its first wait, without looking whether it is still there
Iterable<int> late(String s) sync* {
  for (final m in _starts.allMatches(s)) {
    final i = m.end;
    if (s[i] != '{') continue; // one expression: one wait
    var depth = 0, end = i;
    for (; end < s.length; end++) {
      if (s[end] == '{') depth++;
      if (s[end] == '}' && --depth == 0) break;
    }
    final body = s.substring(i, end), wait = body.indexOf('await ');
    if (wait < 0 || body.contains('ref.mounted')) continue;
    final after = body.indexOf(';', wait);
    if (after > 0 && RegExp(r'\bref\.(watch|read|listen|invalidate)').hasMatch(body.substring(after))) yield '\n'.allMatches(s.substring(0, m.start)).length + 1;
  }
}

void main() {
  test('the check sees the mistake, and passes the right way', () {
    expect(late('final a = FutureProvider<int>((ref) async {\n  final b = await ref.watch(x.future);\n  return b + await ref.watch(y.future);\n});'), [1]);
    expect(late('final a = FutureProvider<int>((ref) async {\n  final (b, c) = await (ref.watch(x.future), ref.watch(y.future)).wait;\n  return b + c;\n});'), isEmpty);
  });

  test('no provider asks for something after it has waited', () {
    final found = [
      for (final f in Directory('lib').listSync(recursive: true).whereType<File>())
        if (f.path.endsWith('.dart') && !f.path.endsWith('.g.dart')) for (final line in late(f.readAsStringSync())) '${f.path}:$line',
    ];
    expect(found, isEmpty);
  });
}
