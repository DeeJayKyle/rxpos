// Starting a shift and finding one's open shift: the Shifts page and the questions on signing in and out (App.jsx).
import { uid, now, put, audit, MAIN_BRANCH } from './store.tsx';

/** Start a shift for this person at this branch with an opening float (the Shifts page and the sign-in question) */
export function startShift(update: (arg0: (d: any) => void) => any, user: any, branchId: string | undefined, float: any, fmt: (arg0: number) => any) {
  const f = Number(float) || 0;
  return update((d: any) => {
    put(d, 'shifts', { id: uid(), userId: user.id, user: user.name, branchId, openedAt: now(), float: f, date: now() });
    audit(d, user, 'Shift opened', `Float ${fmt(f)}`, branchId);
  });
}
/** This person's open shift at this branch (or undefined) */
export const openShiftOf = (db: any, user: any, branchId: any) => (db.shifts || []).find((s: any) => s.userId === user?.id && !s.closedAt && (s.branchId || MAIN_BRANCH) === branchId);


/** Ask the shift questions on signing in and out? Always for people; a test robot (navigator.webdriver) only when a
 *  test asks for them (rxpos-shift-questions = 1 in sessionStorage, which signing in keeps), so the other suites aren't stopped by the question */
export function shiftQuestions() {
  try { if (sessionStorage.getItem('rxpos-shift-questions') === '1' || localStorage.getItem('rxpos-shift-questions') === '1') return true; } catch { /* blocked */ }
  return !(typeof navigator !== 'undefined' && navigator.webdriver);
}

/** The owner's rule (16 Dec 2026): no sale outside a shift. Whether this person must start one before selling here:
 *  shifts are on for the pharmacy (Features) and they have none open at this branch. A test robot is held to it only
 *  when a test asks (shiftQuestions), as with the questions on signing in and out. */
export const needsShiftToSell = (db: any, user: any, branchId: any, features: any) =>
  !!user?.id && features?.shifts !== false && !openShiftOf(db, user, branchId) && shiftQuestions();
