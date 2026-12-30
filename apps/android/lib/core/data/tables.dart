// Every kind of record the cloud sends or takes, by its table name, in the order of src/store.tsx TABLES (cases/access.json).
const recordTables = [
  'products', 'formulations', 'customers', 'suppliers', 'sales', 'proformas', 'purchases', 'movements',
  'prescriptions', 'expenses', 'expenseCategories', 'banks', 'bankTx', 'loans', 'payments', 'users', 'batches',
  'branches', 'transfers', 'audit', 'purchaseOrders', 'roles', 'messages', 'shifts', 'license', 'events', 'tempLogs',
  'catalogHidden', 'quizResults', 'stockCounts', 'countItems', 'supplierReturns', 'chatMarks', 'chatPins',
  'chatReads', 'drafts', 'anomalies', 'dayCloses', 'counters', 'insurers', 'employees', 'attendance',
  'salaryAdvances', 'payrolls', 'reportSchedules', 'notes', 'bankMatches', 'recalls', 'cashMoves', 'missedSales',
  'vouchers', 'homeDeliveries', 'priceChanges', 'prefs', 'fiscal',
];
