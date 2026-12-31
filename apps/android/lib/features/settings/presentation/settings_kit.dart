// Settings laid out as the owner chose from the "app settings" references (src/components/SettingsKit.jsx, 2026-11-15):
// labelled groups in rounded containers, an icon and one line on every row, › when a row opens a section, a search over
// every setting, quick switches that save at once, and a red Danger zone behind a warning screen and a last question.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/presentation/widgets.dart' show confirmAction;
import '../../auth/application/session_controller.dart' show permissionsProvider;

/// The sections, under three headings: (group, tab or page, name, line, icon). A row starting with / opens that page.
const settingsSections = [
  ('Pharmacy', 'general', 'Pharmacy', 'Name, contacts, tax and markups', Icons.storefront_outlined),
  ('Pharmacy', 'payments', 'Payment methods', 'Cash, mobile money, card and insurance at the till', Icons.credit_card),
  ('Pharmacy', 'receipts', 'Receipts & stock', 'Printing, packs, expiry warnings and reordering', Icons.print_outlined),
  ('Pharmacy', 'messages', 'Messages & recovery', 'Reminder texts, password recovery, client details', Icons.sms_outlined),
  ('Pharmacy', 'alerts', 'Alerts & storage', 'Daily summary, report emails, reminders, weather, storage limits', Icons.notifications_outlined),
  ('Pharmacy', '/loyalty', 'Loyalty & vouchers', 'Points clients earn and spend, vouchers', Icons.card_giftcard),
  ('Staff and devices', '/users', 'Users & roles', 'Staff accounts and permissions', Icons.manage_accounts_outlined),
  ('Staff and devices', 'menu', 'Menu', 'Which pages the side menu shows', Icons.view_sidebar_outlined),
  ('Staff and devices', '/appearance', 'Appearance', 'Colours, text size, menus, dates', Icons.palette_outlined),
  ('Staff and devices', '/device', 'This device', 'Sounds, printer, keyboard, updates', Icons.devices_outlined),
  ('Data and online', 'online', 'Online & Mobile Money', 'Cloud sync, Mobile Money and SMS', Icons.cloud_outlined),
  ('Data and online', 'backup', 'Data & backup', 'Backups, spreadsheets and the daily stock sheet', Icons.backup_outlined),
];

