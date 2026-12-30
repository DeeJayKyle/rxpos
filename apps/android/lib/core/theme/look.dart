// The one shared look of the app: colours (light and dark), fonts, text sizes, spacing, corners, motion, and how a
// medicine and a figure are drawn. Every screen gets it through the theme (buildTheme in themes.dart, `lookOf(context)`),
// so switching [appLook] changes them all. Three directions for the owner to choose from (docs/LOOK.md); a theme
// chosen on This Device changes the colours and keeps the rest.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'themes.dart';

/// How a medicine is drawn on the till and in Medicines: a row with a shelf-edge price label, a rounded tile with a
/// blister strip for its stock, or a block in the colour of its therapeutic area.
enum MedicineStyle { shelf, blister, block }

/// How a page's figures are drawn: separate cards, or one panel with the first figure large and the rest ruled lines.
enum FigureStyle { cards, ledger }

/// The text sizes, large to small.
class TextSizes {
  const TextSizes({this.figure = 28, this.title = 20, this.heading = 16, this.body = 14, this.small = 12});
  final double figure, title, heading, body, small;
}

class AppLook extends ThemeExtension<AppLook> {
  const AppLook(this.id, this.name, {required this.light, required this.dark, required this.tokens, this.font, this.sizes = const TextSizes(),
      required this.medicine, this.figures = FigureStyle.cards, this.label, this.onLabel = const Color(0xFF1C1A00), this.banner = false, this.vivid = false});
  final int id;
  final String name;
  final Palette light, dark;
  final DesignTokens tokens;
  /// the app's own font (null: the phone's); a font chosen on This Device comes first
  final String? font;
  final TextSizes sizes;
  final MedicineStyle medicine;
  final FigureStyle figures;
  /// the shelf-edge label's paper and ink (null: prices are plain text)
  final Color? label;
  final Color onLabel;
  /// the welcome band filled with the brand colour
  final bool banner;
  /// figures as solid blocks of colour
  final bool vivid;

  Palette palette({required bool dark}) => dark ? this.dark : light;

  @override
  AppLook copyWith() => this;
  @override
  AppLook lerp(AppLook? other, double t) => t < .5 ? this : (other ?? this);
}

/// The look the app uses. The owner's answer to "1, 2 or 3?" goes here.
const appLook = lookShelf;

/// The look in force (tests and the comparison pictures put another one here).
final appLookProvider = Provider<AppLook>((ref) => appLook);

/// The look of the screen's theme.
AppLook lookOf(BuildContext context) => Theme.of(context).extension<AppLook>() ?? appLook;

const appLooks = [lookShelf, lookBlister, lookKitenge];

/// 1. Shelf label: a pharmacy shelf. Medicines are rows in a narrow sign-writer's font, each with its price on a yellow
/// shelf-edge label, so more of them fit on a phone and the price is found first.
const lookShelf = AppLook(1, 'Shelf label',
    font: 'Barlow Semi Condensed',
    sizes: TextSizes(figure: 30, title: 22, heading: 17, body: 15, small: 13),
    medicine: MedicineStyle.shelf,
    figures: FigureStyle.ledger,
    label: Color(0xFFFFDC3C),
    banner: true,
    tokens: DesignTokens(radius: 8, controlRadius: 6, chipRadius: 6, gap: 6, cardPadding: 10, headingWeight: FontWeight.w700, motionMs: 140),
    light: Palette('look1', 'Shelf label', false, bg: 0xFFE9EFEA, surface: 0xFFFFFFFF, surface2: 0xFFF3F7F4, border: 0x2610392B, borderStrong: 0x4D10392B, text: 0xFF0E231A,
        muted: 0xFF56695F, primary: 0xFF0B5D45, primary2: 0xFF0B5D45, sidebar: 0xFF0A3B2C, sidebar2: 0xFF0A3B2C, flat: true, duo: Duo(ok: 0xFF0A6B45, warn: 0xFF8F4A00, danger: 0xFFB3201F, info: 0xFF0B5D45, violet: 0xFF0B5D45, pill: 0xFFFFDC3C, pillOn: 0xFF1C1A00, logo2: 0xFFFFDC3C, rowTint: 0, headTint: 9, hues: [0xFF0B5D45])),
    dark: Palette('look1-dark', 'Shelf label', true, bg: 0xFF0B1712, surface: 0xFF14251D, surface2: 0xFF1A2F25, border: 0xFF284036, borderStrong: 0xFF456557, text: 0xFFE8F2EC,
        muted: 0xFF9BB0A5, primary: 0xFF4FC79B, primary2: 0xFF4FC79B, sidebar: 0xFF08110D, sidebar2: 0xFF08110D, flat: true, duo: Duo(ok: 0xFF5FD3A0, warn: 0xFFF2B34A, danger: 0xFFFF8A8A, info: 0xFF4FC79B, violet: 0xFF4FC79B, pill: 0xFFFFDC3C, pillOn: 0xFF1C1A00, logo2: 0xFFFFDC3C, rowTint: 0, headTint: 12, hues: [0xFF4FC79B])));

