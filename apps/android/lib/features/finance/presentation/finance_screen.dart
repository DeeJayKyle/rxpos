// The money pages (src/pages/Finance.tsx): banks and their balances, deposits, withdrawals and transfers, expenses and
// their categories, loans, debtors and creditors with their payments, and the cash book with a bank statement check.
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rxpos/core/presentation/two_figures.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/data/pharmacy_providers.dart';
import '../../../core/data/record_store.dart';
import '../../../core/entities/purchase.dart';
import '../../../core/entities/sale.dart';
import '../../../core/entities/settings.dart';
import '../../../core/presentation/undo_delete.dart';
import '../../../core/presentation/export.dart';
import '../../../core/presentation/record_table.dart';
import '../../../core/presentation/widgets.dart';
import '../../../core/rules/audit_text.dart';
import '../../../core/rules/balances.dart' show BalanceWindow;
import '../../../core/rules/dates.dart';
import '../../../core/rules/day_close.dart';
import '../../../core/rules/entry_checks.dart';
import '../../../core/rules/ids.dart';
import '../../../core/rules/js.dart' show num0;
import '../../../core/rules/show_date.dart';
import '../../../core/sync/older_history.dart' hide Rec;
import '../../../core/theme/line_colors.dart';
import '../../auth/application/session_controller.dart';
import '../../people/domain/balances.dart';
import '../../reports/presentation/report_table.dart';
import '../domain/ledger.dart';
import 'payment_dialog.dart';
import 'records_list.dart';

export 'payment_dialog.dart' show payMethods;

typedef _Rec = Map<String, Object?>;
typedef _Tables = Map<String, List<_Rec>>;

/// The records each page reads: no page loads what it does not show.
const _ledgerTables = ['sales', 'purchases', 'supplierReturns', 'expenses', 'expenseCategories', 'payments', 'loans', 'bankTx', 'cashMoves', 'banks', 'customers', 'suppliers', 'insurers'];
const _tablesOf = {
  'expenses': ['expenses', 'expenseCategories', 'banks', 'dayCloses'],
  'categories': ['expenses', 'expenseCategories'],
  'banking': ['bankTx', 'banks', 'dayCloses'],
  'loans': ['loans', 'payments', 'banks'],
  'debtors': ['customers', 'sales', 'payments'],
  'creditors': ['suppliers', 'purchases', 'supplierReturns', 'payments'],
};
/// The records of the cash book the cloud keeps when they are older than this phone's history.
const _olderBook = 'sales,purchases,supplierReturns,expenses,payments,bankTx';

const financeTabs = [
  ('accounts', 'Banks'), ('cashbook', 'Cash Book'), ('expenses', 'Expenses'), ('categories', 'Expense Categories'), ('banking', 'Deposits & Withdrawals'), ('loans', 'Loans'),
  ('debtors', 'Debtors (customers owe)'), ('creditors', 'Creditors (we owe)'),
];

class FinanceScreen extends ConsumerStatefulWidget {
  const FinanceScreen({super.key, this.tab = 'accounts', this.create = false});
  /// opened by "Add an expense" in the search: the form is there at once
  final bool create;
  final String tab;
  @override
  ConsumerState<FinanceScreen> createState() => _FinanceScreenState();
}

class _FinanceScreenState extends ConsumerState<FinanceScreen> {
  String get _tab => widget.tab;
  String _from = '${today().substring(0, 7)}-01', _to = today();
  String _account = cashDrawer;
  double? _statement;
  bool _whole = false;
  late bool _create = widget.create;

  RecordStore get _store => ref.read(recordStoreProvider);
  Future<String> _who() async => (await ref.read(sessionControllerProvider.future))?.userName ?? '';

  @override
  Widget build(BuildContext context) {
    final t = {for (final n in _tablesOf[_tab] ?? _ledgerTables) n: ref.watch(tableProvider(n)).value};
    final st = ref.watch(settingsProvider).value ?? const PharmacySettings();
    final win = ref.watch(balanceWindowProvider);
    if (t.values.any((v) => v == null) || win.isLoading && !win.hasValue) return const PageSkeleton();
    final d = {for (final e in t.entries) e.key: e.value!};
    return switch (_tab) {
      'cashbook' => _cashBook(d, st, win.value),
      'expenses' => _expenses(d, st),
      'categories' => _categories(d, st),
      'banking' => _banking(d, st),
      'loans' => _loans(d, st, win.value),
      'debtors' => _balances(d, st, win.value, customers: true),
      'creditors' => _balances(d, st, win.value, customers: false),
      _ => _accounts(d, st, win.value),
    };
  }

