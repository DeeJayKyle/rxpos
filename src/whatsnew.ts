// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.41.0',
  items: [
    { text: 'Closing a shift makes its shift report straight away: view, print or download it as a PDF, any day, from Shifts', to: '/shifts' },
    { text: 'A closed shift is locked: only an administrator, manager or pharmacist can correct its cash count, with a reason kept on the report', to: '/shifts' },
    { text: 'More of the same batch at a new price: the batch takes the cost you just bought it at', to: '/add-stock' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
