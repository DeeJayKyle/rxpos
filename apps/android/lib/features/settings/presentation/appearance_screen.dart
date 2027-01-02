import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rxpos/core/platform.dart';

import '../../../core/data/device_settings.dart';
import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/layout/layouts.dart';
import '../../../core/network/files.dart';
import '../../../core/presentation/app_shell.dart' show barIcons;
import '../../../core/presentation/screens.dart' show screens;
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/js.dart';
import '../../../core/rules/landing.dart' show barPages, mayAny;
import '../../../core/rules/permissions.dart' show defaultRoles;
import '../../../core/rules/typed_dates.dart' show dateFormats;
import '../../../core/theme/theme_choice.dart';
import '../../../core/theme/meaning.dart' show coloursKey, dashTilesKey;
import '../../../core/theme/themes.dart';
import '../../auth/application/session_controller.dart';
import '../../dashboard/presentation/clean_parts.dart' show DashLayout, showEditWidgets;

/// Where a person's own picture comes from (a test puts its own here).
Future<List<({String name, Uint8List bytes})>> Function()? facePicker;

/// Appearance (src/pages/Appearance.tsx, src/components/ProLookCard.tsx): the colours, text size and dates of this device;
/// under More choices the rest. A person can keep their look for every till; an administrator sets a look for each role,
/// the day's sales target and the closing time.
class AppearanceScreen extends ConsumerStatefulWidget {
  const AppearanceScreen({super.key});
  @override
  ConsumerState<AppearanceScreen> createState() => _AppearanceScreenState();
}