  String get _title => financeTabs.firstWhere((x) => x.$1 == _tab).$2;

  /// Save a record over its newest copy: another device may have changed it while the form was open.
  Future<void> _put(String table, _Rec? before, _Rec values, {String? done}) async {
    final by = await _who(), id = '${before?['id'] ?? uid()}';
    await _store.update((d) async => d.put(table, {...?before, ...?(before == null ? null : await _store.get(table, id)), ...values, 'id': id, if (before != null) ...editStamp(by)}));
    if (mounted) saySaved(context, done ?? 'Saved');
  }

  /// Delete records (already confirmed), noted in the audit log.
  Future<void> _delete(String table, List<_Rec> rows, String what) async {
    final by = await _who();
    if (table == 'expenseCategories' && rows.length == 1 && mounted) {
      final r = rows.single;
      return deleteWithUndo(context, '${r['id']}', what, (d) async {
        d.del(table, '${r['id']}');
        d.audit(by, '$what deleted', '${r['name'] ?? ''}');
      });
    }
    await _store.update((d) {
      for (final r in rows) {
        d.del(table, '${r['id']}');
        d.audit(by, '$what deleted', '${r['description'] ?? r['name'] ?? r['lender'] ?? r['type'] ?? ''} ${r['amount'] ?? ''}'.trim());
      }
    });
    if (mounted) say(context, rows.length == 1 ? '$what deleted' : '${rows.length} deleted');
  }

  static String _day(Object? v) => switch (friendlyWord(v)) { '' => showDate(v), final w => w };
  static String? _above0(String v, String what) => moneyValue(v) > 0 ? null : '$what is more than 0';
  Set<String> _closed(_Tables d) => closedSet(d['dayCloses']!);

  // ---- Banks ----
  Widget _accounts(_Tables d, PharmacySettings st, BalanceWindow? win) {
    final banks = d['banks']!, bal = accountBalances(d, win: win);
    Future<void> edit(_Rec? b) async {
      final v = await editRecord(context, title: b == null ? 'New bank / account' : 'Edit ${b['name']}', note: editedLine(b), currency: st.currency, initial: b ?? const {}, fields: const [
        FormFieldSpec('name', 'Bank / account name', required: true),
        FormFieldSpec('account', 'Account number'),
        FormFieldSpec('branch', 'Branch'),
        FormFieldSpec('opening', 'Opening balance', kind: FieldKind.number),
      ]);
      if (v != null) await _put('banks', b, v, done: '${v['name']} saved');
    }

    return RecordsList(
      title: _title, table: 'banks', settings: st, subtitle: 'Total ${st.money(bal.values.fold(0.0, (a, b) => a + b))}',
      rows: banks, addLabel: 'Add bank / account', onAdd: () => edit(null), onOpen: edit, empty: 'No accounts',
      cols: [
        RecCol('Account', (b) => '${b['name'] ?? ''}'),
        RecCol('Number', (b) => '${b['account'] ?? ''}'),
        RecCol('Branch', (b) => '${b['branch'] ?? ''}'),
        RecCol('Balance', (b) => st.money(bal['${b['id']}'] ?? 0), by: (b) => bal['${b['id']}'] ?? 0, tone: (b) => (bal['${b['id']}'] ?? 0) < 0 ? RecTone.bad : null, figure: true),
      ],
    );
  }

