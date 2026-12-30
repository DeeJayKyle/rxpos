import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../platform.dart';
import 'scan_buffer.dart';

/// Is this page the one in front: no dialog, sheet or other page over it, in any navigator around it?
bool inFront(BuildContext context) {
  BuildContext? at = context;
  while (at != null) {
    final route = ModalRoute.of(at);
    if (route != null && !route.isCurrent) return false;
    // (Navigator.of would answer with the same navigator again when asked from the navigator itself)
    at = at.findAncestorStateOfType<NavigatorState>()?.context;
  }
  return true;
}

bool _typing() {
  final c = FocusManager.instance.primaryFocus?.context;
  // a text field's focus node sits on a Focus inside its EditableText, so look up the tree as well
  return c?.widget is EditableText || c?.findAncestorStateOfType<EditableTextState>() != null;
}

/// A barcode scanner (Bluetooth or USB) types a code and Enter. On a phone or tablet the search box often has no cursor,
/// so its page catches the scan here and passes it to [onScan]. A box being typed in keeps its own keys.
/// While a dialog is open the scan does nothing: its Enter must not press the dialog's button.
class ScanCatcher extends StatefulWidget {
  const ScanCatcher({super.key, required this.onScan, required this.child});
  final FutureOr<void> Function(String code) onScan;
  final Widget child;
  @override
  State<ScanCatcher> createState() => _ScanCatcherState();
}

class _ScanCatcherState extends State<ScanCatcher> {
  // a Bluetooth scanner leaves up to about 50 ms between two keys
  final _burst = ScanBuffer(maxGap: Duration(milliseconds: onAndroid ? 60 : 30));

  @override
  void initState() {
    super.initState();
    // before the focused button gets the key: only here can the Enter of a scan be kept from it
    FocusManager.instance.addEarlyKeyEventHandler(_key);
  }

  @override
  void dispose() {
    FocusManager.instance.removeEarlyKeyEventHandler(_key);
    super.dispose();
  }

  KeyEventResult _key(KeyEvent e) {
    if (e is! KeyDownEvent || !mounted) return KeyEventResult.ignored;
    if (_typing()) {
      _burst.reset();
      return KeyEventResult.ignored;
    }
    final k = e.logicalKey;
    final end = k == LogicalKeyboardKey.enter || k == LogicalKeyboardKey.numpadEnter || k == LogicalKeyboardKey.tab;
    final code = _burst.key(character: e.character, enter: end, at: e.timeStamp);
    if (code == null) return KeyEventResult.ignored;
    if (TickerMode.valuesOf(context).enabled && inFront(context)) unawaited(Future.sync(() => widget.onScan(cleanScan(code))));
    return KeyEventResult.handled;
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
