import 'package:flutter/rendering.dart';
import 'package:material_ui/material_ui.dart';

/// One of many tall rows inside a scrolling page: made only while it is on the screen or close to it, and otherwise an
/// empty space of the height it had (or [estimate], before it was ever shown). For rows that can't be the page's own
/// list items, such as the lines of a long delivery inside their card. What people type must be kept outside the row.
class NearScreen extends StatefulWidget {
  const NearScreen({super.key, required this.builder, required this.estimate, this.keep = false});
  final WidgetBuilder builder;
  final double estimate;

  /// always made: the row being worked on, or a list short enough not to need this
  final bool keep;

  @override
  State<NearScreen> createState() => _NearScreenState();
}

class _NearScreenState extends State<NearScreen> {
  ScrollPosition? _scroll;
  bool _near = false;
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
    if (_near || widget.keep) _height = box.size.height;
    final top = view.getOffsetToReveal(box, 0).offset - at.pixels, more = at.viewportDimension;
    _top = top + at.pixels;
    _bottom = _top + box.size.height;
    _atPixels = at.pixels;
    final near = top < 2 * more && top + box.size.height > -more;
    if (near != _near) setState(() => _near = near);
  }

  // its picture is kept while the page scrolls (RepaintBoundary) instead of being painted again for every step
  @override
  Widget build(BuildContext context) =>
      _near || widget.keep || _scroll == null ? RepaintBoundary(child: widget.builder(context)) : SizedBox(height: _height ?? widget.estimate);
}
