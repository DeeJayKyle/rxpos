// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.40.0',
  items: [
    { text: 'More of the same batch at a new price: the batch\'s cost becomes the mix of the stock left and the new units, so sales keep a true profit', to: '/add-stock' },
    { text: 'Each sale is costed from the batch it was sold from, at that delivery\'s cost price', to: '/reports' },
    { text: 'Boxes are received as boxes: a box price is never taken as the cost of one tablet', to: '/add-stock' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