class _AppearanceScreenState extends ConsumerState<AppearanceScreen> {
  // from "Choose the buttons at the bottom" in the menu: straight to them
  final _barPick = GlobalKey(debugLabel: 'bar-pick');
  bool _askBar = false;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_askBar || GoRouter.maybeOf(context)?.state.uri.queryParameters['bar'] == null) return;
    _askBar = true;
    unawaited(Future<void>.delayed(const Duration(milliseconds: 600), () {
      final at = _barPick.currentContext;
      if (at != null && at.mounted) Scrollable.ensureVisible(at, alignment: .4, duration: const Duration(milliseconds: 250));
    }));
  }

  String? _value(String key) => ref.watch(deviceValueProvider(key)).value;
  Future<void> _set(String key, String? v) => ref.read(deviceValueProvider(key).notifier).set(v);

  Widget _card(String title, IconData icon, List<Widget> children) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [Icon(icon, size: 18), const SizedBox(width: 8), Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium))]),
            const SizedBox(height: 8),
            ...children,
          ]),
        ),
      );

  Widget _label(String text) => Padding(padding: const EdgeInsets.only(top: 14, bottom: 6), child: Text(text, style: Theme.of(context).textTheme.labelLarge));
  Widget _note(String text) => Text(text, style: Theme.of(context).textTheme.bodySmall);

  Widget _chips(String key, String value, List<(String, String)> options, ValueChanged<String> onPick, {Map<String, Color> dots = const {}}) => Wrap(spacing: 6, runSpacing: 6, children: [
        for (final (v, l) in options)
          ChoiceChip(
            key: Key('$key-$v'),
            avatar: dots[v] == null || value == v ? null : CircleAvatar(backgroundColor: dots[v], radius: 7),
            label: Text(l),
            selected: value == v,
            onSelected: (_) => onPick(v),
          ),
      ]);

  Widget _switch(String key, String title, bool value, ValueChanged<bool>? onChanged, {String? note, IconData? icon}) => SwitchListTile(
        key: Key(key),
        contentPadding: EdgeInsets.zero,
        secondary: icon == null ? null : Icon(icon),
        title: Text(title),
        subtitle: note == null ? null : Text(note),
        value: value,
        onChanged: onChanged,
      );

  Widget _themes(String key, String label, String value, List<Palette> list, ValueChanged<String> onPick, String none) => SizedBox(
        width: 240,
        child: DropdownButtonFormField<String>(
          key: Key(key),
          isExpanded: true,
          initialValue: list.any((p) => p.id == value) ? value : '',
          decoration: InputDecoration(labelText: label),
          items: [DropdownMenuItem(value: '', child: Text(none)), for (final p in list) DropdownMenuItem(value: p.id, child: Text(p.name, overflow: TextOverflow.ellipsis))],
          onChanged: (v) => onPick(v ?? ''),
        ),
      );

  Widget _time(String key, String label, String value, ValueChanged<String> onPick) => OutlinedButton.icon(
        key: Key(key),
        icon: const Icon(Icons.schedule, size: 18),
        label: Text('$label ${value.isEmpty ? 'not set' : value}'),
        onPressed: () async {
          final p = value.split(':');
          final t = await showTimePicker(context: context, initialTime: TimeOfDay(hour: int.tryParse(p.first) ?? 19, minute: p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0),
              builder: (c, child) => MediaQuery(data: MediaQuery.of(c).copyWith(alwaysUse24HourFormat: true), child: child!));
          if (t != null) onPick('${'${t.hour}'.padLeft(2, '0')}:${'${t.minute}'.padLeft(2, '0')}');
        },
      );

  Future<void> _settings(Map<String, Object?> patch) async {
    await ref.read(recordStoreProvider).update((d) async => d.saveSettings({...await ref.read(recordStoreProvider).settingsRecord(), ...patch}));
    if (mounted) say(context, 'Saved for the whole pharmacy');
  }

  Future<void> _me(Map<String, Object?> me, Map<String, Object?> patch, String done) async {
    await ref.read(recordStoreProvider).update((d) async => d.put('users', {...me, ...patch}));
    if (mounted) say(context, done);
  }

  @override
  Widget build(BuildContext context) {
    final look = ref.watch(lookProvider).value ?? const Look(), ctl = ref.read(lookProvider.notifier);
    final allowed = allowedPalettes(ref.watch(brandingProvider)), light = [for (final p in allowed) if (!p.dark) p];
    final can = ref.watch(permissionsProvider).value ?? const <String>{};
    final raw = ref.watch(settingsProvider).value?.raw ?? const {};
    final zoom = double.tryParse(_value(zoomKey) ?? '') ?? 1;
    final userId = ref.watch(sessionControllerProvider).value?.userId;
    final me = (ref.watch(tableProvider('users')).value ?? const []).where((u) => u['id'] == userId).firstOrNull;
    final sched = look.schedule;
    Future<void> schedule(LookSchedule s) => ctl.change((l) => l.copyWith(schedule: s));
    final colour = look.system && look.theme.startsWith(standardTheme) ? standardTheme : look.system ? 'system' : look.theme.replaceFirst(RegExp(r'-dark$'), '');
    final shown = paletteById(look.theme);

    final main = <Widget>[
      _card('Look', Icons.palette_outlined, [
        _note('The palette button in the top bar has the same colours.'),
        _label('Colours'),
        _chips('colour', colour, [(standardTheme, 'Standard'), for (final p in allowed) if (p.id != 'high-contrast') (p.id, p.name), ('system', 'As this device (light or dark)')], (id) {
          // stays dark where the colours have a dark version; the one named Light is always light
          final dark = !look.system && shown.dark && id != 'mint-teal' && id != standardTheme ? twinOf(id, true) : null;
          id == 'system' ? ctl.followSystem() : ctl.pick(dark ?? id);
        }, dots: {for (final p in allowed) p.id: Color(p.dark ? p.bg : p.primary)}),
        const SizedBox(height: 8),
        _switch('high-contrast', 'High contrast', look.theme == 'high-contrast', (on) => ctl.highContrast(on),
            note: 'Black words on white with strong borders: easiest to read in bright light', icon: Icons.contrast),
      ]),
      _card('Text size', Icons.format_size, [
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final (z, l) in const [(0.9, 'Small'), (1.0, 'Normal'), (1.15, 'Large'), (1.3, 'Extra large')])
            ChoiceChip(
              key: Key('text-size-$l'),
              label: Text('$l ${(z * 100).round()}%'),
              selected: (zoom - z).abs() < .001,
              onSelected: (_) => _set(zoomKey, z == 1 ? null : z.toStringAsFixed(2)),
            ),
        ]),
        const SizedBox(height: 8),
        Text('Text and button size: ${(zoom * 100).round()}%'),
        Slider(key: const Key('zoom'), min: 0.8, max: 1.6, divisions: 16, value: zoom.clamp(0.8, 1.6), label: '${(zoom * 100).round()}%', onChanged: (v) => _set(zoomKey, v.toStringAsFixed(2))),
        if (zoom != 1) TextButton(onPressed: () => _set(zoomKey, null), child: const Text('Back to 100%')),
      ]),
      _card('Dates', Icons.calendar_month_outlined, [
        _note('How dates are typed and shown on this device. An expiry can also be typed as month and year (06/2028 = 30 June 2028).'),
        _label('Date format'),
        _chips('date', _value('dateFormat') ?? 'dmy', dateFormats, (v) => _set('dateFormat', v)),
        const SizedBox(height: 8),
        _switch('friendly-dates', 'Today and Yesterday in lists', _value('friendlyDates') != '0', (on) => _set('friendlyDates', on ? null : '0'),
            note: 'Sales, deliveries, expenses and other lists say Today, Yesterday or Tomorrow instead of the date. Printouts and downloads keep the full date.'),
      ]),
    ];

    final bar = ref.watch(layoutsProvider).value?.bar ?? const <String>[];
    void saveBar(List<String> v) => ref.read(layoutsProvider.notifier).setBar(v);
    final rolesLook = rec(raw['lookByRole']), more = <Widget>[
      _card('More looks', Icons.palette_outlined, [
        _switch('compact-tables', 'Compact', _value(compactTablesKey) == '1', (v) => _set(compactTablesKey, v ? '1' : null), note: 'Shorter rows in lists and tables: more on the screen', icon: Icons.table_rows_outlined),
        _label('Corners'),
        _chips('corners', look.crisp ? 'crisp' : 'soft', const [('soft', 'Soft'), ('crisp', 'Crisp')], (v) => ctl.change((l) => l.copyWith(crisp: v == 'crisp'))),
        _label('Accent'),
        _chips('accent', look.accent, [('', "The look's own"), for (final a in accents) (a.$1, a.$2)], (v) => ctl.change((l) => l.copyWith(accent: v)), dots: {for (final a in accents) a.$1: Color(a.$3.$1)}),
        _label('Pages and buttons'),
        _chips('colours', _value(coloursKey) ?? 'meaning', const [('meaning', 'Colour coded'), ('theme', 'Theme colours only')], (v) => _set(coloursKey, v == 'theme' ? v : null)),
        _label('Dashboard tiles'),
        _chips('tiles', _value(dashTilesKey) ?? 'bold', const [('bold', 'Colour (solid colours)'), ('calm', "Calm (the look's own)")], (v) => _set(dashTilesKey, v == 'calm' ? v : null)),
        const SizedBox(height: 8),
        _switch('shapes', 'Shapes beside colours', look.shapes, (v) => ctl.change((l) => l.copyWith(shapes: v)), note: 'A tick, a triangle or a cross beside each status, for colour-blind staff'),
        _switch('dark-hours', 'Dark at set hours', sched.dark, (v) => schedule(sched.copyWith(dark: v))),
        if (sched.dark)
          Wrap(spacing: 8, runSpacing: 8, children: [
            _time('dark-from', 'From', sched.from, (v) => schedule(sched.copyWith(from: v))),
            _time('dark-to', 'To', sched.to, (v) => schedule(sched.copyWith(to: v))),
          ]),
        _switch('time-of-day', 'A look for each time of day', sched.on, (v) => schedule(sched.copyWith(on: v))),
        if (sched.on)
          Wrap(spacing: 8, runSpacing: 10, children: [
            _themes('look-morning', 'Morning', sched.morning, allowed, (v) => schedule(sched.copyWith(morning: v)), "This device's look"),
            _themes('look-afternoon', 'Afternoon', sched.afternoon, allowed, (v) => schedule(sched.copyWith(afternoon: v)), "This device's look"),
            _themes('look-evening', 'Evening', sched.evening, allowed, (v) => schedule(sched.copyWith(evening: v)), "This device's look"),
          ]),
        _switch('daily-look', 'A different look each day', sched.daily, light.length < 2 ? null : (v) => schedule(sched.copyWith(daily: v)), note: light.length < 2 ? 'Needs more than one look allowed' : null),
      ]),
      if (me != null)
        _card('You', Icons.person_outline, [
          _switch('keep-my-look', 'Keep my look', me['look'] != null, (on) {
            _me(me, {'look': on ? keptLook(look.theme) : null},
                on ? 'Your look now follows you to any till' : 'Each till keeps its own look again');
          }, note: 'It follows you to any till you sign in to'),
          Row(children: [
            if ('${me['photo'] ?? ''}'.startsWith('data:')) ...[CircleAvatar(radius: 22, backgroundImage: MemoryImage(dataUrlBytes('${me['photo']}'))), const SizedBox(width: 10)],
            Flexible(
              child: OutlinedButton.icon(
                key: const Key('my-photo'),
                icon: const Icon(Icons.photo_camera_outlined, size: 18),
                label: Text(me['photo'] == null ? 'Add my photo' : 'Change my photo'),
                onPressed: () async {
                  try {
                    final files = await (facePicker ?? () => pickFiles(extensions: const ['jpg', 'jpeg', 'png', 'webp'], multiple: false))();
                    if (files.isEmpty) return;
                    await _me(me, {'photo': facePhoto(files.first.bytes)}, 'Your photo shows beside your name');
                  } catch (_) {
                    if (context.mounted) say(context, 'Could not read that picture', error: true);
                  }
                },
              ),
            ),
            if (me['photo'] != null) TextButton(onPressed: () => _me(me, {'photo': null}, 'Photo removed'), child: const Text('Remove')),
          ]),
        ]),
      if (can.contains('settings.manage'))
        _card('For the whole pharmacy', Icons.storefront_outlined, [
          SizedBox(
            width: 260,
            child: _DoneField(
              fieldKey: const Key('sales-target'),
              label: 'Sales target for a day',
              value: num0(raw['salesTarget']) > 0 ? jsText(num0(raw['salesTarget'])) : '',
              onDone: (v) => _settings({'salesTarget': num.tryParse(v.replaceAll(',', '')) ?? 0}),
            ),
          ),
          const SizedBox(height: 10),
          Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            _time('closing-time', 'Closing time', '${raw['closingTime'] ?? ''}', (v) => _settings({'closingTime': v})),
            if ('${raw['closingTime'] ?? ''}'.isNotEmpty) TextButton(onPressed: () => _settings({'closingTime': ''}), child: const Text('Clear')),
          ]),
          _note('A reminder to close the shift shows 30 minutes before.'),
          _label('A look for each role'),
          _note('For staff who have not kept their own.'),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 10, children: [
            for (final r in defaultRoles)
              _themes('role-look-${r.id}', r.name, '${rolesLook[r.id] ?? ''}', allowed, (v) => _settings({'lookByRole': {...rolesLook, r.id: v}..removeWhere((_, x) => x == '')}), 'No set look'),
          ]),
        ]),
      _card('Screen', Icons.screenshot_monitor, [
        // the four pages of the phone's bottom bar, in the order they are picked (More is always last)
        Text('Phone bottom bar', style: Theme.of(context).textTheme.labelLarge),
        _note('Pick four pages, two on each side of Sell. More is always last. They follow you to every phone you sign in on.'),
        const SizedBox(height: 6),
        Wrap(key: _barPick, spacing: 6, runSpacing: 6, children: [
          for (final c in barPages)
            // only pages this person may open, and that the app has
            if (mayAny(c.$3, can.contains) && screens.any((s) => s.path == c.$1))
              FilterChip(
                key: ValueKey('bar-${c.$1}'),
                avatar: Icon(barIcons[c.$1]!.$1, size: 16),
                label: Text(bar.contains(c.$1) ? '${bar.indexOf(c.$1) + 1}. ${c.$2}' : c.$2),
                selected: bar.contains(c.$1),
                onSelected: (on) => saveBar(on ? [...bar, c.$1].take(4).toList() : ([...bar]..remove(c.$1))),
              ),
          if (bar.isNotEmpty) TextButton(onPressed: () => saveBar(const []), child: const Text('Back to the standard bar')),
        ]),
        if (onAndroid) ...[
          _label('Rotation'),
          _chips('rotation', _value(rotationKey) ?? 'auto', const [('auto', 'Turns with the phone'), ('portrait', 'Stay upright'), ('landscape', 'Stay sideways')], (v) => _set(rotationKey, v)),
        ],
        _label('Side menu colour'),
        _chips('side', _value('sideTone') ?? 'theme', const [('theme', 'As the theme'), ('light', 'Light'), ('dark', 'Dark')], (v) => _set('sideTone', v == 'theme' ? null : v)),
        ListTile(
          key: const Key('edit-widgets-open'),
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.dashboard_customize_outlined),
          title: const Text('Dashboard cards'),
          subtitle: const Text('Choose the cards on the dashboard and their order'),
          trailing: const Icon(Icons.chevron_right),
          onTap: () {
            final money = can.contains('dashboard.sales');
            showEditWidgets(context, DashLayout.parse(ref.read(deviceValueProvider('dash')).value, money: money), (v) => _set('dash', v), money: money);
          },
        ),
      ]),
      _card('Amounts', Icons.payments_outlined, [
        _note("How amounts are shown on the dashboard's figure cards on this device. Receipts, reports and lists always show the whole amount."),
        const SizedBox(height: 8),
        _chips('amounts', _value(amountStyleKey) ?? 'full', amountStyles, (v) => _set(amountStyleKey, v)),
      ]),
    ];

    Widget grid(List<Widget> cards) => LayoutBuilder(builder: (_, c) {
          if (c.maxWidth < 840) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: cards);
          return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final side in [0, 1])
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final (i, w) in cards.indexed) if (i % 2 == side) w])),
          ]);
        });

    return PageFrame(
      title: 'Appearance',
      subtitle: 'On this device only',
      child: SingleChildScrollView(
        key: const Key('appearance'),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          grid(main),
          Theme(
            data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
            child: ExpansionTile(
              key: const Key('more-choices'),
              initiallyExpanded: _askBar,
              leading: const Icon(Icons.tune),
              title: const Text('More choices'),
              subtitle: const Text('Corners, accents, looks by the clock, the bottom bar, amounts'),
              tilePadding: const EdgeInsets.symmetric(horizontal: 12),
              children: [grid(more)],
            ),
          ),
        ]),
      ),
    );
  }
}

