// Colours that mean something (src/styles/meaning.css, src/pagecolour.ts, scripts/tag-buttons.mjs; 1.53, the owner's
// choice): buttons by what they do, pages by their section, figures by their value, payments by their kind. A button's
// kind is read from its words, else its icon, so no page has to say it. Appearance → More looks → Pages and buttons
// turns it off; High contrast keeps its own look.
import 'package:material_ui/material_ui.dart';

import 'themes.dart' show contrast, mix, readable;

/// The device keys: 'theme' for the theme's colours only, 'calm' for the quiet figure cards (else today's standard)
const coloursKey = 'colours', dashTilesKey = 'dashTiles';

enum Act { go, money, view, change, send, file, stop, page, plain }

const _acts = {Act.go: 0xFF1E7E34, Act.money: 0xFF0069D9, Act.view: 0xFF0E7490, Act.change: 0xFFFFC107, Act.send: 0xFF6F42C1, Act.file: 0xFF4338CA, Act.stop: 0xFFC82333};
const _white = 0xFFFFFFFF, darkInk = 0xFF1F2D3D;

/// The colours of today's figure cards
const figBlue = 0xFF0069D9, figGreen = 0xFF1E7E34, figRed = 0xFFC82333, figYellow = 0xFFFFC107, figViolet = 0xFF6F42C1;

/// White words, or dark ones on yellow: always 4.5:1 or better
int inkOn(int fill) => contrast(_white, fill) >= 4.5 ? _white : darkInk;

const _of = {
  'sell': '/pos /pos/wholesale /cashier /deliveries /shifts /proformas /prescriptions /scan /drug-info /quiz /sales',
  'money': '/expenses /expense-categories /banks /bank-tx /loans /debtors /creditors /cash-book /payroll',
  'check': '/expiry /stock-count /controlled /storage /returns',
  'staff': '/users',
  'stock': '/inventory /medicines /quick-edit /stock-card /formulations /add-stock /purchases /reorder /suppliers /kits /shelves /labels /import /branches /transfers',
  'people': '/customers /insurers /loyalty /chat /messages /reminders /notes /calendar',
  'report': '/reports /weekly /audit',
  'set': '/settings /device /appearance /help /sync', // sync: this app's own page
};
final _by = {for (final e in _of.entries) for (final p in e.value.split(' ')) p: e.key};
const _sections = {'home': 0xFF0069D9, 'sell': 0xFF0069D9, 'money': 0xFF1E7E34, 'check': 0xFFC82333, 'staff': 0xFFA15C00, 'stock': 0xFF0E7490,
  'people': 0xFF6F42C1, 'report': 0xFF4338CA, 'set': 0xFF475569};

String sectionOf(String path) => _by[path] ?? 'home';
int sectionColour(String path) => _sections[sectionOf(path)]!;

/// A figure's own colour: below nought is 'bad', and a warning figure at nought is good news
String? figureLevel(String value, {bool warning = false}) {
  if (RegExp(r'^\s*([A-Z]{2,4}\s*)?[-−(]\s*\d').hasMatch(value)) return 'bad';
  if (warning && RegExp(r'^\D*0([.,]0+)?\s*%?$').hasMatch(value)) return 'good';
  return null;
}

/// How they pay, each its own colour (credit is red: it is owed)
int payColour(String type) => switch (type) { 'cash' => figGreen, 'momo' => figYellow, 'bank' => 0xFF4338CA, 'insurance' => 0xFF0E7490, 'credit' => figRed, _ => figBlue };

