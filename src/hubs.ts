// The menu's shared entries (recommendation 13, 1.44 walk-through): kept apart from App.tsx so tests and other parts
// can read them. [menu name, icon, pages]
import { ClipboardPlus, BookMarked, Pill, PackagePlus, CalendarClock, Archive, Building2, Users, MessagesSquare, NotebookPen, Wallet, BarChart3, MonitorSmartphone, Settings as SettingsIcon } from 'lucide-react';

/** Pages that share one menu entry and show as tabs on one page: [menu name, icon, pages]. The entry opens the first
 *  page this person may use; the tabs show only the pages they may use. */
export const HUBS: any[] = [
  ['Prescriptions', ClipboardPlus, ['/prescriptions', '/scan']],
  ['Drug Information', BookMarked, ['/drug-info', '/quiz']],
  ['Medicines', Pill, ['/inventory', '/medicines', '/quick-edit', '/stock-card', '/formulations', '/kits', '/import']],
  // 1.44 walk-through (the owner's request, 16 Dec 2026): fewer menu entries, related pages as tabs on one page
  // 30 Dec 2026 (approved by the owner): all buying under one entry, and all money under one
  ['Buying', PackagePlus, ['/add-stock', '/purchases', '/returns', '/reorder', '/suppliers']],
  ['Expiry & Checks', CalendarClock, ['/expiry', '/stock-count', '/controlled', '/storage']],
  ['Shelves & Labels', Archive, ['/shelves', '/labels']],
  ['Branches', Building2, ['/branches', '/transfers']],
  ['Customers', Users, ['/customers', '/insurers', '/loyalty']],
  ['Messages', MessagesSquare, ['/chat', '/messages', '/reminders']],
  ['Notes & Calendar', NotebookPen, ['/notes', '/calendar']],
  ['Money', Wallet, ['/expenses', '/expense-categories', '/payroll', '/cash-book', '/banks', '/bank-tx', '/debtors', '/creditors', '/loans']],
  ['Reports', BarChart3, ['/reports', '/weekly', '/audit']],
  ['Settings', SettingsIcon, ['/settings', '/users']],
  ['This Device', MonitorSmartphone, ['/device', '/appearance']],
];

/** Pages that are views of another page (2026-12 audit): they open under its tab and menu entry, with no tab of their own */
export const VIEW_OF: Record<string, string> = { '/medicines': '/inventory', '/quick-edit': '/inventory', '/expense-categories': '/expenses' };
