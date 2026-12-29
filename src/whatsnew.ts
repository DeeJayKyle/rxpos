// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.55.0',
  items: [
    { text: 'A delivery saved without its stock is flagged in Purchase History, and a person can put the stock back', to: '/purchases' },
    { text: 'A simpler till: More, beside Charge, shows Proforma, Split pay, labels and drug information, and stays as you leave it', to: '/pos' },
    { text: 'Pages and buttons are colour coded: green saves, blue takes money, yellow changes, red removes', to: '/appearance' },
    { text: 'The dashboard has its four colour cards, monthly sales, sales vs expenses and the top 10 medicines', to: '/' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
