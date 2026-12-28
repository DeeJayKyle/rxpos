// A medicine's movements at one branch with the balance after each (the controlled drugs register, the stock card).
// 2026-12 audit, fault 2: a device that keeps only recent history (db._window) started the count at 0, so the running
// balance was wrong by everything that happened before. It now starts from the cloud's brought-forward balance, shown
// as the first line. When the older movements were fetched for the page (`whole`), the count starts at 0 again.
const MAIN = 'main'; // store.tsx MAIN_BRANCH (kept here so this module has no React in it)
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export const OPENING = 'Balance brought forward';

/** What this device's window says was in stock at its start, for one medicine at one branch */
export const openingOf = (db: any, productId: string, branchId = MAIN) =>
  round((db?._window?.stock || []).reduce((a: number, b: any) => (b.product === productId && (b.branch || MAIN) === branchId ? a + (Number(b.qty) || 0) : a), 0));

/** The lines, oldest first, each with `bal`; the first is the balance brought forward on a device with a window */
export function stockLedger(db: any, { productId, branchId = MAIN, whole = false }: { productId: string; branchId?: string; whole?: boolean }) {
  const W = db?._window?.W && !whole ? String(db._window.W) : '';
  let bal = W ? openingOf(db, productId, branchId) : 0;
  const lines = (db?.movements || [])
    .filter((m: any) => m.productId === productId && (m.branchId || MAIN) === branchId && (!W || String(m.date || '') >= W))
    .sort((a: any, b: any) => String(a.date || '').localeCompare(String(b.date || '')))
    .map((m: any) => ({ ...m, bal: (bal = round(bal + (Number(m.qty) || 0))) }));
  if (!W) return lines;
  return [{ id: 'opening', opening: true, date: W, type: OPENING, ref: '', user: '', qty: 0, bal: openingOf(db, productId, branchId) }, ...lines];
}
