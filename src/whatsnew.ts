// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.56.0',
  items: [
    { text: 'A tidier menu: Buying holds deliveries, reorder and suppliers; Money holds expenses, banks and debts; Sales History is under Sell', to: '/' },
    { text: 'Tidier pages: tools in one row beside the title, one Download button, and forms that open when you need them', to: '/appearance' },
    { text: 'A client saved twice can be merged by a manager, with their debt and history together, and separated again', to: '/customers' },
    { text: 'All branches on one screen: sales, cash, stock and who is working', to: '/branches' },
    { text: 'Ask another branch for stock; they send it or say why not', to: '/transfers' },
    { text: 'A text when a medicine you chose runs low, a cashier desk report, and home deliveries', to: '/settings' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
