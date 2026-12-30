// A shift's cash count, report and edits (src/shiftreport.ts), and the note left for the next shift (src/shiftnotes.ts).
// A closed shift keeps what happened in it, so its report is made from the record alone and reads the same on any device.
import 'cash_moves.dart' show CashParts;
import 'js.dart';
import 'momo_cashup.dart';

/// Ugandan notes and coins counted at close; the rest is typed as "coins".
const shiftNotes = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];

/// Cash counted from the note counts (and the coins total).
double countedOf(Object? counts) => shiftNotes.fold<double>(0, (a, n) => a + n * num0(rec(counts)['$n'])) + num0(rec(counts)['coins']);

/// The lines of the drawer's cash, as on the open shift and the report. [cash]: a saved summary's `cash` part.
List<(String, double)> cashRows(Rec cash) {
  double n(String k) => num0(cash[k]);
  final all = [
    ('Opening float', n('float')), ('Cash sales', n('sales')), ('Cash refunds and returns', 0 - (n('refunds') + n('returns'))), ('Debts paid in cash', n('debts')),
    ('Paid in', n('paidIn')), ('Paid out', 0 - n('paidOut')), ('Expenses and payments in cash', 0 - n('spent')),
  ];
  return [for (final (i, r) in all.indexed) if (i < 2 || r.$2 != 0) r];
}

/// The drawer's cash as today's app keeps it on the shift.
Rec cashRecord(CashParts c, double float) => {'float': tidy(float), ...c.toRecord()..remove('net'), 'expected': tidy(c.expected(float))};

/// May this person change this shift? Only a closed, counted shift, and only with "Edit closed shifts".
bool canEditShift(Set<String> can, Rec? shift) => truthy(shift?['closedAt']) && !truthy(shift!['rebuilt']) && can.contains('shifts.edit');

typedef ReportRow = (String label, String value, bool big);

/// The report of a closed shift. [showMoney] false (no "See the cash expected in the drawer"): only the sales count and
/// what was counted.
List<ReportRow> shiftReportRows(Rec shift, String Function(num) fmt, {required bool showMoney}) {
  final s = rec(shift['summary']);
  String money(Object? v) => fmt(tidy(num0(v)));
  String whole(Object? v) => v == null ? '0' : '${v is num ? tidy(v) : v}';
  List<ReportRow> momo(bool show) => [for (final (k, v) in momoRows(shift['momo'], fmt, showMoney: show)) (k, v, false)];
  if (!showMoney) {
    return [
      ('Sales', whole(s['count']), false),
      ('Opening float', money(shift['float']), false),
      if (truthy(shift['rebuilt'])) ('Cash count', 'none (rebuilt from sales)', false) else ('Counted cash', money(shift['counted']), true),
      ...momo(false),
    ];
  }
  final off = num0(shift['variance']);
  return [
    ('Sales (${whole(s['count'])})', money(s['total']), false),
    for (final e in rec(s['byMethod']).entries) ('  ${e.key}', money(e.value), false),
    ('On credit', money(s['credit']), false),
    if (num0(s['insured']) > 0) ('Billed to insurers', money(s['insured']), false),
    ('Discounts', money(s['discounts']), false),
    ('Refunds (${truthy(s['refunds']) ? whole(s['refunds']) : 0})', money(s['refundTotal']), false),
    if (s['cash'] is Map) for (final (k, v) in cashRows(rec(s['cash']))) (k, money(v), false) else ('Opening float', money(shift['float']), false),
    ('Expected cash', money(shift['expected']), false),
    if (truthy(shift['rebuilt']))
      ('Cash count', 'none (rebuilt from sales)', false)
    else ...[
      ('Counted cash', money(shift['counted']), false),
      (off == 0 ? 'BALANCED' : off > 0 ? 'OVER' : 'SHORT', money(off.abs()), true),
    ],
    ...momo(true),
  ];
}

/// The edits made to a closed shift, newest last, as lines for the report.
List<String> editLines(Rec shift, String Function(num) fmt, {required bool showMoney}) => [
      for (final e in recs(shift['edits']))
        () {
          final at = '${e['at']}';
          return 'Edited by ${e['by']} on ${(at.length > 16 ? at.substring(0, 16) : at).replaceFirst('T', ' ')}: ${e['reason']}'
              '${showMoney ? ' (count was ${fmt(tidy(num0(e['counted'])))})' : ''}'
              '${e.containsKey('note') && e['note'] != shift['note'] ? ' (note was "${truthy(e['note']) ? e['note'] : ''}")' : ''}';
        }(),
    ];

String _cut(String s, int n) => s.length > n ? s.substring(0, n) : s;

/// A closed shift after an edit of its count and note. The expected cash and the sales stay as saved at the close; what
/// it was before goes into `edits`. [mtn], [airtel]: the mobile money totals as typed (a shift that has them).
Rec editedShift(Rec shift, {required Rec counts, required String note, required String reason, Object? mtn, Object? airtel, required String by, required String at}) {
  if (!truthy(shift['closedAt'])) throw StateError('Only a closed shift can be edited');
  if (reason.trim().isEmpty) throw StateError('Say why the shift is changed');
  final counted = countedOf(counts), old = rec(shift['momo']);
  return {
    ...shift,
    if (truthy(shift['momo']))
      'momo': momoCashup((mtn: num0(rec(old['mtn'])['expected']), airtel: num0(rec(old['airtel'])['expected']), unknown: num0(old['unknown'])), mtn: mtn, airtel: airtel),
    'counts': counts,
    'counted': tidy(counted),
    'variance': tidy(counted - num0(shift['expected'])),
    'note': _cut(note.trim(), 300),
    'edits': [
      ...recs(shift['edits']),
      {'at': at, 'by': by, 'reason': _cut(reason.trim(), 200), 'counted': shift['counted'], 'counts': shift['counts'], 'note': shift['note'], if (truthy(shift['momo'])) 'momo': shift['momo']},
    ],
  };
}

const _keepDays = 3; // an older note is history, not news
String _branch(Rec s) => truthy(s['branchId']) ? '${s['branchId']}' : 'main';

/// A note changed after it was read is news again.
String noteKey(Rec s) => '${s['id']}@${truthy(s['handoverAt']) ? s['handoverAt'] : ''}';

/// The notes this person has yet to read on their open shift [mine], oldest first.
List<({String id, String user, String text, String date})> notesFor(Iterable<Rec> shifts, Rec? mine, {DateTime? now}) {
  if (mine == null || truthy(mine['closedAt'])) return const [];
  final since = (now ?? DateTime.now()).toUtc().subtract(const Duration(days: _keepDays)).toIso8601String(), opened = '${mine['openedAt']}';
  final others = [for (final s in shifts) if (s['id'] != mine['id'] && _branch(s) == _branch(mine)) s];
  // read by me, or by someone who opened a shift here before mine: it reached the next shift, which is who it was for
  final read = {
    ...(mine['readNotes'] as List? ?? const []),
    for (final s in others) if ('${s['openedAt']}'.compareTo(opened) < 0) ...(s['readNotes'] as List? ?? const []),
  };
  String when(Rec s) => '${truthy(s['handoverAt']) ? s['handoverAt'] : truthy(s['closedAt']) ? s['closedAt'] : ''}';
  return [
    for (final s in others)
      if (truthy(s['handover']) && when(s).compareTo(since) >= 0 && when(s).compareTo(opened) <= 0 && !read.contains(noteKey(s)))
        (id: noteKey(s), user: '${s['user']}', text: '${s['handover']}', date: when(s)),
  ]..sort((a, b) => a.date.compareTo(b.date));
}
