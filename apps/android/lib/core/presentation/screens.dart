// The app's screens (see nav.dart). Each group of the rebuild adds its screens here.
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../../features/cashier_desk/presentation/cashier_desk_screen.dart';
import '../../features/deliveries/presentation/deliveries_screen.dart';
import '../../features/loyalty/presentation/loyalty_screen.dart';
import '../../features/kits/presentation/kits_screen.dart';
import '../../features/branches/presentation/branches_screen.dart';
import '../../features/branches/presentation/transfers_screen.dart';
import '../../features/chat/presentation/chat_screen.dart';
import '../../features/dashboard/presentation/dashboard_screen.dart';
import '../../features/settings/presentation/settings_screen.dart';
import '../../features/help/presentation/help_screen.dart';
import '../../features/settings/presentation/appearance_screen.dart';
import '../../features/settings/presentation/audit_screen.dart';
import '../../features/settings/presentation/settings_screens.dart';
import '../../features/users/presentation/users_screen.dart';
import '../../features/controlled/presentation/controlled_screen.dart';
import '../../features/drug_info/presentation/drug_info_screen.dart';
import '../../features/calendar/presentation/calendar_screen.dart';
import '../../features/notes/presentation/notes_screen.dart';
import '../../features/quiz/presentation/quiz_screen.dart';
import '../../features/storage/presentation/storage_screen.dart';
import '../../features/extras/presentation/import_screen.dart';
import '../../features/extras/presentation/labels_screen.dart';
import '../../features/finance/presentation/finance_screen.dart';
import '../../features/payroll/presentation/payroll_screen.dart';
import '../../features/inventory/presentation/inventory_screen.dart';
import '../../features/inventory/presentation/medicine_screens.dart';
import '../../features/inventory/presentation/quick_edit_screen.dart';
import '../../features/inventory/presentation/stock_card_screen.dart';
import '../../features/inventory/presentation/shelves_screen.dart';
import '../../features/prescriptions/presentation/prescriptions_screen.dart';
import '../../features/prescriptions/presentation/scan_screen.dart';
import '../../features/proformas/presentation/proformas_screen.dart';
import '../../features/reports/presentation/reports_screen.dart';
import '../../features/reports/presentation/weekly_screen.dart';
import '../../features/people/presentation/messages_screens.dart';
import '../../features/people/presentation/people_screens.dart';
import '../../features/purchases/presentation/purchases_screens.dart';
import '../../features/inventory/presentation/expiry_screen.dart';
import '../../features/purchases/presentation/reorder_screen.dart';
import '../../features/returns/presentation/returns_screen.dart';
import '../../features/shifts/presentation/shifts_screen.dart';
import '../../features/stock_count/presentation/stock_count_screen.dart';
import '../../features/sales_history/presentation/sales_screen.dart';
import '../../features/sales_pos/presentation/pos_screen.dart';
import '../../features/stock/presentation/add_stock_screen.dart';
import '../../features/sync_status/presentation/sync_screen.dart';
import 'nav.dart';
import '../../features/insurance/presentation/insurers_screen.dart';

