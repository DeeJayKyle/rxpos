// Pictures of the real screens from the widget tests (the owner looks at them; nothing is compared):
//   RXPOS_SHOTS=<folder> flutter test test/madeup/made_up_sale_test.dart
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

final shotsFolder = Platform.environment['RXPOS_SHOTS'] ?? '';

/// Real letters instead of the test font's boxes (Flutter's own copies of Roboto and the icons).
Future<void> loadShotFonts() async {
  final root = Platform.environment['FLUTTER_ROOT'] ?? File(Platform.resolvedExecutable).parent.parent.parent.parent.parent.parent.parent.path;
  final dir = '$root/bin/cache/artifacts/material_fonts';
  Future<ByteData> read(String f) async => ByteData.sublistView(await File('$dir/$f').readAsBytes());
  await (FontLoader('MaterialIcons')..addFont(read('MaterialIcons-Regular.otf'))).load();
  final roboto = FontLoader('Roboto');
  for (final w in ['Regular', 'Medium', 'Bold', 'Black']) {
    roboto.addFont(read('Roboto-$w.ttf'));
  }
  await roboto.load();
  // the look's own font, and those of the other two directions
  ByteData own(String f) => ByteData.sublistView(File(f).readAsBytesSync());
  final barlow = FontLoader('Barlow Semi Condensed');
  for (final w in ['Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold']) {
    barlow.addFont(Future.value(own('assets/fonts/BarlowSemiCondensed-$w.ttf')));
  }
  await barlow.load();
  await (FontLoader('Figtree')..addFont(Future.value(own('test/fonts/Figtree.ttf')))).load();
  await (FontLoader('Bricolage Grotesque')..addFont(Future.value(own('test/fonts/Bricolage.ttf')))).load();
}

/// Saves what is on the screen as `folder/name.png`, at twice the size.
Future<void> shot(WidgetTester tester, String name) async {
  if (shotsFolder.isEmpty) return;
  final view = tester.binding.renderViews.first;
  await tester.runAsync(() async {
    final image = await (view.debugLayer! as OffsetLayer).toImage(view.paintBounds, pixelRatio: 2);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    await File('$shotsFolder/$name.png').create(recursive: true).then((f) => f.writeAsBytes(png!.buffer.asUint8List()));
    image.dispose();
  });
}
