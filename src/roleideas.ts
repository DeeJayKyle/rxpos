// What each role is for, in a line, and ready-made roles for jobs many pharmacies have. A ready-made role is added by an
// administrator as the pharmacy's own role (an ordinary record, so every app and the cloud read it); nothing adds one by
// itself. The same lists are in the new Android app (lib/core/rules/role_ideas.dart).
export const ROLE_WORDS: Record<string, string> = {
  admin: 'Owner or administrator: everything, always',
  manager: 'Runs the pharmacy: everything except settings',
  pharmacist: 'Dispenses, refunds, manages medicines and prices, receives stock, sees reports',
  dispenser: 'Serves customers and prepares sales; where the cashier desk is on, sends them to the cashier',
  cashier: 'Sells and takes the money; where the cashier desk is on, is paid for the sales others send',
  storekeeper: 'Receives, counts and moves stock; does not sell',
  accountant: 'Expenses, banks, payroll and reports; does not sell or change stock',
  supervisor: "Sells, refunds, approves, checks everyone's cash and closes the day",
  'wholesale-seller': 'Sells wholesale, gives discounts and quotations',
};
export const ROLE_IDEAS: { id: string; name: string; permissions: string[] }[] = [
  { id: 'storekeeper', name: 'Storekeeper', permissions: ['dashboard', 'inventory.view', 'medicines.manage', 'stock.receive', 'stock.count', 'transfers', 'suppliers', 'chat'] },
  { id: 'accountant', name: 'Accountant', permissions: ['dashboard', 'dashboard.sales', 'finance', 'payroll', 'reports', 'sales.view', 'shifts.all', 'shifts.expected', 'branches.view', 'audit', 'chat'] },
  { id: 'supervisor', name: 'Supervisor', permissions: ['dashboard', 'dashboard.sales', 'pos.sell', 'pos.pay', 'pos.discount', 'sales.view', 'sales.refund', 'shifts', 'shifts.all', 'shifts.expected', 'approve', 'day.close', 'customers', 'prescriptions', 'inventory.view', 'chat'] },
  { id: 'wholesale-seller', name: 'Wholesale seller', permissions: ['pos.wholesale', 'pos.pay', 'pos.discount', 'proformas', 'shifts', 'customers', 'inventory.view', 'chat'] },
];