RegExp _r(String s) => RegExp(s, caseSensitive: false);
// first match wins; the words are what staff read on the button (scripts/tag-buttons.mjs RULES)
final _rules = <(Act, RegExp)>[
  (Act.stop, _r(r'\breset (all|data)\b')),
  (Act.file, _r(r'^(add|new|take|choose|change|upload)\b.*\b(photo|picture|image|logo)\b')),
  (Act.go, _r(r'^(save|add|new|create|use|approve|receive into|start|sign in|continue|put|refill|renew|next customer|keep)\b(?!.*\bpayment\b)')),
  (Act.view, _r(r'^(review|label)')),
  (Act.send, _r(r'^(mark as sent|forward)')),
  (Act.stop, _r(r'\b(delete|remove|void|discard|write off|reject|block|suspend|log ?out|sign out|cancel (the )?(sale|order|count|transfer|proforma)|empty|wipe|disconnect|hang up|end call)\b')),
  (Act.money, _r(r'\b(charge|pay|paid|payment|take payment|cash|deposit|withdraw|repay|settle|refund|voucher)\b')),
  (Act.send, _r(r'\b(send|sms|whatsapp|message|e-?mail|call|remind|share|reply|chat)\b')),
  (Act.file, _r(r'\b(download|export|import|upload|csv|excel|pdf|backup|attach|photo|picture|scan|choose (a )?file|snap)\b')),
  (Act.view, _r(r'\b(print|preview|view|show|see|open|details|receipt|report|history|search|find|look|statement|labels?)\b')),
  (Act.go, _r(r'\b(add|new|save|create|receive|approve|confirm|accept|done|finish|complete|yes|start|register|issue|dispense|hand over|sell|submit|apply|record|ok|use|sign in|continue|turn on|unlock|post|book|join)\b')),
  (Act.change, _r(r'\b(close shift|restore|edit|change|adjust|undo|reopen|return|move|transfer|rename|reset|replace|update|set|count|refresh|retry|try again|pause|hold|convert|reorder|order|turn off|swap|copy|duplicate|check|sync|fix)\b')),
];
final _plain = _r(r'^(cancel|close|back|not now|later|no|dismiss|hide|skip|fewer|more)\b');
final _icons = <IconData, Act>{
  for (final i in const [Icons.delete, Icons.delete_outline, Icons.block, Icons.call_end, Icons.logout]) i: Act.stop,
  for (final i in const [Icons.payments, Icons.payments_outlined, Icons.account_balance_wallet_outlined]) i: Act.money,
  for (final i in const [Icons.send, Icons.send_outlined, Icons.chat_outlined, Icons.call, Icons.call_outlined, Icons.phone, Icons.phone_outlined, Icons.mail_outline, Icons.mail_outlined, Icons.share, Icons.share_outlined]) i: Act.send,
  for (final i in const [Icons.download, Icons.download_outlined, Icons.upload, Icons.upload_file, Icons.photo_camera, Icons.photo_camera_outlined, Icons.attach_file]) i: Act.file,
  for (final i in const [Icons.print, Icons.print_outlined, Icons.search, Icons.open_in_new]) i: Act.view,
  for (final i in const [Icons.add, Icons.check, Icons.save, Icons.save_outlined, Icons.check_circle, Icons.check_circle_outline, Icons.play_circle_outline]) i: Act.go,
  for (final i in const [Icons.edit, Icons.edit_outlined, Icons.refresh, Icons.undo, Icons.restart_alt]) i: Act.change,
};

final _known = <String, Act?>{};

/// What a button does, from its words, else its icon; [main]: a page's or form's main button
Act actOf(String label, {IconData? icon, bool main = false}) {
  final l = label.trim();
  if (_plain.hasMatch(l)) return Act.plain;
  // words with figures in them change all the time: the memory stays small
  if (_known.length > 400) _known.clear();
  final said = _known.putIfAbsent(l, () => _rules.where((r) => r.$2.hasMatch(l)).firstOrNull?.$1);
  return said ?? _icons[icon] ?? (main ? Act.page : Act.plain);
}

/// The words and the icon inside a button's child
(String, IconData?) _read(Widget? w) {
  final words = <String>[];
  IconData? icon;
  void walk(Widget? x) {
    switch (x) {
      case null: break;
      case Text(): words.add(x.data ?? x.textSpan?.toPlainText() ?? '');
      case Icon(): icon ??= x.icon;
      case Flex(): x.children.forEach(walk);
      case Wrap(): x.children.forEach(walk);
      case ProxyWidget(): walk(x.child);
      case SingleChildRenderObjectWidget(): walk(x.child);
      default:
        // Flutter's own row of an icon and a label (FilledButton.icon and OutlinedButton.icon), a private class
        if (x.runtimeType.toString().endsWith('WithIconChild')) {
          final d = x as dynamic;
          // ignore: avoid_dynamic_calls
          walk(d.icon as Widget?);
          // ignore: avoid_dynamic_calls
          walk(d.label as Widget?);
        }
    }
  }

  walk(w);
  return (words.where((s) => s.isNotEmpty).join(' '), icon);
}

/// The coding of this theme: which parts are on, and the colours the tints are mixed with
class Coded extends ThemeExtension<Coded> {
  const Coded({required this.meaning, required this.tiles, required this.surface, required this.text, required this.border, required this.dark});
  /// pages, buttons and payments by what they mean; figure cards in solid colours
  final bool meaning, tiles;
  final int surface, text, border;
  final bool dark;

  int tint(int c, double part) => mix(surface, c, part);
  /// words in a section's or a button's colour, readable on [on]
  int words(int c, double part, [List<int>? on]) => readable(mix(text, c, part), on ?? [surface], dark ? _white : 0xFF000000);

  static Coded? of(BuildContext c) => Theme.of(c).extension<Coded>();
  /// The coding of pages and buttons, when it is on
  static Coded? meant(BuildContext c) {
    final k = of(c);
    return k != null && k.meaning ? k : null;
  }

