// Tells people about the cashier desk wherever they are in RxPOS: the dispenser hears and sees their token PAID (or sent
// back), and whoever accepts payments hears a new token arrive.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../store.tsx';
import { useDesk } from '../usedesk.ts';
import { popup, closePopup, playSound } from '../notify.tsx';

export default function DeskWatcher({ onCount }: any) {
  const { user, fmt, can, branchId } = useStore();
  const desk = useDesk();
  const todo = (can('pos.pay') ? desk.waiting.length : 0) + desk.paid.filter((x) => x.token.userId === user?.id).length;
  useEffect(() => { onCount(todo); }, [todo, onCount]);
  // on a till or the desk page itself the lists show it: only the sound there, so no notice covers the Charge button
  const shown = /^\/(pos|cashier)/.test(useLocation().pathname);
  const seen = useRef<{ who: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!desk.on || !user?.id) { seen.current = null; return; }
    const who = `${user.id}|${branchId}`;
    const facts: [string, any][] = [
      ...desk.paid.filter((x) => x.token.userId === user.id && x.sale.cashier !== user.name).map((x): [string, any] => ['paid|' + x.token.id, { title: `${x.token.token} is PAID`, body: `${fmt(x.sale.total)} to ${x.sale.cashier}. Hand over the medicine.` }]),
      ...desk.returned.filter((t) => t.userId === user.id).map((t): [string, any] => ['back|' + t.id, { title: `${t.token} was sent back`, body: t.returnedWhy || `By ${t.returnedBy || 'the cashier'}` }]),
      ...(can('pos.pay') ? desk.waiting.filter((t) => t.userId !== user.id).map((t): [string, any] => ['wait|' + t.id, { title: `${t.token} to pay: ${fmt(t.total)}`, body: `From ${t.userName}` }]) : []),
    ];
    const first = seen.current?.who !== who; // signing in tells nothing: the lists show what is already there
    const known = first ? new Set<string>() : seen.current!.ids;
    if (!first) for (const [id, p] of facts) if (!known.has(id)) { if (shown) playSound('message'); else popup({ id: 'desk-' + id, sound: 'message', tone: id.startsWith('back') ? 'warn' : 'info', ...p, to: '/cashier' }); }
    for (const id of known) if (shown || !facts.some(([x]) => x === id)) closePopup('desk-' + id);
    seen.current = { who, ids: new Set(facts.map(([id]) => id)) };
  }, [desk, user, branchId, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
