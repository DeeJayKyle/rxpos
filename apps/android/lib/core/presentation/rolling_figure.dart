// The figures of the figure cards count up to their value the first time a page shows them after the app is opened
// (src/ui.tsx CountUp). After that they stand still. The last frame is always the exact text; off with reduced motion.
import 'package:material_ui/material_ui.dart';

/// true once the first figures have counted up (once for each time the app is opened)
bool rolledOnce = false;

final _number = RegExp(r'-?[\d,]*\.?\d+');

/// [text] with its number at [k] (0 to 1) of the way; times, dates and codes stay as they are.
String figureAt(String text, double k) {
  final m = _number.firstMatch(text)?.group(0);
  final target = m == null ? null : double.tryParse(m.replaceAll(',', ''));
  if (k >= 1 || m == null || target == null || RegExp(r'^-?0\d').hasMatch(m) || RegExp(r'[:/]\d').hasMatch(text)) return text;
  final dot = m.indexOf('.'), dec = dot < 0 ? 0 : m.length - dot - 1;
  var s = (target * k).toStringAsFixed(dec);
  if (m.contains(',')) {
    final parts = s.split('.');
    s = [parts[0].replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (x) => '${x[1]},'), ...parts.skip(1)].join('.');
  }
  return text.replaceFirst(m, s);
}

class RollingFigure extends StatefulWidget {
  const RollingFigure(this.text, {super.key, this.style, this.label});
  final String text;
  final TextStyle? style;

  /// what a screen reader says (the whole amount when [text] is short); never the number on its way
  final String? label;
  @override
  State<RollingFigure> createState() => _RollingFigureState();
}

class _RollingFigureState extends State<RollingFigure> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 700), value: rolledOnce ? 1 : 0);
  bool _begun = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_begun) return;
    _begun = true;
    if (rolledOnce || MediaQuery.disableAnimationsOf(context)) {
      _c.value = 1;
    } else {
      _c.forward().whenComplete(() => rolledOnce = true);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: _c,
        builder: (_, _) => Text(figureAt(widget.text, Curves.easeOutCubic.transform(_c.value)), maxLines: 1, semanticsLabel: widget.label ?? widget.text, style: widget.style),
      );
}