/// Every setting the search finds (SETTINGS_INDEX in src/components/SettingsKit.tsx): its name, what it is for and the words
/// people look for, and where it is: a section of Settings, or another page.
const settingsIndex = [
  ('Pharmacy name', 'Shown on receipts', 'general'), ('Phone', 'Pharmacy phone number', 'general'), ('Address', 'Pharmacy address', 'general'), //
  ('NDA licence / registration no.', 'Licence number on receipts', 'general'), ('TIN', 'Tax number', 'general'), ('Currency', 'UGX, KES, \$…', 'general'),
  ('Decimal places', 'Rounding of amounts', 'general'), ('Tax / VAT rate', 'Standard VAT rate; VAT category per medicine', 'general'),
  ('Default retail markup', 'Suggested retail prices', 'general'), ('Default wholesale markup', 'Suggested wholesale prices', 'general'),
  ('Target margin', 'Lower margins are flagged', 'general'), ('Round worked-out prices', 'Round prices up, and typed prices', 'general'),
  ('Non-cash sales go to', 'Bank for mobile money and card sales', 'general'), ('This device works as branch', 'Which branch this device sells for', 'general'),
  ('Pharmacy logo', 'On receipts and the sign-in page', 'general'), ('Payment methods at the POS', 'Cash, mobile money, card, insurance', 'payments'),
  ('Loyalty points', 'Points per shilling, what a point is worth', '/loyalty'), ('Vouchers', 'Issue, cancel, codes and expiry', '/loyalty'),
  ('Receipt printer paper', '80 mm, 58 mm or A4', 'receipts'), ('Receipt style', 'Classic, modern or compact', 'receipts'), ('Brand colour', 'The Brand colour theme', 'receipts'),
  ('Print the receipt automatically', 'After each sale', 'receipts'), ('Blind cash-up', 'Count the cash before seeing the total', 'receipts'),
  ('Receipt footer message', 'Text at the bottom of receipts', 'receipts'), ('Add Stock receives medicines with packs in', 'Packs or single units', 'receipts'),
  ('Retail till sells in', 'Units or packs', 'receipts'), ('Wholesale till sells in', 'Packs or units', 'receipts'), ('Warn about expiry', 'Days before expiry', 'receipts'),
  ('Supplier lead time', 'Reordering', 'receipts'), ('Reorder enough stock for', 'Reordering', 'receipts'), ('Dead stock after no sales for', 'Slow movers', 'receipts'),
  ('Suggest reorder levels', 'Every week from sales', 'receipts'), ('Safety stock', 'Extra days of sales', 'receipts'), ('Staff commission', 'A share of their sales', 'receipts'),
  ('Daily mini stock count', 'How many medicines a day', 'receipts'), ('Most cash a drawer should hold', 'Reminder to move cash to the safe', 'receipts'),
  ('URA EFRIS fiscal receipts', 'Tax receipts, TIN, device number', 'receipts'), ('Refill reminder', 'WhatsApp / SMS text', 'messages'), ('Payment reminder', 'WhatsApp / SMS text', 'messages'),
  ("Administrator's WhatsApp", 'Password recovery', 'messages'), ('Client details at the POS', 'Off, optional or required', 'messages'),
  ('Daily summary for the owner', 'Emailed every evening', 'alerts'), ('Monthly report', 'Emailed on the 1st', 'alerts'), ('Scheduled report emails', 'Reports by email', 'alerts'),
  ('Text me when a medicine runs low', 'SMS for the few that matter', 'alerts'), ('Idle sign-out', 'Sign out after minutes without use, lock', 'alerts'),
  ('Show product promotions after the app is idle', 'Shop window', 'alerts'), ('Hourly time reminder', "With today's to-dos", 'alerts'), ('Daily greeting', 'Health tips to the team', 'alerts'),
  ('Quiet from', 'Quiet hours: no pop-ups at night', 'alerts'), ('Weather location', 'Where the weather comes from', 'alerts'), ('Storage limits', 'Fridge and room temperatures', 'alerts'),
  ('Side menu', 'Which pages the menu shows, for everyone and for each role', 'menu'), ('Online sync', 'Cloud status', 'online'), ('Mobile Money & SMS', 'Payments and messages', 'online'),
  ('Backup', 'Download a copy of the pharmacy', 'backup'), ('Daily stock sheet', 'Google Sheets', 'backup'), ('Your data, as spreadsheets', 'Export medicines, sales, customers to Excel / CSV', 'backup'),
  ('Restore default settings', 'Data & backup', 'backup'), ('Text and button size', 'Zoom, text size', '/appearance'), ('Rotation', 'Upright or sideways', '/appearance'),
  ('Dates', 'Date format', '/appearance'), ('Look', 'Style and colours: RxPos Pro or Clinic; theme, dark mode, high contrast', '/appearance'), ('Amounts', 'Full or short amounts on the dashboard', '/appearance'),
  ('Compact', 'Shorter table rows, a tighter till', '/appearance'), ('High contrast', 'Black on white, easiest to read', '/appearance'), ('Phone bottom bar', 'The four pages at the bottom on a phone', '/appearance'),
  ('Speed', 'Slow connection, how fast pages open', '/device'), ('When RxPOS is in the background', 'Notifications, the count on the app icon', '/device'),
  ('Sync & storage', 'What is saved on this device, history kept, download everything again', '/device'), ('Keyboard shortcuts', 'Shortcuts', '/device'),
  ('Receipt printer', 'Which printer, test print, cash drawer', '/device'), ('Notification sounds', 'Alert and message sounds on or off', '/device'), ('App version', 'Updates', '/device'),
  ('Extras', 'Control Centre, App Library', '/device'),
];

