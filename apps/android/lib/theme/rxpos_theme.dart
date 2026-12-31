// Measures the bento cards, the counter and the window classes share; the colours are in core/theme/themes.dart.
import 'package:material_ui/material_ui.dart';


/// Bento measures
const double kBentoRadius = 18;
const double kBentoRadiusLarge = 20;
const double kBentoGap = 16;
const double kMinTouch = 48; // WCAG / Material minimum touch target
/// The counter layout switches to the wide split screen at this width (Windows, landscape tablets)
const double kWideCounter = 900;
/// Below this width the app is laid out for a phone (bottom bar, the sale as a sheet)
const double kCompactMax = 600;

/// The Material window size classes the layouts switch on: phones, portrait tablets, Windows / landscape tablets.
enum WindowClass { compact, medium, expanded }

/// The window class for a width in logical pixels: < 600 compact, < 900 medium, else expanded.
WindowClass windowClassFor(double width) =>
    width < kCompactMax ? WindowClass.compact : (width < kWideCounter ? WindowClass.medium : WindowClass.expanded);

/// The window class of the current screen (rebuilds only when the size changes).
WindowClass windowClass(BuildContext context) => windowClassFor(MediaQuery.sizeOf(context).width);

/// Figures of equal width: UGX amounts, change, stock counts line up (the app's text theme already uses them; this is
/// for a TextStyle built by hand)
TextStyle tabular(TextStyle? s) => (s ?? const TextStyle()).copyWith(fontFeatures: const [FontFeature.tabularFigures(), FontFeature.liningFigures()]);

/// The tight uppercase micro-label of clinical metadata (batch, expiry): 11 px, 0.06 em
TextStyle microLabel(BuildContext context) => TextStyle(
      fontSize: 11,
      letterSpacing: 11 * 0.06,
      fontWeight: FontWeight.w700,
      color: Theme.of(context).colorScheme.onSurfaceVariant,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
