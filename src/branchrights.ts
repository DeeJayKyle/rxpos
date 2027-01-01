// Who works at which branch. A person's record lists the branches they work at (`branchIds`); one saved before that has
// only a home branch (`branchId`), which is where they start but never kept them from another one. An administrator works
// at every branch. Seeing another branch is a right of its own ("See all branches"); changing anything there needs working
// there (the store checks every save). The new Android app has the same rules (lib/core/rules/branch_rights.dart).
const MAIN = 'main';
export const branchOf = (r: any): string => String(r?.branchId || MAIN);

/** The tables whose records belong to one branch: only someone working there saves them */
export const BRANCH_TABLES = new Set(['sales', 'movements', 'purchases', 'purchaseOrders', 'supplierReturns', 'stockCounts', 'countItems', 'shifts', 'cashMoves', 'dayCloses',
  'drafts', 'homeDeliveries', 'tempLogs', 'missedSales']);

/** Where a person may work: the branches ticked for them that still exist, else any */
export function branchesFor(user: any, branches: any[]): any[] {
  if (!user || user.role === 'admin' || !Array.isArray(user.branchIds)) return branches;
  const own = branches.filter((b) => user.branchIds.includes(b.id));
  return own.length ? own : branches;
}
/** Something to ask after signing in: more than one branch to work at, or a device set to one that isn't theirs */
export function mustChooseBranch(user: any, branches: any[], device: string): boolean {
  if (!user || branches.length < 2) return false;
  const may = branchesFor(user, branches);
  return may.length > 1 || (may.length === 1 && may[0].id !== device);
}
/** The one offered first: this device's when they work there, else their home branch */
export function suggestedBranch(user: any, branches: any[], device: string): string {
  const may = branchesFor(user, branches).map((b) => b.id);
  return may.includes(device) ? device : may.includes(user?.branchId) ? user.branchId : may[0] || device;
}
/** The other branch a change touches (its id), or '' when it touches only [here] */
export function otherBranchOf(change: { puts: { t: string; rec: any }[]; dels: { t: string; id: string }[] }, prev: any, here: string): string {
  const at = (r: any) => (r && branchOf(r) !== here ? branchOf(r) : '');
  const before = (t: string, id: string) => (prev?.[t] || []).find((r: any) => String(r.id) === id);
  for (const { t, rec } of change.puts) if (BRANCH_TABLES.has(t)) { const x = at(rec) || at(before(t, String(rec.id))); if (x) return x; }
  for (const { t, id } of change.dels) if (BRANCH_TABLES.has(t)) { const x = at(before(t, id)); if (x) return x; }
  return '';
}
