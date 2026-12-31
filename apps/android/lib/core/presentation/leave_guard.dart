// "Leave without saving?" on a pop-up form (src/ui.tsx Modal, 1.46): what was typed is not lost by a tap outside, the
// back button, Escape or dragging the sheet down. Only labelled form fields count; search and scan boxes don't. Save and
// the form's own Cancel close it the usual way, without asking.
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'widgets.dart' show confirmAction;

class LeaveGuard extends StatefulWidget {
  const LeaveGuard({super.key, required this.child});
  final Widget child;

  /// A choice or a switch was changed (what is typed is seen without this)
  static void touched(BuildContext context) => context.findAncestorStateOfType<_LeaveGuardState>()?._touched = true;

  @override
  State<LeaveGuard> createState() => _LeaveGuardState();
}

class _LeaveGuardState extends State<LeaveGuard> {
  /// each field's words when the cursor first came into it
  final _first = <TextEditingController, String>{};
  bool _touched = false, _asking = false;

  @override
  void initState() {
    super.initState();
    FocusManager.instance.addListener(_look);
  }

  @override
  void dispose() {
    FocusManager.instance.removeListener(_look);
    super.dispose();
  }

  void _look() {
    final at = FocusManager.instance.primaryFocus?.context;
    if (at == null || !mounted) return;
    final field = at.findAncestorWidgetOfExactType<EditableText>(), box = at.findAncestorWidgetOfExactType<TextField>();
    if (field == null || box == null || at.findAncestorStateOfType<_LeaveGuardState>() != this) return;
    if (box.decoration?.labelText == null && box.decoration?.label == null) return;
    _first.putIfAbsent(field.controller, () => field.controller.text);
  }

  bool get _changed {
    if (_touched) return true;
    // only the fields still on the form: one that was taken off it is gone with its words
    var changed = false;
    void walk(Element e) {
      final w = e.widget;
      if (changed) return;
      if (w is EditableText && _first.containsKey(w.controller) && _first[w.controller] != w.controller.text) changed = true;
      e.visitChildren(walk);
    }

    (context as Element).visitChildren(walk);
    return changed;
  }

  Future<void> _close(Object? result) async {
    if (_asking) return;
    if (_changed) {
      _asking = true;
      final leave = await confirmAction(context, 'Leave without saving?', 'What you typed here is not saved yet.', 'Leave without saving', no: 'Keep editing', danger: true);
      _asking = false;
      if (!leave) return;
    }
    if (mounted) Navigator.of(context).pop(result);
  }

  @override
  Widget build(BuildContext context) => PopScope<Object?>(
        canPop: false,
        onPopInvokedWithResult: (done, result) {
          if (!done) unawaited(_close(result));
        },
        child: widget.child,
      );
}
