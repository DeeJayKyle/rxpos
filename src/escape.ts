// Escape always closes (1.46): pop-ups (Modal, dialogs) close themselves on Escape (src/focustrap.ts). This catches the
// rest: any open menu or panel whose button says it is open (aria-expanded) is closed by Escape, the newest first,
// a moment after the key so that a menu that already closed itself is not opened again.
const OPEN = ['[aria-haspopup][aria-expanded="true"]', '.cc-btn', 'button[title="Theme"]', 'button[title="Notifications"]', '.help-btn', '.help-q',
  '.branch-btn', '.tool-btn', '.filters-btn', '[aria-label="Page actions"]', '.wl-menu-btn'].map((s) => (s.includes('aria-expanded') ? s : s + '[aria-expanded="true"]')).join(', ');

export function openToggles(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(OPEN)].filter((b) => b.offsetParent !== null || b.getClientRects().length > 0);
}

let started = false;
export function startEscape() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    if (document.querySelector('.modal-bg')) return; // the pop-up on top deals with it
    const before = openToggles();
    if (!before.length) return;
    setTimeout(() => {
      const still = openToggles().filter((b) => before.includes(b));
      const last = still[still.length - 1];
      if (last) { last.click(); last.focus?.(); }
    }, 0);
  });
}