/// In the order of today's menu (NAV in src/App.tsx), which test/cases/cases_test.dart checks
final screens = <Screen>[
  Screen('/', 'Dashboard', Icons.space_dashboard_outlined, '', (_) => const DashboardScreen()),
  // Sell
  Screen('/pos', 'POS – Retail', Icons.point_of_sale, 'Sell', (_) => const PosScreen(key: ValueKey('retail')), permission: 'pos.sell', key: LogicalKeyboardKey.f2),
  Screen('/pos/wholesale', 'POS – Wholesale', Icons.local_shipping_outlined, 'Sell', (_) => const PosScreen(key: ValueKey('wholesale'), wholesale: true),
      permission: 'pos.wholesale', feature: 'wholesale', key: LogicalKeyboardKey.f3),
  Screen('/cashier', 'Cashier Desk', Icons.point_of_sale_outlined, 'Sell', (_) => const CashierDeskScreen(), permission: 'pos.sell|pos.wholesale|pos.pay', feature: 'cashierDesk'),
  Screen('/deliveries', 'Home Deliveries', Icons.delivery_dining_outlined, 'Sell', (q) => DeliveriesScreen(key: ValueKey('deliveries-${q['sale']}'), saleId: q['sale'] ?? ''), permission: 'pos.sell|pos.wholesale|pos.pay', feature: 'homeDeliveries'),
  Screen('/sales', 'Sales History', Icons.receipt_long_outlined, 'Sell', (q) => SalesScreen(key: ValueKey('sales-${q['q']}-${q['from']}-${q['to']}'), q: q['q'] ?? '', from: q['from'] ?? '', to: q['to'] ?? ''), permission: 'sales.view|pos.sell|pos.wholesale', key: LogicalKeyboardKey.f6),
  Screen('/shifts', 'Shifts & Cash-up', Icons.schedule_outlined, 'Sell', (_) => const ShiftsScreen(), permission: 'shifts', feature: 'shifts'),
  Screen('/proformas', 'Proformas', Icons.description_outlined, 'Sell', (_) => const ProformasScreen(), permission: 'proformas', feature: 'proformas'),
  Screen('/prescriptions', 'Prescriptions & Refills', Icons.medication_outlined, 'Sell', (_) => const PrescriptionsScreen(), permission: 'prescriptions', feature: 'prescriptions'),
  Screen('/scan', 'Scan Prescription', Icons.document_scanner_outlined, 'Sell', (_) => const ScanPrescriptionScreen(), permission: 'prescriptions|pos.sell', feature: 'ai'),
  Screen('/drug-info', 'Drug Information', Icons.menu_book_outlined, 'Sell', (_) => const DrugInfoScreen(), feature: 'drugInfo'),
  Screen('/quiz', 'Drug Quiz', Icons.quiz_outlined, 'Sell', (_) => const QuizScreen(), feature: 'drugInfo'),
  // Stock
  Screen('/inventory', 'Medicines', Icons.inventory_2_outlined, 'Stock', (q) => InventoryScreen(key: ValueKey('stock-${q['filter']}-${q['q']}'), filter: q['filter'] ?? 'instock', q: q['q'] ?? ''),
      permission: 'inventory.view', key: LogicalKeyboardKey.f7),
  Screen('/medicines', 'Medicine List', Icons.medication_liquid_outlined, 'Stock', (q) => MedicineListScreen(key: ValueKey('medicines-${q['q']}-${q['new']}'), q: q['q'] ?? '', create: q['new'] == '1'), permission: 'inventory.view'),
  Screen('/quick-edit', 'Quick Edit', Icons.edit_note, 'Stock', (q) => QuickEditScreen(key: ValueKey('prices-${q['q']}'), q: q['q'] ?? ''), permission: 'medicines.manage|prices.edit|costs.edit'),
  Screen('/stock-card', 'Stock Card', Icons.receipt_outlined, 'Stock', (q) => StockCardScreen(key: ValueKey('card-${q['id']}'), productId: q['id'] ?? ''), permission: 'inventory.view'),
  Screen('/formulations', 'Formulations', Icons.science_outlined, 'Stock', (_) => const FormulationsScreen(), permission: 'medicines.manage'),
  Screen('/add-stock', 'Add Stock', Icons.add_box_outlined, 'Stock', (q) => AddStockScreen(key: ValueKey('stock-${q['po']}-${q['draft']}'), po: q['po'] ?? '', draft: q['draft'] ?? ''), permission: 'stock.receive', key: LogicalKeyboardKey.f4),
  Screen('/purchases', 'Purchase History', Icons.local_shipping_outlined, 'Stock', (q) => PurchasesScreen(key: ValueKey('purchases-${q['tab']}'), tab: q['tab'] ?? 'history'), permission: 'stock.receive'),
  Screen('/returns', 'Returns to Supplier', Icons.assignment_return_outlined, 'Stock', (_) => const ReturnsScreen(), permission: 'stock.receive|stock.adjust'),
  Screen('/stock-count', 'Stock Count', Icons.fact_check_outlined, 'Stock', (_) => const StockCountScreen(), permission: 'stock.count|stock.adjust'),
  Screen('/expiry', 'Expiring / Expired', Icons.event_busy_outlined, 'Stock', (q) => ExpiryScreen(key: ValueKey('expiry-${q['tab']}'), tab: q['tab'] == 'expired' ? 'expired' : 'soon'), permission: 'inventory.view'),
  Screen('/reorder', 'Reorder & Dead Stock', Icons.shopping_cart_checkout, 'Stock', (q) => ReorderScreen(key: ValueKey('reorder-${q['tab']}'), tab: q['tab'] ?? 'reorder'), permission: 'stock.receive', feature: 'reorder'),
  Screen('/suppliers', 'Suppliers', Icons.factory_outlined, 'Stock', (q) => PeopleScreen(key: ValueKey('suppliers-${q['new']}'), suppliers: true, create: q['new'] == '1'), permission: 'suppliers'),
  Screen('/controlled', 'Controlled Drugs & Recalls', Icons.gpp_good_outlined, 'Stock', (_) => const ControlledScreen(), permission: 'inventory.view'),
  Screen('/kits', 'Kits', Icons.medical_services_outlined, 'Stock', (_) => const KitsScreen(), permission: 'inventory.view'),
  Screen('/shelves', 'Shelves', Icons.shelves, 'Stock', (_) => const ShelvesScreen(), permission: 'inventory.view'),
  Screen('/labels', 'Barcode Labels', Icons.qr_code_2, 'Stock', (q) => LabelsScreen(key: ValueKey('labels-${q['kit']}-${q['ids']}'), kit: q['kit'] ?? '', ids: q['ids'] ?? ''), permission: 'medicines.manage', feature: 'labels'),
  Screen('/import', 'Import Medicines', Icons.upload_file_outlined, 'Stock', (_) => const ImportScreen(), permission: 'medicines.manage', feature: 'import'),
  Screen('/storage', 'Weather & Storage', Icons.thermostat_outlined, 'Stock', (_) => const StorageScreen(), permission: 'inventory.view', feature: 'weather'),
  Screen('/branches', 'All Branches', Icons.store_mall_directory_outlined, 'Stock', (_) => const BranchesScreen(), permission: 'branches.view', feature: 'branches'),
  Screen('/transfers', 'Stock Transfers', Icons.send_outlined, 'Stock', (_) => const TransfersScreen(), permission: 'transfers', feature: 'branches'),
  // People
  Screen('/customers', 'Customers', Icons.people_outline, 'People', (q) => PeopleScreen(key: ValueKey('customers-${q['q']}-${q['new']}'), suppliers: false, q: q['q'] ?? '', create: q['new'] == '1'), permission: 'customers'),
  Screen('/insurers', 'Insurers', Icons.health_and_safety_outlined, 'People', (_) => const InsurersScreen(), permission: 'customers|finance'),
  Screen('/loyalty', 'Loyalty & Vouchers', Icons.card_giftcard, 'People', (_) => const LoyaltyScreen(), permission: 'vouchers|settings.manage'),
  Screen('/chat', 'Chat', Icons.forum_outlined, 'People', (_) => const ChatScreen(), permission: 'chat', feature: 'chat'),
  Screen('/messages', 'Messages & SMS', Icons.campaign_outlined, 'People', (_) => const MessagesScreen(), permission: 'reminders', feature: 'reminders'),
  Screen('/reminders', 'Reminders', Icons.notifications_active_outlined, 'People', (_) => const RemindersScreen(), permission: 'reminders', feature: 'reminders'),
  Screen('/notes', 'Notes & SOPs', Icons.edit_note, 'People', (q) => NotesScreen(key: ValueKey('notes-${q['new']}-${q['template']}'), create: q['new'] == '1', template: q['template'] ?? ''), feature: 'notes'),
  Screen('/calendar', 'Calendar', Icons.calendar_month_outlined, 'People', (_) => const CalendarScreen(), feature: 'calendar'),
  // Money
  Screen('/expenses', 'Expenses', Icons.account_balance_wallet_outlined, 'Money', (q) => FinanceScreen(key: ValueKey('finance-expenses-${q['new']}'), tab: 'expenses', create: q['new'] == '1'), permission: 'finance', feature: 'finance'),
  Screen('/expense-categories', 'Expense Categories', Icons.sell_outlined, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-categories'), tab: 'categories'), permission: 'finance', feature: 'finance'),
  Screen('/banks', 'Banks', Icons.account_balance_outlined, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-accounts'), tab: 'accounts'), permission: 'finance', feature: 'finance'),
  Screen('/bank-tx', 'Deposits & Withdrawals', Icons.swap_horiz, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-banking'), tab: 'banking'), permission: 'finance', feature: 'finance'),
  Screen('/loans', 'Loans', Icons.handshake_outlined, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-loans'), tab: 'loans'), permission: 'finance', feature: 'finance'),
  Screen('/debtors', 'Debtors', Icons.south_west, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-debtors'), tab: 'debtors'), permission: 'finance', feature: 'finance'),
  Screen('/creditors', 'Creditors', Icons.north_east, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-creditors'), tab: 'creditors'), permission: 'finance', feature: 'finance'),
  Screen('/cash-book', 'Cash Book', Icons.menu_book_outlined, 'Money', (q) => FinanceScreen(key: const ValueKey('finance-cashbook'), tab: 'cashbook'), permission: 'finance', feature: 'finance'),
  Screen('/payroll', 'Payroll & HR', Icons.badge_outlined, 'Money', (q) => PayrollScreen(key: ValueKey('payroll-${q['tab']}'), tab: q['tab'] ?? 'staff'), permission: 'payroll', feature: 'finance'),
  // Reports
  Screen('/reports', 'Reports', Icons.insights_outlined, 'Reports', (q) => ReportsScreen(key: ValueKey('reports-${q['tab']}-${q['from']}-${q['to']}-${q['medicine']}'), medicine: q['medicine'] ?? '', tab: q['tab'] ?? '', from: q['from'] ?? '', to: q['to'] ?? ''), permission: 'reports|reports.lines', feature: 'reports'),
  Screen('/weekly', 'Weekly Summary', Icons.date_range_outlined, 'Reports', (_) => const WeeklyScreen(), permission: 'reports', feature: 'reports'),
  Screen('/audit', 'Audit Log', Icons.policy_outlined, 'Reports', (q) => AuditScreen(key: ValueKey('audit-${q['q']}'), search: q['q'] ?? ''), permission: 'audit'),
  // Settings
  Screen('/settings', 'Settings', Icons.settings_outlined, 'Settings', (q) => SettingsScreen(key: ValueKey('settings-${q['tab']}'), tab: q['tab'] ?? 'general', open: q.containsKey('tab')), permission: 'settings.manage'),
  Screen('/users', 'Users & Roles', Icons.manage_accounts_outlined, 'Settings', (_) => const UsersScreen(), permission: 'users.manage'),
  Screen('/device', 'This Device & Updates', Icons.devices_outlined, 'Settings', (q) => DeviceScreen(key: ValueKey('device-${q['find']}'), find: q['find'] ?? '')),
  Screen('/appearance', 'Appearance', Icons.palette_outlined, 'Settings', (_) => const AppearanceScreen()),
  Screen('/help', 'Get help', Icons.support_agent, 'Settings', (_) => const HelpScreen()),
  // this app's own page: what was sent and refused, and today's requests
  Screen('/sync', 'Sync & storage', Icons.cloud_sync_outlined, 'Settings', (_) => const SyncScreen()),
];
