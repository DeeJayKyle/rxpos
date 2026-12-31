// Every third page, from number 3 (pages.dart), so the three parts run side by side.
import 'dart:ui' show Size;

import 'pages.dart';

void main() {
  pagesTest('phone', const Size(400, 800), part: 2, parts: 3);
  pagesTest('phone with text at 200%', const Size(400, 800), part: 2, parts: 3, text: 2);
  pagesTest('phone in the dark', const Size(400, 800), part: 2, parts: 3, dark: true);
  pagesTest('tablet', const Size(1280, 800), part: 2, parts: 3);
}