/// A search over every setting: a section of Settings opens in place ([onTab]) or, from another page, with a link
class SettingsSearch extends ConsumerStatefulWidget {
  const SettingsSearch({super.key, this.onTab});
  final ValueChanged<String>? onTab;
  @override
  ConsumerState<SettingsSearch> createState() => _SettingsSearchState();
}

class _SettingsSearchState extends ConsumerState<SettingsSearch> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final can = ref.watch(permissionsProvider).value ?? const <String>{}, words = _text.text.trim().toLowerCase().split(RegExp(r'\s+')).where((w) => w.isNotEmpty);
    bool open(String where) => switch (where) {
          '/appearance' || '/device' => true,
          '/loyalty' => can.contains('vouchers') || can.contains('settings.manage'),
          _ => can.contains('settings.manage'),
        };
    final hits = words.isEmpty ? const <(String, String, String)>[] : settingsIndex.where((x) => open(x.$3) && words.every('${x.$1} ${x.$2}'.toLowerCase().contains)).take(8).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(
        key: const Key('settings-search'),
        controller: _text,
        decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search settings', isDense: true),
        onChanged: (_) => setState(() {}),
      ),
      if (hits.isNotEmpty)
        Card(
          margin: const EdgeInsets.only(top: 6),
          child: Column(children: [
            for (final (label, line, where) in hits)
              ListTile(
                dense: true,
                title: Text(label),
                subtitle: Text(line),
                onTap: () {
                  setState(_text.clear);
                  if (where == '/device') return context.go(Uri(path: where, queryParameters: {'find': label}).toString());
                  if (where.startsWith('/')) return context.go(where);
                  widget.onTab != null ? widget.onTab!(where) : context.go('/settings?tab=$where');
                },
              ),
          ]),
        ),
      if (words.isNotEmpty && hits.isEmpty) Padding(padding: const EdgeInsets.all(8), child: Text('No setting matches "${_text.text.trim()}"', style: Theme.of(context).textTheme.bodySmall)),
    ]);
  }
}

/// One labelled group
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({super.key, required this.label, required this.children, this.danger = false});
  final String label;
  final List<Widget> children;
  final bool danger;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(6, 0, 6, 6), child: Text(label, style: t.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700, color: danger ? t.colorScheme.error : t.colorScheme.onSurfaceVariant))),
        Material(
          color: t.colorScheme.surface,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: danger ? t.colorScheme.error.withValues(alpha: .35) : t.dividerColor)),
          clipBehavior: Clip.antiAlias,
          child: Padding(
            padding: const EdgeInsets.all(4),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final (i, c) in children.indexed) ...[if (i > 0) const Divider(height: 1, indent: 54), c],
            ]),
          ),
        ),
      ]),
    );
  }
}

Widget _icon(BuildContext context, IconData icon, {bool danger = false}) {
  final cs = Theme.of(context).colorScheme;
  return Container(
    width: 34,
    height: 34,
    decoration: BoxDecoration(color: (danger ? cs.error : cs.primary).withValues(alpha: .12), borderRadius: BorderRadius.circular(10)),
    child: Icon(icon, size: 18, color: danger ? cs.error : cs.tertiary),
  );
}

/// The list of settings: search, quick switches, the sections, more pages and the Danger zone
class SettingsList extends StatelessWidget {
  const SettingsList({super.key, required this.tab, required this.onTab, required this.sections, required this.quick, required this.onQuick, required this.danger});
  final String? tab;
  final ValueChanged<String> onTab;
  /// what this person may open, from [settingsSections]
  final List<(String, String, String, String, IconData)> sections;
  /// (name, line, icon, key, on)
  final List<(String, String, IconData, String, bool)> quick;
  final void Function(String key, bool on) onQuick;
  /// (name, line, title, text, confirm, run)
  final List<(String, String, String, String, String, Future<void> Function())> danger;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SettingsSearch(onTab: onTab),
      const SizedBox(height: 14),
      QuickSwitches(quick: quick, onQuick: onQuick),
      for (final g in {for (final s in sections) s.$1})
        SettingsGroup(label: g, children: [
          for (final (_, to, name, line, icon) in sections.where((s) => s.$1 == g))
            ListTile(
              key: ValueKey('settings-$to'),
              selected: tab == to,
              selectedTileColor: t.colorScheme.primary.withValues(alpha: .10),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              contentPadding: const EdgeInsets.symmetric(horizontal: 10),
              leading: _icon(context, icon),
              title: Text(name, style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text(line),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => to.startsWith('/') ? context.go(to) : onTab(to),
            ),
        ]),
      if (danger.isNotEmpty) DangerZone(danger),
    ]);
  }
}

