// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.51.0',
  items: [
    { text: 'Inventory, Medicine List and Quick Edit are one Medicines page: switch between Stock, Details and Edit prices', to: '/inventory' },
    { text: 'Colours, text size, menus and dates are together on the new Appearance page', to: '/appearance' },
    { text: 'Cashiers and dispensers no longer receive cost prices or colleagues’ emails on their devices', to: '/users' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
