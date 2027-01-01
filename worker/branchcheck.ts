// Whose work is it, and do they work at that branch? (1.60) A till sends what was done offline under whoever is signed
// in when the internet returns, so each change names the person who made it (`by`) and the action it belongs to (`g`).
// That person's "Works at" (src/branchrights.ts) decides, not the sender's:
//   a new sale is always kept, and marked for a manager when the branch looks wrong: its money and stock are real;
//   anything else done to a branch the person doesn't work at (a refund, an edit, a count, a delivery…) is refused, the
//   whole action or none of it, and the device goes back to the cloud's copy;
//   an app from before 1.60 names nobody, so its changes to existing records are only marked;
//   by: '' is work for the whole pharmacy (merged medicines, shifts rebuilt) or records sent again: not checked.
// A claim made after the person's branches last changed is refused; an earlier one is only marked (they worked there then).
import { BRANCH_TABLES, branchOf } from '../src/branchrights.ts';

export type Person = { id: string; name: string; role: string; branchIds?: string[]; updatedAt?: string };
export interface BranchMark { ch: any; branch: string; person: Person; newSale: boolean }

/** The branches of a change (its record now, and the stored one) where this person doesn't work */
export function foreignBranch(person: Person | null | undefined, rec: any, old: any, branches: Set<string>): string {
  if (!person || person.role === 'admin' || !Array.isArray(person.branchIds)) return '';
  const own = person.branchIds.filter((b) => branches.has(b));
  if (!own.length) return '';
  for (const r of [old, rec]) if (r && !own.includes(branchOf(r))) return branchOf(r);
  return '';
}

export const groupOf = (ch: any): string => (typeof ch?.g === 'string' && ch.g && ch.g.length <= 64 ? ch.g : `${ch?.t}|${ch?.id}`);
export const isNewSale = (ch: any, old: any) => ch.t === 'sales' && !ch.deleted && !old && !ch.rec?.returnOf;

/** The actions that hold a new sale: never refused for the branch or a closed day */
export function saleGroups(changes: any[], old: (ch: any) => any): Set<string> {
  const sales = new Set<string>(), touched = new Set<string>(), taken = new Set<string>();
  for (const ch of changes) {
    const g = groupOf(ch);
    if (ch.t === 'sales') { touched.add(g); if (isNewSale(ch, old(ch))) sales.add(g); }
    if (ch.t === 'movements' && ch.rec?.type === 'Sale' && !old(ch)) taken.add(g);
  }
  // a sale refunded before it was ever sent: its first stock lines come without it, and are as real
  for (const g of taken) if (!touched.has(g)) sales.add(g);
  return sales;
}

/** What to refuse (whole actions) and what to mark. `sender` is the signed-in person, for apps that name nobody. */
export function branchVerdicts(changes: any[], { old, people, sender, branches }: { old: (ch: any) => any; people: Map<string, Person>; sender: string; branches: Set<string> }) {
  const refuse = new Map<string, string>(), marks: BranchMark[] = [];
  if (branches.size < 2) return { refuse, marks };
  const kept = saleGroups(changes, old);
  for (const ch of changes) {
    if (!BRANCH_TABLES.has(ch.t) || ch.by === '') continue;
    const named = typeof ch.by === 'string', before = old(ch);
    const person = people.get(named ? ch.by : sender);
    const branch = foreignBranch(person, ch.deleted ? null : ch.rec, before, branches);
    if (!branch || !person) continue;
    const g = groupOf(ch);
    if (named && !kept.has(g) && !(person.updatedAt && person.updatedAt > ch.at)) { refuse.set(g, branch); continue; }
    if (named ? ch.t !== 'movements' : before && ch.t !== 'drafts') marks.push({ ch, branch, person, newSale: isNewSale(ch, before) });
  }
  return { refuse, marks: marks.filter((m) => !refuse.has(groupOf(m.ch))) };
}
