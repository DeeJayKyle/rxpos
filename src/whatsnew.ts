// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.48.0',
  items: [
    { text: 'The till shows which batches to take when a line needs more than one, and can suggest a discount on stock that expires soon (Settings → Receipts & stock)', to: '/pos' },
    { text: '"Verify payment now" asks MTN or Airtel again about a payment that is still waiting', to: '/sales' },
    { text: 'Closing a shift counts MTN and Airtel Money as well as cash, before the expected totals are shown', to: '/shifts' },
    { text: 'A batch sold below zero: see both receipts and put the stock right in one tap', to: '/' },
    { text: 'Faster search at the till and smoother long lists', to: '/pos' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
