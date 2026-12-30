import 'package:material_ui/material_ui.dart';

import '../rules/dates.dart';
import '../rules/show_date.dart' show formatDate;
import '../rules/typed_dates.dart';

/// A date typed in this device's format (dd/mm/yyyy …), or picked; month/year is enough for an expiry.
class DateCell extends StatefulWidget {
  const DateCell({super.key, required this.label, required this.value, required this.format, this.enabled = true, this.tight = false, this.width = 170, required this.onChanged, this.monthYear = false});
  final String label, value, format;
  final bool monthYear, enabled;
  /// in a table's narrow column: less room around the date and its button
  final bool tight;
  final double width;
  final ValueChanged<String> onChanged;
  @override
  State<DateCell> createState() => _DateCellState();
}

class _DateCellState extends State<DateCell> {
  late final _c = TextEditingController(text: widget.value.isEmpty ? '' : formatDate(widget.value, widget.format));
  bool _bad = false;

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  /// An expiry (monthYear) is read whatever its format: 06/2028, JUN 2028, 30/06/2028, 062028… (parseExpiry)
  String _read(String t) => widget.monthYear ? (parseExpiry(t, widget.format) ?? '') : parseTypedDate(t, widget.format);

  @override
  Widget build(BuildContext context) {
    final iso = _read(_c.text);
    final past = widget.monthYear && iso.isNotEmpty && daysUntil(iso) < 0;
    // how a typed expiry was read, when it was typed another way (JUN 2028 → 30/06/2028)
    final readAs = widget.monthYear && iso.isNotEmpty && _c.text.trim() != formatDate(iso, widget.format) ? 'Read as ${formatDate(iso, widget.format)}' : null;
    return SizedBox(
      width: widget.width,
      child: TextField(
        controller: _c,
        enabled: widget.enabled,
        decoration: InputDecoration(
          labelText: widget.label,
          isDense: true,
          contentPadding: widget.tight ? const EdgeInsets.fromLTRB(8, 14, 0, 14) : null,
          suffixIconConstraints: widget.tight ? const BoxConstraints(maxWidth: 40, minHeight: 40) : null,
          helperMaxLines: 2,
          errorMaxLines: 2,
          hintText: dateFormats.firstWhere((x) => x.$1 == widget.format).$2,
          errorText: _bad ? (widget.monthYear ? 'Try 06/2028 or JUN 2028' : 'Not a date') : past ? 'Already passed' : null,
          helperText: readAs,
          suffixIcon: IconButton(
            tooltip: 'Pick a date',
            icon: const Icon(Icons.calendar_today, size: 16),
            onPressed: !widget.enabled ? null : () async {
              final now = DateTime.now();
              final dd = await showDatePicker(context: context, firstDate: DateTime(2015), lastDate: DateTime(now.year + 15), initialDate: DateTime.tryParse(iso) ?? now);
              if (dd == null) return;
              final v = localDate(dd);
              _c.text = formatDate(v, widget.format);
              setState(() => _bad = false);
              widget.onChanged(v);
            },
          ),
        ),
        onChanged: (v) {
          final p = _read(v);
          setState(() => _bad = v.trim().isNotEmpty && p.isEmpty);
          if (p.isNotEmpty || v.trim().isEmpty) widget.onChanged(p);
        },
      ),
    );
  }
}
