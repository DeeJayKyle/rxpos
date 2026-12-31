import 'package:flutter/rendering.dart';
import 'package:material_ui/material_ui.dart';

/// One of many tall rows inside a scrolling page: made only while it is on the screen or close to it, and otherwise an
/// empty space of the height it had (or [estimate], before it was ever shown). For rows that can't be the page's own
/// list items, such as the lines of a long delivery inside their card. What people type must be kept outside the row.
///
/// A row on the screen is made whole at once. One that is only coming closer is made in two steps, and all the rows
/// together take one step a frame, the nearest first: making a few rows of boxes in one frame makes the scrolling stutter.
class NearScreen extends StatefulWidget {
  const NearScreen({super.key, required this.builder, required this.estimate, this.keep = false});
  /// [whole] is false for the first of the two steps: the row's first parts only
  final Widget Function(BuildContext context, bool whole) builder;
  final double estimate;

  /// always made: the row being worked on, or a list short enough not to need this
  final bool keep;

  @override
  State<NearScreen> createState() => _NearScreenState();
}

class _NearScreenState extends State<NearScreen> {
  ScrollPosition? _scroll;
  int _made = 0; // 0 an empty space, 1 its first parts, 2 whole

  static final _waiting = <_NearScreenState>{};
  static bool _asked = false;
  double? _height;

  /// where it was when last measured, and how far the page was scrolled then
  double _top = 0, _bottom = 0, _atPixels = double.nan;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final now = Scrollable.maybeOf(context)?.position;
    if (!identical(now, _scroll)) {
      _scroll?.removeListener(_look);
      _scroll = now?..addListener(_look);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
  }

  @override
  void didUpdateWidget(NearScreen old) {
    super.didUpdateWidget(old);
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure()); // rows above may have come or gone
  }

  @override
  void dispose() {
    _scroll?.removeListener(_look);
    _waiting.remove(this);
    super.dispose();
  }

  /// The page moved. A row far away stays far while the page moves by less than a screen: only the others are measured
  /// again, as measuring all the rows of a long delivery for every step of a scroll takes too long.
  void _look() {
    final at = _scroll;
    if (at != null && at.hasViewportDimension && (at.pixels - _atPixels).abs() < at.viewportDimension) {
      final screen = at.viewportDimension;
      if (_top - at.pixels > 5 * screen || _bottom - at.pixels < -4 * screen) return;
    }
    _measure();
  }

  void _measure() {
    if (!mounted) return;
    final box = context.findRenderObject(), at = _scroll;
    if (box is! RenderBox || !box.hasSize || at == null || !at.hasViewportDimension) return;
    final view = RenderAbstractViewport.maybeOf(box);
    if (view == null) return;
    if (_made == 2 || widget.keep) _height = box.size.height;
    final top = view.getOffsetToReveal(box, 0).offset - at.pixels, more = at.viewportDimension;
    _top = top + at.pixels;
    _bottom = _top + box.size.height;
    _atPixels = at.pixels;
    final height = box.size.height;
    if (top >= 2 * more || top + height <= -more) {
      _waiting.remove(this);
      if (_made != 0) setState(() => _made = 0);
    } else if (top < more && top + height > 0) {
      _waiting.remove(this);
      if (_made != 2) setState(() => _made = 2);
    } else if (_made != 2) {
      _waiting.add(this);
      _ask();
    }
  }

  static void _ask() {
    if (_asked) return;
    _asked = true;
    WidgetsBinding.instance
      ..addPostFrameCallback((_) => _step())
      ..ensureVisualUpdate();
  }

  static void _step() {
    _asked = false;
    _NearScreenState? next;
    for (final x in _waiting) {
      if (next == null || x._away < next._away) next = x;
    }
    if (next == null) return;
    next.setState(() => next!._made++);
    if (next._made == 2) _waiting.remove(next);
    if (_waiting.isNotEmpty) _ask();
  }

  /// how far from the middle of the screen
  double get _away {
    final at = _scroll;
    return at == null ? 0 : ((_top + _bottom) / 2 - at.pixels - at.viewportDimension / 2).abs();
  }

  @override
  Widget build(BuildContext context) {
    if (_made == 2 || widget.keep || _scroll == null) return _least(0, widget.builder(context, true));
    final height = _height ?? widget.estimate;
    // the same place in the tree, so what the first step made is kept by the second
    return _made == 0 ? SizedBox(height: height) : _least(height, widget.builder(context, false));
  }

  Widget _least(double height, Widget row) => ConstrainedBox(constraints: BoxConstraints(minHeight: height), child: row);
}
