// Which branch to work at: asked once after signing in when a person works at more than one (or this device is set to one
// that isn't theirs), and again from the branch at the top of the screen. Everything they record then goes there.
import React, { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { useStore } from '../store.tsx';
import { Modal } from '../ui.tsx';
import { toast } from '../feedback.tsx';
import { branchesFor, mustChooseBranch, suggestedBranch } from '../branchrights.ts';
import { shiftQuestions } from '../shiftstart.ts';

const askedKey = (id: any) => 'rxpos-branch-asked:' + id;
/** Still to be asked where they work (the question about the shift waits for it) */
export function branchToAsk(me: any, branches: any[], here: string): boolean {
  // like the shift question, not asked of an automated browser unless a test wants it; a device set to a branch that isn't
  // theirs is always asked
  if (!mustChooseBranch(me, branches, here)) return false;
  if (!branchesFor(me, branches).some((b) => b.id === here)) return true;
  if (!shiftQuestions()) return false;
  try { return sessionStorage.getItem(askedKey(me.id)) !== '1'; } catch { return false; }
}

export function BranchChoice({ open, onClose, onChosen }: { open: boolean; onClose: () => void; onChosen: () => void }) {
  const { db, user, branchId, setBranchId } = useStore();
  const me = db.users.find((u: any) => u.id === user?.id) || user;
  const must = branchToAsk(me, db.branches, branchId);
  const may = branchesFor(me, db.branches);
  const [pick, setPick] = useState('');
  useEffect(() => { if (!open && !must) setPick(''); }, [open, must]);
  if (!user || (!open && !must)) return null;
  const chosen = pick || suggestedBranch(me, db.branches, branchId);
  const go = () => {
    try { sessionStorage.setItem(askedKey(me.id), '1'); } catch { /* blocked */ }
    if (chosen !== branchId) { setBranchId(chosen); toast(`You now work at ${db.branches.find((b: any) => b.id === chosen)?.name}`); }
    onChosen(); onClose();
  };
  const stay = () => (must ? go() : onClose()); // closing the first question takes the branch offered
  return (
    <Modal title={must ? 'Which branch are you working at?' : 'Work at another branch'} onClose={stay}>
      <p className="muted">Sales, stock and cash you record go to the branch you choose. You can change it at the top of the screen.</p>
      <div className="branch-choice" role="radiogroup" aria-label="Branch">
        {may.map((b: any) => (
          <button data-act="page" key={b.id} type="button" role="radio" aria-checked={chosen === b.id} data-branch={b.id} className={'btn' + (chosen === b.id ? ' primary' : ' ghost')} onClick={() => setPick(b.id)}>
            <Building2 size={16} aria-hidden="true" />{b.name}{b.id === branchId ? <small> · this device now</small> : null}
          </button>
        ))}
      </div>
      <div className="form-actions">{!must && <button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button>}<button data-act="go" type="button" className="btn primary" onClick={go}>Work here</button></div>
    </Modal>
  );
}
