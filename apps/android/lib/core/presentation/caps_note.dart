// "Caps Lock is on" under a password box while a keyboard's Caps Lock is on (src/password.tsx, 1.44)
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/themes.dart' show TonesOfContext;

class CapsNote extends StatefulWidget {
  const CapsNote({super.key, required this.child});
  final Widget child;
  @override
  State<CapsNote> createState() => _CapsNoteState();
}

class _CapsNoteState extends State<CapsNote> {
  bool _in = false, _caps = false;

  @override
  void initState() {
    super.initState();
    HardwareKeyboard.instance.addHandler(_key);
  }

  @override
  void dispose() {
    HardwareKeyboard.instance.removeHandler(_key);
    super.dispose();
  }

  bool _key(KeyEvent _) {
    _look();
    return false; // only looks: the key goes on to the box
  }

  void _look() {
    final on = HardwareKeyboard.instance.lockModesEnabled.contains(KeyboardLockMode.capsLock);
    if (mounted && on != _caps) setState(() => _caps = on);
  }

  @override
  Widget build(BuildContext context) => Focus(
        canRequestFocus: false,
        skipTraversal: true,
        onFocusChange: (v) {
          _look();
          setState(() => _in = v);
        },
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          widget.child,
          if (_in && _caps)
            Padding(
              padding: const EdgeInsets.only(top: 4, left: 12),
              child: Semantics(liveRegion: true, child: Text('Caps Lock is on', key: const Key('caps-lock'), style: TextStyle(color: context.tones.warn, fontWeight: FontWeight.w600))),
            ),
        ]),
      );
}