  // ---- Expenses ----
  Widget _expenses(_Tables d, PharmacySettings st) {
    final cats = [for (final c in d['expenseCategories']!) ('${c['id']}', '${c['name']}')]..sort((a, b) => a.$2.toLowerCase().compareTo(b.$2.toLowerCase()));
    final banks = accountChoices(d['banks']!), closed = _closed(d);
    final catName = Map.fromEntries([for (final (id, n) in cats) MapEntry(id, n)]), bankName = Map.fromEntries([for (final (id, n) in banks) MapEntry(id, n)]);
    bool inDates(_Rec e) {
      final day = '${e['date']}'.length < 10 ? '${e['date']}' : '${e['date']}'.substring(0, 10);
      return (_from.isEmpty || day.compareTo(_from) >= 0) && (_to.isEmpty || day.compareTo(_to) <= 0);
    }

    final rows = d['expenses']!.where(inDates).toList()..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    double sum(Iterable<_Rec> rs) => rs.fold(0.0, (a, e) => a + num0(e['amount']));
    Future<void> edit(_Rec? e) async {
      final by = await _who();
      if (!mounted) return;
      final v = await editRecord(context, title: e == null ? 'New expense' : 'Edit expense', note: editedLine(e), currency: st.currency,
          initial: e ?? {'date': today(), 'bankId': cashDrawer, 'method': 'Cash'}, fields: [
        FormFieldSpec('date', 'Date', kind: FieldKind.date, required: true, look: (v, _) => dateWarning(v)),
        FormFieldSpec('categoryId', 'Category', kind: FieldKind.choice, required: true, options: cats),
        FormFieldSpec('amount', 'Amount', kind: FieldKind.money, required: true, validate: (v, _) => _above0(v, 'An expense'),
            look: (v, _) => amountWarning(v, [for (final x in d['expenses']!) if (x['id'] != e?['id']) x['amount']], st.money)),
        FormFieldSpec('method', 'Payment method', kind: FieldKind.choice, options: [for (final m in payMethods) (m, m)]),
        FormFieldSpec('bankId', 'Paid from', kind: FieldKind.choice, options: banks),
        const FormFieldSpec('payee', 'Paid to'),
        const FormFieldSpec('description', 'Description'),
      ]);
      if (v != null) await _put('expenses', e, {...v, 'recordedBy': e?['recordedBy'] ?? by}, done: 'Expense saved');
    }

    if (_create) {
      _create = false;
      WidgetsBinding.instance.addPostFrameCallback((_) => edit(null));
    }

    return RecordsList(
      title: _title, table: 'expenses', settings: st, subtitle: 'Total ${st.money(sum(rows))}',
      header: DateRangeBox(from: _from, to: _to, onChanged: (f, t) => setState(() { _from = f; _to = t; })),
      rows: rows, addLabel: 'Add expense', onAdd: () => edit(null), onOpen: edit,
      locked: (e) => inClosedDay(e, closed), what: 'Expense', onDelete: (rs) => _delete('expenses', rs, 'Expense'),
      empty: 'No expenses in these dates. Record rent, salaries, transport and other costs here: they come off the profit in reports.',
      total: (rs) => 'Total ${st.money(sum(rs))}',
      csv: (e) => {'date': e['date'], 'category': catName[e['categoryId']] ?? '', 'description': e['description'], 'paidTo': e['payee'], 'method': e['method'], 'from': bankName[e['bankId'] ?? cashDrawer] ?? '', 'amount': e['amount'], 'recordedBy': e['recordedBy']},
      cols: [
        RecCol('Category', (e) => '${catName[e['categoryId']] ?? 'Expense'}${'${e['description'] ?? ''}'.isEmpty ? '' : ': ${e['description']}'}'),
        RecCol('Date', (e) => _day(e['date']), by: (e) => '${e['date']}'),
        RecCol('Paid to', (e) => '${e['payee'] ?? ''}'),
        RecCol('From', (e) => bankName[e['bankId'] ?? cashDrawer] ?? ''),
        RecCol('Amount', (e) => st.money(num0(e['amount'])), by: (e) => num0(e['amount']), figure: true),
      ],
    );
  }

