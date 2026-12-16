// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.45.0',
  items: [
    { text: 'No sale outside a shift: Charge asks to start one, and signing out asks to close the shift or hold it for later', to: '/pos' },
    { text: 'A morning checklist on the dashboard, expiry by month in Medicines, and a warning when a supplier raises a cost', to: '/' },
    { text: 'Reports → By staff, and the weekly summary ready to send on WhatsApp', to: '/reports' },
    { text: 'This device shows which version really runs, with Repair updates, plus a High contrast switch', to: '/device' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
