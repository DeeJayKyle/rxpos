// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.44.0',
  items: [
    { text: 'The RxPos Pro look: a navy menu with a gold edge, four colour figure cards, frosted pop-ups and smooth motion. This device → Look switches back to Clinic', to: '/device' },
    { text: 'New on the dashboard: what needs a look, sales by staff with the day\'s target, and who is in today', to: '/' },
    { text: 'Open a medicine in Inventory to see its expiry timeline, margin and supplier price trend', to: '/inventory' },
    { text: 'A tidier menu: related pages are now tabs on one page (Add Stock, Expiry & Checks, Customers, Cash & Banks, Debts & Loans)', to: '/add-stock' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
