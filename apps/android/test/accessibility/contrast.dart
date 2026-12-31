import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

double _light(int c) {
  double f(int v) => v / 255 <= .03928 ? v / 255 / 12.92 : math.pow((v / 255 + .055) / 1.055, 2.4).toDouble();
  return .2126 * f(c >> 16 & 255) + .7152 * f(c >> 8 & 255) + .0722 * f(c & 255);
}

double ratio(int a, int b) {
  final x = _light(a), y = _light(b);
  return (math.max(x, y) + .05) / (math.min(x, y) + .05);
}

bool _near(int a, int b) => (a >> 16 & 255) - (b >> 16 & 255) < 24 && (b >> 16 & 255) - (a >> 16 & 255) < 24 && (a >> 8 & 255) - (b >> 8 & 255) < 24 && (b >> 8 & 255) - (a >> 8 & 255) < 24 && (a & 255) - (b & 255) < 24 && (b & 255) - (a & 255) < 24;

bool _holds(RenderObject outer, RenderObject inner) {
  for (RenderObject? x = inner; x != null; x = x.parent) {
    if (x == outer) return true;
  }
  return false;
}

/// Every text on screen against what is really painted behind it (WCAG AA: 4.5, or 3 for large text). The text's own
/// colour is used, not the smoothed edges of its letters, which Flutter's own check measures on a small picture.
/// Switched-off buttons and fields are left out, as WCAG does.
Future<List<String>> lowContrast(WidgetTester tester) async {
  final view = tester.binding.renderViews.single;
  final layer = view.debugLayer! as OffsetLayer;
  late ByteData px;
  late int w, h;
  await tester.binding.runAsync(() async {
    final img = await layer.toImage(view.paintBounds, pixelRatio: 1 / tester.view.devicePixelRatio);
    (w, h) = (img.width, img.height);
    px = (await img.toByteData(format: ui.ImageByteFormat.rawRgba))!;
    img.dispose();
  });
  final screen = Offset.zero & Size(w.toDouble(), h.toDouble()), bad = <String>{};
  for (final e in find.byType(RichText).evaluate()) {
    final r = e.renderObject;
    if (r is! RenderParagraph || !r.attached || !r.hasSize || r.size.isEmpty) continue;
    var seen = MatrixUtils.transformRect(r.getTransformTo(view.child), Offset.zero & r.size).intersect(screen);
    for (RenderObject child = r, p = r.parent ?? r; p != child && p != view; child = p, p = p.parent ?? p) {
      final clip = p.describeApproximatePaintClip(child);
      if (clip != null) seen = seen.intersect(MatrixUtils.transformRect(p.getTransformTo(view.child), clip));
    }
    if (seen.width < 4 || seen.height < 6) continue;
    // under a floating button: what is painted there is the button
    final hit = HitTestResult();
    tester.binding.hitTestInView(hit, seen.center, view.flutterView.viewId);
    final top = hit.path.map((x) => x.target).whereType<RenderBox>().firstOrNull;
    if (top != null && !_holds(top, r) && !_holds(r, top)) continue;
    var off = false, see = 1.0;
    e.visitAncestorElements((a) {
      switch (a.widget) {
        case ButtonStyleButton(:final enabled) when !enabled:
        case InputDecorator(:final decoration) when !decoration.enabled:
        case ListTile(:final enabled) when !enabled:
        case RawChip(:final isEnabled) when !isEnabled:
          off = true;
        case Opacity(:final opacity):
          see *= opacity;
        case _:
      }
      return !off;
    });
    if (off) continue;
    final count = <int, int>{};
    for (var y = seen.top.ceil(); y < seen.bottom.floor(); y++) {
      for (var x = seen.left.ceil(); x < seen.right.floor(); x++) {
        final at = (y * w + x) * 4;
        final c = px.getUint8(at) << 16 | px.getUint8(at + 1) << 8 | px.getUint8(at + 2);
        count[c] = (count[c] ?? 0) + 1;
      }
    }
    if (count.isEmpty) continue;
    final all = count.values.fold(0, (a, b) => a + b);
    void look(InlineSpan span, TextStyle from) {
      if (span is! TextSpan) return;
      final st = from.merge(span.style), c = st.color;
      final words = (span.text ?? '').trim();
      if (words.isNotEmpty && c != null && !(st.fontFamily ?? '').contains('Icons')) {
        final a = c.a * see, v = c.toARGB32() & 0xFFFFFF;
        // the letters themselves don't count as what is behind them (on a shaded bar every other pixel differs), unless
        // nearly everything there has their colour: then they can't be seen
        final own = count.entries.where((x) => _near(x.key, v)).fold(0, (n, x) => n + x.value);
        final rest = own > all * .7 || a < 1 ? count.entries : count.entries.where((x) => !_near(x.key, v));
        final behind = rest.reduce((x, y) => y.value > x.value ? y : x).key;
        int mixed(int s) => ((v >> s & 255) * a + (behind >> s & 255) * (1 - a)).round() << s;
        final got = ratio(mixed(16) | mixed(8) | mixed(0), behind), size = r.textScaler.scale(st.fontSize ?? 14);
        final large = size >= 24 || (size >= 18.5 && (st.fontWeight ?? FontWeight.w400).value >= 700);
        if (got < (large ? 3 : 4.5)) {
          bad.add('"${words.length > 30 ? words.substring(0, 30) : words}" ${got.toStringAsFixed(2)}: #${v.toRadixString(16).padLeft(6, '0')}${a < 1 ? ' at ${a.toStringAsFixed(2)}' : ''} on #${behind.toRadixString(16).padLeft(6, '0')}, ${size.round()} px');
        }
      }
      for (final s in span.children ?? const <InlineSpan>[]) {
        look(s, st);
      }
    }

    look(r.text, const TextStyle());
  }
  return bad.toList();
}