/// 2. Blister: a strip of tablets. Large rounded tiles with a row of ten pockets that empty as the stock runs down, in
/// foil silver and blue, with a light menu.
const lookBlister = AppLook(2, 'Blister strip',
    font: 'Figtree',
    medicine: MedicineStyle.blister,
    tokens: DesignTokens(radius: 24, controlRadius: 99, chipRadius: 99, gap: 12, cardPadding: 14, tileWidth: 250, tileHeight: 118, headingWeight: FontWeight.w700, headingSpacing: -.3,
        softShadow: Color(0x1F3A5488), motionMs: 260, tintedStats: true),
    light: Palette('look2', 'Blister strip', false, bg: 0xFFE3E9F1, surface: 0xFFFFFFFF, surface2: 0xFFF1F4F9, border: 0x1A24385F, borderStrong: 0x3D24385F, text: 0xFF14213A,
        muted: 0xFF56647C, primary: 0xFF2B54CF, primary2: 0xFF2B54CF, sidebar: 0xFFF6F8FC, sidebar2: 0xFFDDE5F0, flat: true, duo: Duo(ok: 0xFF0A6B45, warn: 0xFF8F4A00, danger: 0xFFB3201F, info: 0xFF2B54CF, violet: 0xFF2B54CF, pill: 0xFF2B54CF, pillOn: 0xFFFFFFFF, logo2: 0xFF2B54CF, rowTint: 0, headTint: 7, hues: [0xFF2B54CF, 0xFF6E86B8])),
    dark: Palette('look2-dark', 'Blister strip', true, bg: 0xFF111827, surface: 0xFF1D2738, surface2: 0xFF253147, border: 0xFF33415A, borderStrong: 0xFF566786, text: 0xFFEAF0FA,
        muted: 0xFFA3B1C9, primary: 0xFF8EABFF, primary2: 0xFF8EABFF, sidebar: 0xFF1D2738, sidebar2: 0xFF151D2C, flat: true, duo: Duo(ok: 0xFF5FD3A0, warn: 0xFFF2B34A, danger: 0xFFFF8A8A, info: 0xFF8EABFF, violet: 0xFF8EABFF, pill: 0xFF8EABFF, pillOn: 0xFF0B1220, logo2: 0xFF8EABFF, rowTint: 0, headTint: 10, hues: [0xFF8EABFF, 0xFF7688AE])));

/// 3. Kitenge: printed cloth. Every medicine is a solid block in the colour of what it treats, square and close
/// together, so the eye goes to a colour before it reads a name.
const lookKitenge = AppLook(3, 'Kitenge',
    font: 'Bricolage Grotesque',
    medicine: MedicineStyle.block,
    banner: true,
    vivid: true,
    tokens: DesignTokens(radius: 4, controlRadius: 4, chipRadius: 4, gap: 4, cardPadding: 12, tileWidth: 200, tileHeight: 104, headingWeight: FontWeight.w800, headingSpacing: -.4, motionMs: 180),
    light: Palette('look3', 'Kitenge', false, bg: 0xFFFFFFFF, surface: 0xFFFFFFFF, surface2: 0xFFF7F1F3, border: 0x2E4A0D22, borderStrong: 0x5C4A0D22, text: 0xFF2A0915,
        muted: 0xFF735760, primary: 0xFFAD1546, primary2: 0xFFAD1546, sidebar: 0xFF3D0A1D, sidebar2: 0xFF3D0A1D, flat: true, duo: Duo(ok: 0xFF0A6B45, warn: 0xFF8F4A00, danger: 0xFFB3201F, info: 0xFFAD1546, violet: 0xFFAD1546, pill: 0xFFF4A300, pillOn: 0xFF2A0915, logo2: 0xFFF4A300, rowTint: 4, headTint: 18, hues: [0xFFAD1546, 0xFF0F766E, 0xFFB45309, 0xFF1D4ED8])),
    dark: Palette('look3-dark', 'Kitenge', true, bg: 0xFF18090F, surface: 0xFF26121A, surface2: 0xFF331A24, border: 0xFF4A2A36, borderStrong: 0xFF7A4B5B, text: 0xFFFBEDF1,
        muted: 0xFFC9A3AF, primary: 0xFFFF82A5, primary2: 0xFFFF82A5, sidebar: 0xFF100509, sidebar2: 0xFF100509, flat: true, duo: Duo(ok: 0xFF5FD3A0, warn: 0xFFF2B34A, danger: 0xFFFF8A8A, info: 0xFFFF82A5, violet: 0xFFFF82A5, pill: 0xFFF4A300, pillOn: 0xFF2A0915, logo2: 0xFFF4A300, rowTint: 8, headTint: 22, hues: [0xFFFF82A5, 0xFF4FC7B8, 0xFFF4A300, 0xFF7FA6FF])));
