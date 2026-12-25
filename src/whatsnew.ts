// What's new (UI batch 3, B8): the highlights of the latest release, shown once on each device after an update as a
// small card on the dashboard. Kept next to the release notes (docs/RELEASE-NOTES.md): when a release is written up,
// its highlights go here too.
export const WHATS_NEW = {
  version: '1.49.1',
  items: [
    { text: 'Closing RxPOS on Windows asks first, then backs up to the cloud before it exits', to: '/device' },
    { text: 'On Windows, RxPOS opens in full screen over the taskbar; Minimise (top right) shows the taskbar', to: '/device' },
    { text: 'New, for pharmacies with a cashier: the dispenser gives a token, only the cashier takes the payment, then the dispenser hands over. Ask your RxPOS provider to add the Cashier desk', to: '/pos' },
    { text: 'Windows PCs with an older install update by themselves again', to: '/device' },
  ],
};

/** Whether to show the card: the list's release is newer than the one this device last saw. A device that never saw
 *  one shows it only if it was already in use (sales before today): a new pharmacy has nothing "new" to be told. */
export function whatsNewDue(lastSeen: string, { usedBefore }: any) {
  if (lastSeen === WHATS_NEW.version) return false;
  if (!lastSeen) return !!usedBefore;
  return true;
}
