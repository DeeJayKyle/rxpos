// A box over a prescription photo (src/ai/CropBox.tsx): only what is inside it leaves the phone, so the patient's name,
// phone and ID stay out. Drag the box to move it, its corner to size it; with a keyboard, the arrows move it and Shift
// with the arrows sizes it.

import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:image/image.dart' as img;
import 'package:material_ui/material_ui.dart';

import '../domain/reader.dart';

/// Takes the finger at once: the page under the photo must not scroll while the box is dragged
class _AtOnce extends PanGestureRecognizer {
  @override
  void addAllowedPointer(PointerDownEvent event) {
    super.addAllowedPointer(event);
    resolve(GestureDisposition.accepted);
  }
}

class CropBox extends StatefulWidget {
  const CropBox({super.key, required this.picture, required this.onUse, required this.onCancel});
  /// an upright JPEG (reader.dart uprightJpeg)
  final Uint8List picture;
  final ValueChanged<String> onUse;
  final VoidCallback onCancel;
  @override
  State<CropBox> createState() => _CropBoxState();
}

class _CropBoxState extends State<CropBox> {
  // most prescriptions have the patient at the top: the box starts below that
  Box _box = (x: .05, y: .35, w: .9, h: .5);
  bool _sure = false;
  late final double _shape = switch (img.findDecoderForData(widget.picture)?.startDecode(widget.picture)) {
    final i? when i.width > 0 && i.height > 0 => i.width / i.height,
    _ => 3 / 4,
  };
  final _focus = FocusNode();
  Offset? _from; // where the finger went down, and the box then
  late Box _start = _box;

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  void _set(Box b) => setState(() {
        _sure = false;
        _box = clampBox(b);
      });

  Widget _drag({required bool size, required Size frame, required Widget child, Key? key}) {
    return RawGestureDetector(
      key: key,
      behavior: HitTestBehavior.opaque,
      gestures: {
        _AtOnce: GestureRecognizerFactoryWithHandlers<_AtOnce>(_AtOnce.new, (g) => g
          ..onStart = (d) {
            _from = d.globalPosition;
            _start = _box;
            _focus.requestFocus();
          }
          ..onUpdate = (d) {
            if (_from == null) return;
            final by = d.globalPosition - _from!, dx = by.dx / frame.width, dy = by.dy / frame.height, b = _start;
            _set(size
                ? (x: b.x, y: b.y, w: (b.w + dx).clamp(0, 1 - b.x).toDouble(), h: (b.h + dy).clamp(0, 1 - b.y).toDouble())
                : (x: b.x + dx, y: b.y + dy, w: b.w, h: b.h));
          }),
      },
      child: child,
    );
  }

  KeyEventResult _key(FocusNode _, KeyEvent e) {
    if (e is KeyUpEvent) return KeyEventResult.ignored;
    final d = switch (e.logicalKey) {
      LogicalKeyboardKey.arrowLeft => (-.02, .0),
      LogicalKeyboardKey.arrowRight => (.02, .0),
      LogicalKeyboardKey.arrowUp => (.0, -.02),
      LogicalKeyboardKey.arrowDown => (.0, .02),
      _ => null,
    };
    if (d == null) return KeyEventResult.ignored;
    final b = _box;
    _set(HardwareKeyboard.instance.isShiftPressed
        ? (x: b.x, y: b.y, w: (b.w + d.$1).clamp(0, 1 - b.x).toDouble(), h: (b.h + d.$2).clamp(0, 1 - b.y).toDouble())
        : (x: b.x + d.$1, y: b.y + d.$2, w: b.w, h: b.h));
    return KeyEventResult.handled;
  }

  void _use() {
    try {
      widget.onUse(cropPicture(widget.picture, _box));
    } on Exception catch (e) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'.replaceFirst('Exception: ', ''))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Column(key: const Key('rx-crop'), crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text.rich(TextSpan(children: [
        const TextSpan(text: 'Put the box over the medicines only. ', style: TextStyle(fontWeight: FontWeight.w700)),
        const TextSpan(text: "Leave out the patient's name, phone number and ID: only what is inside the box is sent to be read."),
      ])),
      const SizedBox(height: 12),
      LayoutBuilder(builder: (context, c) {
        // the whole photo in view, with room left at its sides to scroll the page
        final tallest = (MediaQuery.sizeOf(context).height * .62).clamp(220.0, 760.0);
        final w = (c.maxWidth < tallest * _shape ? c.maxWidth : tallest * _shape), frame = Size(w, w / _shape), b = _box;
        final shade = Colors.black.withValues(alpha: .55);
        final at = Rect.fromLTWH(b.x * frame.width, b.y * frame.height, b.w * frame.width, b.h * frame.height);
        return Center(
          child: SizedBox.fromSize(
            size: frame,
            child: Stack(children: [
              Positioned.fill(child: Image.memory(widget.picture, fit: BoxFit.fill, semanticLabel: 'The prescription', gaplessPlayback: true)),
              for (final r in [
                Rect.fromLTRB(0, 0, frame.width, at.top),
                Rect.fromLTRB(0, at.bottom, frame.width, frame.height),
                Rect.fromLTRB(0, at.top, at.left, at.bottom),
                Rect.fromLTRB(at.right, at.top, frame.width, at.bottom),
              ])
                Positioned.fromRect(rect: r, child: IgnorePointer(child: ColoredBox(color: shade))),
              Positioned.fromRect(
                rect: at,
                child: Focus(
                  focusNode: _focus,
                  onKeyEvent: _key,
                  child: Semantics(
                    label: 'The part to read. Drag it over the medicines',
                    child: _drag(
                      key: const Key('crop-box'),
                      size: false,
                      frame: frame,
                      child: DecoratedBox(decoration: BoxDecoration(border: Border.all(color: cs.primary, width: 3))),
                    ),
                  ),
                ),
              ),
              Positioned(
                left: at.right - 48,
                top: at.bottom - 48,
                width: 48,
                height: 48,
                child: Semantics(
                  label: 'Drag to size the box',
                  child: _drag(
                    key: const Key('crop-corner'),
                    size: true,
                    frame: frame,
                    child: Align(
                      alignment: Alignment.bottomRight,
                      child: Container(width: 26, height: 26, decoration: BoxDecoration(color: cs.primary), child: Icon(Icons.open_in_full, size: 16, color: cs.onPrimary)),
                    ),
                  ),
                ),
              ),
            ]),
          ),
        );
      }),
      CheckboxListTile(
        key: const Key('crop-sure'),
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        value: _sure,
        onChanged: (v) => setState(() => _sure = v ?? false),
        title: const Text('No patient name, phone or ID is inside the box'),
      ),
      Wrap(alignment: WrapAlignment.end, spacing: 8, runSpacing: 8, children: [
        TextButton(onPressed: widget.onCancel, child: const Text('Another photo')),
        FilledButton.icon(key: const Key('crop-use'), onPressed: _sure ? _use : null, icon: const Icon(Icons.crop), label: const Text('Read what is in the box')),
      ]),
    ]);
  }
}
