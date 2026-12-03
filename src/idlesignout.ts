// 1.31 (the owner's choice, 29 Nov 2026): with the lock screen gone, a shared till stays signed in as the last person.
// The pharmacy can have every till sign itself out after a set idle time (Settings → Alerts & storage → Idle sign-out,
// Off until an administrator picks a time). It never signs out over a sale being rung up or an open dialog (a payment,
// a question): it waits until that is finished and the idle time has passed again. It is a full sign-out, the same as
// Log out (no lock screen comes back): the next person signs in with their own password or quick PIN. A shift stays
// open, held sales stay saved, and the web version never lets unsent changes go: it stays signed in instead.
import { useEffect, useRef } from 'react';

export const IDLE_SIGNOUT_CHOICES = [[0, 'Off'], [15, 'After 15 minutes'], [30, 'After 30 minutes'], [60, 'After 1 hour'], [120, 'After 2 hours'], [240, 'After 4 hours']];

/** The pharmacy's idle sign-out in minutes: 0 = off (the default), else one of the choices above */
export function idleSignOutMinutes(settings: any) {
  const m = Number(settings?.idleSignOut);
  return IDLE_SIGNOUT_CHOICES.some(([c]) => c === m) ? m : 0;
}

/** Something is in progress that a sign-out must not cut: a sale with items in it (POS.jsx sets data-sale-open) or an
 *  open dialog */
export function busyNow(doc = typeof document === 'undefined' ? null : document) {
  if (!doc?.body) return false;
  return doc.body.dataset?.saleOpen === '1' || !!doc.querySelector?.('.modal-bg, [role="dialog"][aria-modal="true"]');
}

/** Whether to sign out now: on, idle for the whole time, and nothing in progress */
export function shouldSignOut({ minutes, idleMs, busy }: any) {
  return minutes > 0 && idleMs >= minutes * 60000 && !busy;
}

/** Sign out (`fire`) after `minutes` without a touch, a click or a key. A PC or phone that slept (timers stop) signs
 *  out as it wakes when the time passed meanwhile. While something is in progress it checks again a minute later. */
export function useIdleSignOut(minutes: any, fire: any) {
  const cb = useRef(fire);
  cb.current = fire;
  useEffect(() => {
    if (!minutes) return undefined;
    let t: number | undefined, last = Date.now(), done = false;
    const ms = minutes * 60000;
    const check = () => {
      if (done) return;
      const idleMs = Date.now() - last;
      if (shouldSignOut({ minutes, idleMs, busy: busyNow() })) { done = true; cb.current(); return; }
      clearTimeout(t);
      t = setTimeout(check, idleMs >= ms ? 60000 : ms - idleMs);
    };
    const arm = () => { last = Date.now(); clearTimeout(t); t = setTimeout(check, ms); };
    const wake = () => { if (document.visibilityState === 'visible') check(); };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    for (const e of evs) window.addEventListener(e, arm, { passive: true, capture: true });
    document.addEventListener('visibilitychange', wake);
    arm();
    return () => { done = true; clearTimeout(t); document.removeEventListener('visibilitychange', wake); for (const e of evs) window.removeEventListener(e, arm, { capture: true }); };
  }, [minutes]);
}
