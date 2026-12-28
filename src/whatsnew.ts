// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.50.0',
  items: [
    { text: 'Batch recall now finds every sale of the batch, however old, with a list of people to call', to: '/controlled' },
    { text: 'The stock card and controlled drugs register count from the right balance; long dashboard periods and customer totals include older sales', to: '/stock-card' },
    { text: 'At the till: click a quantity and type the new one. Large cash sales are asked about once', to: '/pos' },
    { text: 'Cash book: tick lines against the bank statement, and a download for your accountant', to: '/cash-book' },
    { text: 'RxPOS asks before it saves an unusual date or amount, or a payment above what is owed', to: '/debtors' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