/// A person's picture made small (96 pixels, a JPEG) so it travels with their staff record
String facePhoto(Uint8List bytes) => shrinkPhoto(bytes, max: 96, quality: 80);

/// A field saved when it is left or Done is pressed, not at each key.
class _DoneField extends StatefulWidget {
  const _DoneField({required this.fieldKey, required this.label, required this.value, required this.onDone});
  final Key fieldKey;
  final String label, value;
  final ValueChanged<String> onDone;
  @override
  State<_DoneField> createState() => _DoneFieldState();
}

class _DoneFieldState extends State<_DoneField> {
  late final _c = TextEditingController(text: widget.value);
  final _f = FocusNode();
  late String _kept = widget.value;

  @override
  void initState() {
    super.initState();
    _f.addListener(() {
      if (!_f.hasFocus) _done();
    });
  }

  void _done() {
    if (_c.text == _kept) return;
    _kept = _c.text;
    widget.onDone(_c.text);
  }

  @override
  void didUpdateWidget(_DoneField old) {
    super.didUpdateWidget(old);
    if (widget.value != old.value && !_f.hasFocus) _c.text = _kept = widget.value;
  }

  @override
  void dispose() {
    _f.dispose();
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(key: widget.fieldKey, controller: _c, focusNode: _f, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: widget.label), onSubmitted: (_) => _done());
}
