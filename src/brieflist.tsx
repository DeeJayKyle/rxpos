// 1.62: a long report table on a phone starts as its first five rows, name and main figure; one tap shows the whole table.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ListCollapse, Table2 } from 'lucide-react';
import { useWide } from './tablekit.tsx';

const FEW = 5;
/** full: show the whole table (always on wider screens and for short tables); bar: the five rows, or the way back */
export function useBrief(on: boolean, rows: any[], name: string, value: string, nameOf: (r: any) => ReactNode, valueOf: (r: any) => ReactNode) {
  const wide = useWide(761);
  const [open, setOpen] = useState(false);
  if (!on || wide || rows.length <= FEW) return { full: true, bar: null };
  if (open) return { full: true, bar: <button data-act="view" type="button" className="btn sm ghost brief-btn no-print" onClick={() => setOpen(false)}><ListCollapse size={16} />Show the short list</button> };
  return { full: false, bar: (
    <div className="brief no-pdf" data-testid="brief">
      <div className="brief-head"><span>{name}</span><span>{value}</span></div>
      <ol>{rows.slice(0, FEW).map((r, i) => <li key={i}><span>{nameOf(r)}</span><strong>{valueOf(r)}</strong></li>)}</ol>
      <button data-act="view" type="button" className="btn ghost brief-btn" onClick={() => setOpen(true)}><Table2 size={16} />Show the full table ({rows.length.toLocaleString()})</button>
    </div>) };
}