  Widget _categories(_Tables d, PharmacySettings st) {
    final win = ref.watch(balanceWindowProvider).value?.w ?? '';
    final older = _whole ? ref.watch(olderHistoryProvider((from: '', tables: 'expenses', has: ''))) : null;
    final spent = <String, double>{};
    for (final e in [...d['expenses']!, ...?older?.records['expenses']]) {
      spent.update('${e['categoryId']}', (v) => v + num0(e['amount']), ifAbsent: () => num0(e['amount']).toDouble());
    }
    Future<void> edit(_Rec? c) async {
      final v = await editRecord(context, deleteAsks: false, title: c == null ? 'New category' : 'Edit ${c['name']}', note: editedLine(c), initial: c ?? const {}, delete: c == null ? null : 'category', fields: [
        FormFieldSpec('name', 'Name', required: true, look: (v, _) => sameName(v, c?['id'], d['expenseCategories']!, 'The category')),
      ]);
      if (v == null) return;
      if (identical(v, deleteRecord) && c != null) return _delete('expenseCategories', [c], 'Category');
      await _put('expenseCategories', c, v, done: '${v['name']} saved');
    }

    return RecordsList(
      title: _title, table: 'expenseCategories', settings: st,
      header: win.isEmpty ? null : Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
        Text(older == null ? 'Total spent counts expenses since ${showDate(win)}.' : olderNote(older.state, showDate(win))),
        if (older == null) TextButton(key: const Key('older-expenses'), onPressed: () => setState(() => _whole = true), child: const Text('Include older records')),
      ]),
      rows: [for (final c in d['expenseCategories']!) if (!ref.watch(leavingRowsProvider).contains('${c['id']}')) c], undo: true, addLabel: 'Add category', onAdd: () => edit(null), onOpen: edit, what: 'Category', onDelete: (rs) => _delete('expenseCategories', rs, 'Category'), empty: 'No categories',
      cols: [
        RecCol('Name', (c) => '${c['name'] ?? ''}'),
        RecCol('Total spent', (c) => st.money(spent['${c['id']}'] ?? 0), by: (c) => spent['${c['id']}'] ?? 0, figure: true),
      ],
    );
  }

  // ---- Deposits, withdrawals and transfers ----
  Widget _banking(_Tables d, PharmacySettings st) {
    final banks = accountChoices(d['banks']!), closed = _closed(d), names = {for (final (id, n) in banks) id: n};
    String name(Object? id) => names[id] ?? '—';
    final rows = [...d['bankTx']!]..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    String where(_Rec x) => x['type'] == 'Transfer' ? '${name(x['fromId'])} to ${name(x['toId'])}' : x['type'] == 'Deposit' ? 'Cash to ${name(x['bankId'])}' : '${name(x['bankId'])} to cash';
    Future<void> edit(_Rec? x) async {
      final by = await _who();
      if (!mounted) return;
      bool transfer(_Rec v) => v['type'] == 'Transfer';
      final v = await editRecord(context, title: x == null ? 'New transaction' : 'Edit transaction', note: editedLine(x), currency: st.currency, initial: x ?? {'date': today(), 'type': 'Deposit'}, fields: [
        FormFieldSpec('date', 'Date', kind: FieldKind.date, required: true, look: (v, _) => dateWarning(v)),
        const FormFieldSpec('type', 'Type', kind: FieldKind.choice, required: true, options: [('Deposit', 'Deposit'), ('Withdrawal', 'Withdrawal'), ('Transfer', 'Transfer')]),
        FormFieldSpec('bankId', 'Bank account', kind: FieldKind.choice, required: true, options: banks, shown: (v) => !transfer(v)),
        FormFieldSpec('fromId', 'From account', kind: FieldKind.choice, required: true, options: banks, shown: transfer),
        FormFieldSpec('toId', 'To account', kind: FieldKind.choice, required: true, options: banks, shown: transfer, validate: (v, all) => v == all['fromId'] ? 'Choose a different account' : null),
        FormFieldSpec('amount', 'Amount', kind: FieldKind.money, required: true, validate: (v, _) => _above0(v, 'An amount'),
            look: (v, _) => amountWarning(v, [for (final o in d['bankTx']!) if (o['id'] != x?['id']) o['amount']], st.money)),
        const FormFieldSpec('ref', 'Slip / reference'),
        const FormFieldSpec('note', 'Note'),
      ]);
      if (v != null) await _put('bankTx', x, {...v, 'by': x?['by'] ?? by}, done: '${v['type']} saved');
    }

    return RecordsList(
      title: _title, table: 'bankTx', settings: st, rows: rows, addLabel: 'Add transaction', onAdd: () => edit(null), onOpen: edit,
      locked: (x) => inClosedDay(x, closed), what: 'Transaction', onDelete: (rs) => _delete('bankTx', rs, 'Transaction'), empty: 'No transactions yet',
      csv: (x) => {'date': x['date'], 'type': x['type'], 'account': where(x), 'ref': x['ref'], 'note': x['note'], 'amount': x['amount'], 'by': x['by']},
      cols: [
        RecCol('Type', (x) => '${x['type']}'),
        RecCol('Date', (x) => _day(x['date']), by: (x) => '${x['date']}'),
        RecCol('Account', where),
        RecCol('Reference', (x) => [x['ref'], x['note']].where((v) => '${v ?? ''}'.isNotEmpty).join(' · ')),
        RecCol('Amount', (x) => st.money(num0(x['amount'])), by: (x) => num0(x['amount']), figure: true),
      ],
    );
  }

  // ---- Loans ----
  Widget _loans(_Tables d, PharmacySettings st, BalanceWindow? win) {
    final of = {for (final l in d['loans']!) '${l['id']}': loanBalance(l, d['payments']!, win: win)};
    final banks = accountChoices(d['banks']!);
    Future<void> edit(_Rec? l) async {
      final v = await editRecord(context, title: l == null ? 'New loan' : 'Edit loan', note: editedLine(l), currency: st.currency, delete: l == null ? null : 'loan', initial: l ?? {'date': today(), 'bankId': cashDrawer, 'interestRate': 0}, fields: [
        const FormFieldSpec('lender', 'Lender', required: true),
        FormFieldSpec('date', 'Date received', kind: FieldKind.date, required: true, look: (v, _) => '$v'.compareTo(today()) > 0 ? dateWarning(v) : null),
        FormFieldSpec('amount', 'Amount', kind: FieldKind.money, required: true, validate: (v, _) => _above0(v, 'A loan'), look: (v, _) => amountWarning(v, const [], st.money)),
        const FormFieldSpec('interestRate', 'Total interest (%)', kind: FieldKind.number),
        const FormFieldSpec('dueDate', 'Due date', kind: FieldKind.date),
        FormFieldSpec('bankId', 'Received into', kind: FieldKind.choice, options: banks),
        const FormFieldSpec('purpose', 'Purpose'),
      ]);
      if (v == null) return;
      if (identical(v, deleteRecord) && l != null) return _delete('loans', [l], 'Loan');
      await _put('loans', l, v, done: 'Loan saved');
    }

    double left(_Rec l) => of['${l['id']}']!.balance;
    return RecordsList(
      title: _title, table: 'loans', settings: st, rows: d['loans']!, addLabel: 'Add loan', onAdd: () => edit(null), onOpen: edit, what: 'Loan', onDelete: (rs) => _delete('loans', rs, 'Loan'), empty: 'No loans',
      action: (l) => left(l) > 0
          ? FilledButton.tonal(key: Key('repay-${l['id']}'), onPressed: () => takePayment(context, ref, title: 'Repay ${l['lender']}', kind: 'loan', partyId: '${l['id']}', owed: left(l)), child: const Text('Repay'))
          : null,
      cols: [
        RecCol('Lender', (l) => '${l['lender'] ?? ''}'),
        RecCol('Date', (l) => _day(l['date']), by: (l) => '${l['date']}'),
        RecCol('Due', (l) => showDate(l['dueDate']), by: (l) => '${l['dueDate'] ?? ''}'),
        RecCol('Purpose', (l) => '${l['purpose'] ?? ''}'),
        RecCol('Amount', (l) => st.money(num0(l['amount'])), by: (l) => num0(l['amount'])),
        RecCol('Total due', (l) => st.money(of['${l['id']}']!.total), by: (l) => of['${l['id']}']!.total),
        RecCol('Repaid', (l) => st.money(of['${l['id']}']!.repaid), by: (l) => of['${l['id']}']!.repaid),
        RecCol('Balance', (l) => st.money(left(l)), by: left, figure: true),
      ],
    );
  }

  // ---- Debtors and creditors ----
  Widget _balances(_Tables d, PharmacySettings st, BalanceWindow? win, {required bool customers}) {
    final parties = d[customers ? 'customers' : 'suppliers']!, names = {for (final p in parties) '${p['id']}': '${p['name'] ?? ''}'};
    final kind = customers ? 'customer' : 'supplier';
    final double Function(String) owed;
    if (customers) {
      owed = clientBalances(d['sales']!.map(Sale.fromRecord).toList(), d['payments']!, win: win);
    } else {
      final purchases = d['purchases']!.map(Purchase.fromRecord).toList();
      owed = (id) => supplierBalance(id, purchases, d['payments']!, d['supplierReturns']!, win: win);
    }
    final bal = {for (final p in parties) '${p['id']}': owed('${p['id']}')};
    double of(_Rec p) => bal['${p['id']}']!;
    final rows = parties.where((p) => of(p).abs() > 0.001).toList()..sort((a, b) => of(b).compareTo(of(a)));
    // paid ahead: never taken off what others owe
    final credit = rows.fold(0.0, (a, p) => a + (of(p) < 0 ? -of(p) : 0)), total = rows.fold(0.0, (a, p) => a + (of(p) > 0 ? of(p) : 0));
    final history = d['payments']!.where((p) => p['kind'] == kind).toList()..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    return RecordsList(
      title: _title, table: customers ? 'debtors' : 'creditors', settings: st,
      subtitle: 'Total owed ${st.money(total)}${credit > 0.5 ? ' · credit ${customers ? 'held for customers' : 'with suppliers'} ${st.money(credit)}' : ''}',
      header: Text(customers ? 'Credit sales not yet paid. Record payments as customers pay.' : 'Unpaid supplier purchases. Record payments as you pay suppliers.'),
      rows: rows,
      empty: customers ? 'Nobody owes the pharmacy money. Sales on credit show here until they are paid.' : 'The pharmacy owes no supplier. Deliveries on credit show here until they are paid.',
      csv: (p) => {'name': p['name'], 'phone': p['phone'], 'balance': of(p)},
      action: (p) => FilledButton.tonal(key: Key('pay-${p['id']}'), onPressed: () => takePayment(context, ref, title: '${customers ? 'Payment from' : 'Payment to'} ${p['name']}', kind: kind, partyId: '${p['id']}', owed: of(p)),
          child: Text(customers ? 'Receive payment' : 'Pay')),
      cols: [
        RecCol('Name', (p) => '${p['name'] ?? ''}'),
        RecCol('Phone', (p) => '${p['phone'] ?? ''}'),
        RecCol('Balance', (p) => of(p) < 0 ? '${st.money(-of(p))} credit' : st.money(of(p)), by: of, tone: (p) => of(p) < 0 ? RecTone.good : null, figure: true),
      ],
      footer: Padding(
        padding: const EdgeInsets.only(top: 12),
        child: ReportTable<_Rec>(
          brief: false,
          ReportData(name: 'payments-$kind', heading: 'Payment history', rows: history, empty: 'No payments yet. Payments you receive or make on a balance are listed here.', cols: [
            ReportCol('name', 'Name', (p) => names['${p['partyId']}'] ?? '', sort: (p) => names['${p['partyId']}'] ?? ''),
            ReportCol('date', 'Date', (p) => _day(p['date']), sort: (p) => '${p['date']}', csv: (p) => p['date']),
            ReportCol('method', 'Method', (p) => '${p['method'] ?? ''}', sort: (p) => '${p['method'] ?? ''}'),
            ReportCol('note', 'Note', (p) => '${p['note'] ?? ''}'),
            ReportCol('amount', 'Amount', (p) => st.money(num0(p['amount'])), sort: (p) => num0(p['amount']), csv: (p) => p['amount'], numeric: true),
          ]),
          settings: st,
        ),
      ),
    );
  }

  // ---- Cash book ----
  // the book is worked out again only when its records, account or dates change, not on every tick or typed figure
  Object? _bookKey;
  late CashBook _book;
  late _Tables _wholeTables;

  Widget _cashBook(_Tables d, PharmacySettings st, BalanceWindow? win) {
    final older = ref.watch(olderHistoryProvider((from: _from, tables: _olderBook, has: '')));
    final key = Object.hashAll([_account, _from, _to, win, older.records, for (final v in d.values) identityHashCode(v)]);
    if (key != _bookKey) {
      _bookKey = key;
      _wholeTables = older.records.isEmpty ? d : {for (final e in d.entries) e.key: [...e.value, ...?older.records[e.key]]};
      _book = cashBook(d, _account, from: _from, to: _to, win: win, whole: _wholeTables);
    }
    final book = _book, banks = accountChoices(d['banks']!), name = banks.where((b) => b.$1 == _account).firstOrNull?.$2 ?? 'Cash at hand';
    final matched = {for (final m in ref.watch(tableProvider('bankMatches')).value ?? const <_Rec>[]) '${m['id']}'};
    // a bank account is checked against its statement: tick what the statement shows, type its closing balance
    final check = _account == cashDrawer ? null : reconcile(book, matched, _account, _statement);
    final theme = Theme.of(context), bad = theme.colorScheme.error, small = theme.textTheme.bodySmall;

    Future<void> tick(LedgerEntry e) async {
      final id = matchId(_account, e), by = await _who();
      await _store.update((x) async => await _store.get('bankMatches', id) != null ? x.del('bankMatches', id) : x.put('bankMatches', {'id': id, 'at': x.now, 'by': by}));
    }

    final head = <Widget>[
      SizedBox(height: MediaQuery.textScalerOf(context).scale(6)), // the Dates box's label stands above its edge
      Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
        DropdownButton<String>(key: const Key('book-account'), value: banks.any((b) => b.$1 == _account) ? _account : cashDrawer, items: [for (final (id, n) in banks) DropdownMenuItem(value: id, child: Text(n))],
            onChanged: (v) => setState(() { _account = v ?? cashDrawer; _statement = null; })),
        DateRangeBox(from: _from, to: _to, allowAll: false, onChanged: (f, t) => setState(() {
          if (f.isNotEmpty) _from = f;
          if (t.isNotEmpty) _to = t;
        })),
        ExportButtons(name: 'cash-book', settings: st, title: 'Cash book · $name', subtitle: '${showDate(_from)} to ${showDate(_to)} · opening ${st.money(book.opening)}',
            csv: () => [for (final (e, b) in book.rows) {'date': e.date, 'description': e.desc, 'type': e.kind, 'in': e.inAmount, 'out': e.outAmount, 'balance': b}],
            pdf: () => [PdfTable(head: const ['Date', 'Description', 'Type', 'Money in', 'Money out', 'Balance'], numeric: const [3, 4, 5], body: [
              for (final (e, b) in book.rows) [showDate(e.date), e.desc, e.kind, e.inAmount != 0 ? st.money(e.inAmount) : '', e.outAmount != 0 ? st.money(e.outAmount) : '', st.money(b)],
            ], foot: ['Totals', '', '', st.money(book.totalIn), st.money(book.totalOut), st.money(book.closing)])]),
        OutlinedButton(key: const Key('journal'), onPressed: () async {
          try {
            final f = await saveDownload('journal-$_from-$_to.csv', utf8.encode(toCsv(journal(_wholeTables, _from, _to))));
            if (mounted) say(context, 'Saved ${f.path}');
          } catch (e) {
            if (mounted) say(context, 'Could not save the file: $e', error: true);
          }
        }, child: const Text('For the accountant')),
      ]),
      if (olderNote(older.state, showDate(older.window)) case final n when n.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(n, style: small)),
      if (check != null)
        Card(
          key: const Key('reconcile'),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              TextField(
                key: const Key('statement'),
                keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
                decoration: InputDecoration(labelText: 'Balance on the bank statement (${showDate(_to)})', prefixText: '${st.currency} '),
                onChanged: (v) => setState(() => _statement = v.trim().isEmpty ? null : moneyValue(v).toDouble()),
              ),
              const SizedBox(height: 8),
              Text(
                switch (check.difference) {
                  null => 'Tick each line the statement shows, then type its closing balance',
                  final x when x.abs() < 1 => 'The account agrees with the statement',
                  final x => '${st.money(x.abs())} ${x > 0 ? 'more' : 'less'} on the statement than expected',
                },
                style: TextStyle(fontWeight: FontWeight.w700, color: check.difference == null ? null : check.difference!.abs() < 1 ? context.tones.ok : bad),
              ),
              Text('${check.open} ${check.open == 1 ? 'line' : 'lines'} not ticked (${st.money(check.waiting)}) · expected on the statement ${st.money(check.expected)}', style: small),
            ]),
          ),
        ),
      ListTile(dense: true, title: const Text('Opening balance'), trailing: Text(st.money(book.opening), style: const TextStyle(fontWeight: FontWeight.w700))),
      if (book.rows.isEmpty) const Padding(padding: EdgeInsets.all(16), child: Text('No money in or out in this period', textAlign: TextAlign.center)),
    ];
    return PageFrame(
      title: _title,
      subtitle: '$name · closing ${st.money(book.closing)}',
      child: CustomScrollView(slivers: [
        SliverList.list(children: head),
        // drawn as they come into view: a month at a busy till is thousands of lines
        SliverLayoutBuilder(builder: (context, box) {
          if (book.rows.isNotEmpty && box.crossAxisExtent >= tableRoom && MediaQuery.textScalerOf(context).scale(1) < 1.5) {
            return SliverToBoxAdapter(
              child: RecordTable<(LedgerEntry, double)>(
                id: 'cash-book', rows: book.rows, currency: st.currency,
                foot: {'date': 'Totals', 'in': st.money(book.totalIn), 'out': st.money(book.totalOut), 'bal': st.money(book.closing)},
                cols: [
                  RecordCol('date', 'Date', (r) => _day(r.$1.date), sort: (r) => r.$1.date),
                  RecordCol('desc', 'Description', (r) => r.$1.desc, flex: 3),
                  RecordCol('kind', 'Type', (r) => r.$1.kind),
                  RecordCol('in', 'Money in', (r) => r.$1.inAmount == 0 ? '' : st.money(r.$1.inAmount), sort: (r) => r.$1.inAmount, numeric: true, tone: (_) => context.tones.ok),
                  RecordCol('out', 'Money out', (r) => r.$1.outAmount == 0 ? '' : st.money(r.$1.outAmount), sort: (r) => r.$1.outAmount, numeric: true, tone: (_) => bad),
                  if (check != null)
                    RecordCol('seen', 'On statement', (r) => matched.contains(matchId(_account, r.$1)) ? 'Yes' : 'No',
                        cell: (r) => Checkbox(key: Key('seen-${r.$1.ref}-${r.$1.inAmount > 0 ? 'in' : 'out'}'), semanticLabel: 'On the statement: ${r.$1.desc}', value: matched.contains(matchId(_account, r.$1)), onChanged: (_) => tick(r.$1))),
                  RecordCol('bal', 'Balance', (r) => st.money(r.$2), sort: (r) => r.$2, numeric: true),
                ],
              ),
            );
          }
          return SliverList.builder(
          itemCount: book.rows.length,
          itemBuilder: hued((context, i) {
            final (e, b) = book.rows[i];
            final net = e.inAmount - e.outAmount;
            return TwoFigures(
              leading: check == null ? null : Checkbox(key: Key('seen-${e.ref}-${e.inAmount > 0 ? 'in' : 'out'}'), semanticLabel: 'On the statement: ${e.desc}', value: matched.contains(matchId(_account, e)), onChanged: (_) => tick(e)),
              title: e.desc,
              about: '${_day(e.date)} · ${e.kind}',
              figures: [
                Text('${net < 0 ? '−' : '+'}${st.money(net.abs())}', style: TextStyle(color: net < 0 ? bad : context.tones.ok)),
                Text(st.money(b), style: const TextStyle(fontWeight: FontWeight.w700)),
              ],
            );
          }),
        );
        }),
        SliverList.list(children: [
          ListTile(
            title: const Text('Closing balance', style: TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text('Money in ${st.money(book.totalIn)}\nMoney out ${st.money(book.totalOut)}'),
            trailing: Text(st.money(book.closing), style: const TextStyle(fontWeight: FontWeight.w800)),
          ),
        ]),
      ]),
    );
  }
}
