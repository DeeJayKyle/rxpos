// Barcode scanning with the camera, as src/camscan.tsx: a frame, the torch, a beep and a buzz for each code taken.
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../sound/sounds.dart';
import 'scan_buffer.dart';

const _formats = [
  BarcodeFormat.ean13, BarcodeFormat.ean8, BarcodeFormat.upcA, BarcodeFormat.upcE, BarcodeFormat.code128, BarcodeFormat.code39, //
  BarcodeFormat.code93, BarcodeFormat.itf14, BarcodeFormat.codabar, BarcodeFormat.qrCode, BarcodeFormat.dataMatrix,
];

/// What a page did with a code: [text] is shown under the camera; [close] shuts the camera (the page needs the person).
class Scanned {
  const Scanned(this.text, {this.close = false}) : ok = true;
  const Scanned.no(this.text, {this.close = false}) : ok = false;

  /// No medicine has this code
  Scanned.none(String code) : this.no('No medicine has the barcode $code');
  final String text;
  final bool ok, close;
}

/// Opens the camera and passes every code read to [onCode], one at a time. The camera stays on for the next item unless
/// [once] (then it shuts after the first code that was taken). The same code counts again only after a short pause, so
/// one pack held in front of the camera counts once.
Future<void> scanWithCamera(BuildContext context, {required String title, required Future<Scanned> Function(String code) onCode, bool once = false, String? note}) =>
    Navigator.of(context, rootNavigator: true).push<void>(MaterialPageRoute(builder: (_) => _CameraPage(title: title, onCode: onCode, once: once, note: note)));

class _CameraPage extends ConsumerStatefulWidget {
  const _CameraPage({required this.title, required this.onCode, required this.once, this.note});
  final String title;
  final Future<Scanned> Function(String code) onCode;
  final bool once;
  final String? note;
  @override
  ConsumerState<_CameraPage> createState() => _CameraPageState();
}

class _CameraPageState extends ConsumerState<_CameraPage> {
  static const _again = Duration(milliseconds: 1500);
  final _camera = MobileScannerController(formats: _formats, detectionTimeoutMs: 120);
  final _clock = Stopwatch()..start();
  String _code = '';
  Duration _at = Duration.zero;
  Scanned? _last;
  int _count = 0;
  bool _busy = false;

  @override
  void dispose() {
    _camera.dispose();
    super.dispose();
  }

  Future<void> _read(BarcodeCapture capture) async {
    final code = cleanScan(capture.barcodes.map((b) => b.rawValue).whereType<String>().firstOrNull ?? '');
    if (_busy || code.isEmpty) return;
    final now = _clock.elapsed, held = code == _code && now - _at <= _again;
    _code = code;
    _at = now; // a pack still in front of the camera keeps the pause going
    if (held) return;
    _busy = true;
    Scanned said;
    try {
      said = await widget.onCode(code);
    } catch (e) {
      said = Scanned.no('$e');
    }
    _busy = false;
    _at = _clock.elapsed;
    if (!mounted) return;
    if (said.ok) {
      ref.read(soundsProvider).beep();
      HapticFeedback.mediumImpact();
    }
    if (said.close || (widget.once && said.ok)) {
      if (ModalRoute.of(context)?.isCurrent ?? false) Navigator.pop(context);
      return;
    }
    setState(() {
      _last = said;
      if (said.ok) _count++;
    });
  }

  String _problem(MobileScannerException e) => switch (e.errorCode) {
        MobileScannerErrorCode.permissionDenied =>
          'RxPOS may not use the camera. Allow it in the phone’s Settings, under Apps, RxPOS, Permissions. Then tap Try again.',
        MobileScannerErrorCode.unsupported => 'No camera was found on this device.',
        _ => 'The camera could not be started. Close other apps that use it, then tap Try again.',
      };

  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context), cs = th.colorScheme, last = _last;
    Widget message(List<Widget> children) => ColoredBox(
          color: Colors.black,
          child: Center(child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: children))),
        );
    const onDark = TextStyle(color: Colors.white);
    return Scaffold(
      appBar: AppBar(title: Text(widget.title), actions: [
        ValueListenableBuilder(
          valueListenable: _camera,
          builder: (_, s, _) => !s.isRunning || s.torchState == TorchState.unavailable
              ? const SizedBox.shrink()
              : IconButton(
                  tooltip: s.torchState == TorchState.on ? 'Turn the torch off' : 'Turn the torch on',
                  isSelected: s.torchState == TorchState.on,
                  selectedIcon: const Icon(Icons.flashlight_on),
                  icon: const Icon(Icons.flashlight_off_outlined),
                  onPressed: _camera.toggleTorch,
                ),
        ),
      ]),
      body: Column(children: [
        Expanded(
          child: MobileScanner(
            controller: _camera,
            onDetect: _read,
            tapToFocus: true,
            placeholderBuilder: (_) => message(const [CircularProgressIndicator(), SizedBox(height: 14), Text('Starting the camera…', style: onDark)]),
            errorBuilder: (_, e) => message([
              Text(_problem(e), style: onDark, textAlign: TextAlign.center),
              const SizedBox(height: 14),
              if (e.errorCode != MobileScannerErrorCode.unsupported) FilledButton(onPressed: _camera.start, child: const Text('Try again')),
            ]),
            overlayBuilder: (_, box) => IgnorePointer(
              child: Center(
                child: Container(
                  width: box.maxWidth * .8 < 420 ? box.maxWidth * .8 : 420,
                  height: box.maxHeight * .45 < 240 ? box.maxHeight * .45 : 240,
                  decoration: BoxDecoration(border: Border.all(color: Colors.white, width: 3), borderRadius: BorderRadius.circular(12)),
                ),
              ),
            ),
          ),
        ),
        Material(
          color: cs.surface,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
                Semantics(
                  liveRegion: true,
                  child: last == null
                      ? Text(widget.once ? 'Hold the barcode inside the frame.' : 'Hold each barcode inside the frame. The camera stays on for the next one.')
                      : Row(children: [
                          Icon(last.ok ? Icons.check_circle : Icons.error_outline, color: last.ok ? cs.tertiary : cs.error),
                          const SizedBox(width: 10),
                          Expanded(child: Text(last.text, style: th.textTheme.titleMedium?.copyWith(color: last.ok ? null : cs.error))),
                        ]),
                ),
                if (widget.note != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(widget.note!, style: th.textTheme.bodySmall)),
                const SizedBox(height: 10),
                FilledButton(onPressed: () => Navigator.pop(context), child: Text(_count == 0 ? 'Done' : 'Done ($_count scanned)')),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}
