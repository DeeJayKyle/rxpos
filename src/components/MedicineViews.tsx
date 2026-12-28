// One Medicines page with three views (2026-12 audit: Inventory, Medicine List and Quick Edit were three lists of the same
// medicines): what is in stock, the medicines' details, and prices edited in bulk. Each keeps its own address, so
// links, pins and shortcuts still work; what is typed in the search box goes along to the next view.
import { useLocation, useNavigate } from 'react-router-dom';
import { Boxes, Pill, PencilRuler } from 'lucide-react';
import { useStore } from '../store.tsx';
import { ask } from '../feedback.tsx';

const VIEWS: [string, string, any, string[]][] = [
  ['/inventory', 'Stock', Boxes, ['inventory.view']],
  ['/medicines', 'Details', Pill, ['inventory.view']],
  ['/quick-edit', 'Edit prices', PencilRuler, ['medicines.manage', 'prices.edit', 'costs.edit']],
];

/** q: what is typed in this view's search · unsaved: changes that leaving would lose */
export default function MedicineViews({ q = '', unsaved = 0 }: { q?: string; unsaved?: number }) {
  const { can } = useStore();
  const navigate = useNavigate();
  const here = useLocation().pathname;
  const mine = VIEWS.filter(([, , , perms]) => perms.some((p) => can(p)));
  if (mine.length < 2) return null;
  const open = async (to: string) => {
    if (to === here) return;
    if (unsaved && !(await ask({ title: `Leave ${unsaved} unsaved change${unsaved === 1 ? '' : 's'}?`, message: 'What you typed here is not saved yet. Save it first, or leave without it.', confirmText: 'Leave without saving', cancelText: 'Stay', danger: true }))) return;
    navigate(to, { state: { q } });
  };
  return (
    <div className="seg medicine-views" role="radiogroup" aria-label="Medicines view">
      {mine.map(([to, label, Icon]) => <button key={to} type="button" role="radio" aria-checked={to === here} className={to === here ? 'on' : ''} onClick={() => open(to)}><Icon size={15} aria-hidden="true" />{label}</button>)}
    </div>
  );
}
