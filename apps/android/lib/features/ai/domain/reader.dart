// The app's side of reading a page by AI (src/ai/client.ts): Gemini through the cloud first, then the cloud's other
// reader. The AI's key lives in the cloud only, and nothing here saves or sells anything: a person checks every line.
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:image/image.dart' as img;

import '../../../core/network/api_failure.dart';
import '../../../core/network/cloud_api.dart';
import '../../../core/network/files.dart' show dataUrlBytes;
import '../../../core/rules/js.dart';

/// The AI can't answer now, but nothing is wrong with the request. A refusal (400, 401, 403) is not one of these.
bool cantAnswer(int? status) => status == null || status == 0 || const [404, 408, 429, 500, 502, 503, 504].contains(status);
/// …and is the same scan worth trying again later? (not when no AI is set up at all)
bool laterMayWork(int? status) => status == null || status == 0 || const [408, 429, 500, 502, 504].contains(status);

/// A page that was not read; [later]: it may be read when it is tried again
class NotRead implements Exception {
  const NotRead(this.message, {this.later = false, this.status});
  final String message;
  final bool later;
  final int? status;
  @override
  String toString() => message;
}

/// A refusal without a number (this phone's own guard, or a pass that ended) is a refusal, not "try again later".
int? _statusOf(Object e) => e is ApiFailure ? e.status ?? switch (e.kind) { ApiFailureKind.refused => 403, ApiFailureKind.signInAgain => 401, _ => null } : null;
String _words(Object e) => '$e'.replaceFirst('Exception: ', '');

/// One page, by the first reader that answers. [kind]: 'invoice' or 'prescription' (already cropped to its medicines).
Future<Rec> readPage(CloudApi api, String kind, String image, [String text = '']) async {
  final bool later;
  try {
    return await api.aiScan(kind, image, text);
  } on Exception catch (e) {
    final s = _statusOf(e);
    if (!cantAnswer(s)) throw NotRead(_words(e), status: s);
    later = laterMayWork(s);
  }
  try {
    return await api.aiVision(kind, image, text);
  } on Exception catch (e) {
    final s = _statusOf(e);
    throw NotRead(_words(e), status: s, later: later || (cantAnswer(s) && laterMayWork(s)));
  }
}

/// All pages, one after the other. Each finished page is added to [parts], so a retry never pays for a page twice.
Future<Rec> readScan(CloudApi api, String kind, List<String> pages, {required List<Rec> parts, void Function(int n, int of)? onPage, Map<String, String> texts = const {}}) async {
  for (var i = parts.length; i < pages.length; i++) {
    onPage?.call(i + 1, pages.length);
    parts.add(await readPage(api, kind, pages[i], texts[pages[i]] ?? ''));
  }
  return merged(kind, parts);
}

Rec merged(String kind, List<Rec> parts) => kind == 'invoice'
    ? {'lines': [for (final r in parts) ...recs(r['lines'])]}
    : {'patient': '', 'prescriber': parts.map((r) => '${r['prescriber'] ?? ''}').firstWhere((x) => x.isNotEmpty, orElse: () => ''), 'items': [for (final r in parts) ...recs(r['items'])]};

/// A box in fractions of the picture, kept inside it and never smaller than a tenth of it
typedef Box = ({double x, double y, double w, double h});
Box clampBox(Box b) {
  final w = min(1.0, max(.1, b.w)), h = min(1.0, max(.1, b.h));
  return (x: min(1 - w, max(0.0, b.x)), y: min(1 - h, max(0.0, b.y)), w: w, h: h);
}

/// …as whole pixels of a picture
({int sx, int sy, int sw, int sh}) boxPixels(Box b, int width, int height) {
  final c = clampBox(b);
  int px(double v) => jsRound(v).toInt();
  return (sx: px(c.x * width), sy: px(c.y * height), sw: max(1, px(c.w * width)), sh: max(1, px(c.h * height)));
}

/// The picture the way it is seen: turned as the camera noted, with nothing of what the camera wrote into it
/// (place, time, phone) left behind.
Uint8List uprightJpeg(String dataUrl) {
  final raw = img.decodeImage(dataUrlBytes(dataUrl));
  if (raw == null) throw Exception('That picture could not be opened');
  return img.encodeJpg(img.bakeOrientation(raw)..exif = img.ExifData(), quality: 92);
}

/// The part of an upright picture inside the box, as a new picture made on this phone
String cropPicture(Uint8List upright, Box box) {
  final whole = img.decodeImage(upright);
  if (whole == null) throw Exception('That picture could not be opened');
  final p = boxPixels(box, whole.width, whole.height);
  final part = img.copyCrop(whole, x: p.sx, y: p.sy, width: p.sw, height: p.sh)..exif = img.ExifData();
  return 'data:image/jpeg;base64,${base64Encode(img.encodeJpg(part, quality: 90))}';
}