  @override
  Coded copyWith() => this;
  @override
  Coded lerp(Coded? other, double t) => t < .5 ? this : (other ?? this);
}

/// The page a widget is on (its section's colour). Pop-ups lie outside it, as today.
class SectionScope extends InheritedWidget {
  const SectionScope({super.key, required this.path, required super.child});
  final String path;
  static String? pathOf(BuildContext c) => c.dependOnInheritedWidgetOfExactType<SectionScope>()?.path;
  @override
  bool updateShouldNotify(SectionScope old) => old.path != path;
}

/// Everything under it keeps the theme's own button colours: the sign-in page, and buttons that are a choice, not an act
class PlainButtons extends InheritedWidget {
  const PlainButtons({super.key, required super.child});
  static bool here(BuildContext c) => c.dependOnInheritedWidgetOfExactType<PlainButtons>() != null;
  @override
  bool updateShouldNotify(PlainButtons old) => false;
}

/// How one button is painted, or null for the theme's own look. [context] is the button's own (as in ButtonStyle's builders).
({int fill, int ink, int? edge})? paintOf(BuildContext context, Set<WidgetState> st, {required bool filled}) {
  final k = Coded.meant(context), w = context.widget;
  if (k == null || w is! ButtonStyleButton || st.contains(WidgetState.disabled) || PlainButtons.here(context)) return null;
  // a button given its own colour keeps it
  if (w.style?.backgroundColor != null || w.style?.foregroundColor != null) return null;
  // ignore: invalid_use_of_protected_member
  final solid = filled && w.defaultStyleOf(context).backgroundColor?.resolve(const {}) != Theme.of(context).colorScheme.secondaryContainer;
  final (words, icon) = _read(w.child);
  final act = actOf(words, icon: icon, main: solid);
  if (act == Act.plain) return null;
  final path = act == Act.page ? SectionScope.pathOf(context) : null;
  if (act == Act.page && path == null) return null;
  final c = act == Act.page ? sectionColour(path!) : _acts[act]!;
  if (solid) return (fill: c, ink: inkOn(c), edge: null);
  final touched = st.contains(WidgetState.hovered) || st.contains(WidgetState.pressed);
  final fill = k.tint(c, touched ? .2 : .1);
  return (fill: fill, ink: k.words(act == Act.change ? 0xFF8A5A00 : c, .55, [k.tint(c, .1), k.tint(c, .2)]), edge: mix(k.border, c, .5));
}

/// ButtonStyle.backgroundBuilder for the filled and the outlined buttons; [or] is the look's own (a gradient)
ButtonLayerBuilder codedBackground({required bool filled, required OutlinedBorder shape, ButtonLayerBuilder? or}) => (context, st, child) {
      final p = paintOf(context, st, filled: filled);
      if (p == null) return or?.call(context, st, child) ?? child!;
      return DecoratedBox(decoration: ShapeDecoration(color: Color(p.fill), shape: p.edge == null ? shape.copyWith(side: BorderSide.none) : shape.copyWith(side: BorderSide(color: Color(p.edge!)))), child: child);
    };

/// The solid colour of a main button with these words where colours are by meaning, else null
Color? actColour(BuildContext context, String words) => Coded.meant(context) == null || _acts[actOf(words, main: true)] == null ? null : Color(_acts[actOf(words, main: true)]!);

/// ButtonStyle.foregroundBuilder: the words and the icon in the ink that reads on it
ButtonLayerBuilder codedForeground({required bool filled}) => (context, st, child) {
      final p = paintOf(context, st, filled: filled);
      if (p == null) return child!;
      final ink = Color(p.ink);
      return DefaultTextStyle.merge(style: TextStyle(color: ink), child: IconTheme.merge(data: IconThemeData(color: ink), child: child!));
    };

/// A payment method at the till, in its own colour: tinted, and solid when chosen
class PayChip extends StatelessWidget {
  const PayChip({super.key, required this.name, required this.type, required this.selected, required this.onTap});
  final String name, type;
  final bool selected;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final k = Coded.meant(context), c = payColour(type);
    if (k == null) return ChoiceChip(label: Text(name), selected: selected, onSelected: (_) => onTap());
    return ChoiceChip(
      label: Text(name, style: TextStyle(color: Color(selected ? inkOn(c) : k.words(k.text, 1, [k.tint(c, .1)])))),
      selected: selected,
      onSelected: (_) => onTap(),
      selectedColor: Color(c),
      backgroundColor: Color(k.tint(c, .1)),
      side: BorderSide(color: selected ? Color(c) : Color(mix(k.border, c, .5)), width: selected ? 1.5 : 1),
    );
  }
}