/// Switches that save at once
class QuickSwitches extends StatelessWidget {
  const QuickSwitches({super.key, required this.quick, required this.onQuick, this.label = 'Quick switches'});
  final String label;
  final List<(String, String, IconData, String, bool)> quick;
  final void Function(String key, bool on) onQuick;
  @override
  Widget build(BuildContext context) => SettingsGroup(label: label, children: [
        for (final (name, line, icon, key, on) in quick)
          SwitchListTile(
            key: ValueKey('quick-$key'),
            contentPadding: const EdgeInsets.symmetric(horizontal: 10),
            secondary: _icon(context, icon),
            title: Text(name, style: const TextStyle(fontWeight: FontWeight.w600)),
            subtitle: Text(line),
            value: on,
            onChanged: (v) => onQuick(key, v),
          ),
      ]);
}

/// Actions behind a warning screen and a last question: (name, line, title, text, confirm, run)
class DangerZone extends StatelessWidget {
  const DangerZone(this.actions, {super.key});
  final List<(String, String, String, String, String, Future<void> Function())> actions;
  @override
  Widget build(BuildContext context) => SettingsGroup(label: 'Danger zone', danger: true, children: [
        for (final (name, line, title, text, confirm, run) in actions)
          ListTile(
            key: ValueKey('danger-$name'),
            contentPadding: const EdgeInsets.symmetric(horizontal: 10),
            leading: _icon(context, Icons.restart_alt, danger: true),
            title: Text(name, style: TextStyle(fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.error)),
            subtitle: Text(line),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              if (await showDangerSheet(context, title: title, text: text, confirm: confirm) != true || !context.mounted) return;
              if (!await confirmAction(context, '$confirm?', 'This can\'t be undone.', confirm)) return;
              await run();
            },
          ),
      ]);
}

/// The warning screen before a Danger zone action: a big warning sign, what will happen, "Yes, …" and Cancel
Future<bool?> showDangerSheet(BuildContext context, {required String title, required String text, required String confirm}) => showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true, // as tall as it needs: large text on a small phone
      builder: (context) {
        final t = Theme.of(context);
        return SafeArea(
          child: SingleChildScrollView(
            key: const Key('danger-sheet'),
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              TweenAnimationBuilder<double>(
                tween: Tween(begin: .6, end: 1),
                duration: const Duration(milliseconds: 420),
                curve: Curves.elasticOut,
                builder: (_, k, c) => Transform.scale(scale: k, child: c),
                child: Center(
                  child: Container(
                    width: 84,
                    height: 84,
                    decoration: BoxDecoration(gradient: const LinearGradient(colors: [Color(0xFFF87171), Color(0xFFB91C1C)], begin: Alignment.topLeft, end: Alignment.bottomRight), borderRadius: BorderRadius.circular(26)),
                    child: const Icon(Icons.warning_amber_rounded, color: Colors.white, size: 48),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Text(title, textAlign: TextAlign.center, style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text(text, textAlign: TextAlign.center, style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
              const SizedBox(height: 16),
              OutlinedButton(
                key: const Key('danger-yes'),
                style: OutlinedButton.styleFrom(foregroundColor: t.colorScheme.error, side: BorderSide(color: t.colorScheme.error, width: 1.5), minimumSize: const Size.fromHeight(46)),
                onPressed: () => Navigator.pop(context, true),
                child: Text('Yes, ${confirm.toLowerCase()}'),
              ),
              const SizedBox(height: 8),
              TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
            ]),
          ),
        );
      },
    );
