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

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final now = Scrollable.maybeOf(context)?.position;
    if (!identical(now, _scroll)) {
      _scroll?.removeListener(_look);
      _scroll = now?..addListener(_look);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _look());
  }

  @override
  void didUpdateWidget(NearScreen old) {
    super.didUpdateWidget(old);
    WidgetsBinding.instance.addPostFrameCallback((_) => _look()); // rows above may have come or gone
  }

  @override
  void dispose() {
    _scroll?.removeListener(_look);
    super.dispose();
  }

  void _look() {
    if (!mounted) return;
    final box = context.findRenderObject(), at = _scroll;
    if (box is! RenderBox || !box.hasSize || at == null || !at.hasViewportDimension) return;
    final view = RenderAbstractViewport.maybeOf(box);
    if (view == null) return;
    if (_near || widget.keep) _height = box.size.height;
    final top = view.getOffsetToReveal(box, 0).offset - at.pixels, more = at.viewportDimension;
    final near = top < 2 * more && top + box.size.height > -more;
    if (near != _near) setState(() => _near = near);
  }

  @override
  Widget build(BuildContext context) =>
      _near || widget.keep || _scroll == null ? widget.builder(context) : SizedBox(height: _height ?? widget.estimate);
}
