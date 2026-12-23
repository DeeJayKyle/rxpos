// Long tables draw only the rows on the screen (23 Dec 2026): about 20 to 30 at a time instead of hundreds, so
// scrolling the medicine list or a year of sales stays smooth. The rows before and after are one empty row each, as
// tall as what they stand for, so the scrollbar is right. Use inside <tbody>:
//   <VirtualRows rows={page.rows} active={lc.active} render={(row, i) => <tr key=…>…</tr>} />
// Printing and the PDF buttons (src/pdf.ts reads the table on the screen) get every row: ALL_ROWS draws them all first.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { WHOLE, windowSegments } from './virtualwindow.ts';

export const ALL_ROWS = 'rxpos-all-rows'; // CustomEvent detail: true to draw every row, false to go back

export function VirtualRows({ rows, render, active = -1, estimate = 56 }: { rows: any[]; render: (row: any, i: number) => any; active?: number; estimate?: number }) {
  const on = rows.length > WHOLE;
  const anchor = useRef<HTMLTableRowElement>(null);
  const heights = useRef(new Map<number, number>());
  const seen = useRef(rows);
  const [view, setView] = useState({ top: 0, height: typeof window === 'undefined' ? 900 : window.innerHeight });
  const [all, setAll] = useState(false);
  const [focus, setFocus] = useState(-1);
  // another search or order: other rows, so their heights are measured again (more of the same list keeps them)
  if (seen.current !== rows) { if (seen.current[0] !== rows[0] || rows.length < seen.current.length) heights.current.clear(); seen.current = rows; }

  useEffect(() => {
    if (!on) return undefined;
    let raf = 0;
    const look = () => {
      raf = 0;
      const body = anchor.current?.parentElement;
      if (!body) return;
      const top = Math.round(-anchor.current!.getBoundingClientRect().top), height = window.innerHeight;
      // redraw once a couple of rows went by, not on every pixel (the spare rows cover the rest)
      setView((v) => (Math.abs(v.top - top) > 80 || v.height !== height ? { top, height } : v));
    };
    const ask = () => { raf ||= requestAnimationFrame(look); };
    const focusin = (e: FocusEvent) => { const tr = (e.target as HTMLElement).closest?.('tr[data-vrow]'); setFocus(tr && tr.parentElement === anchor.current?.parentElement ? Number((tr as HTMLElement).dataset.vrow) : -1); };
    const print = (yes: boolean) => () => flushSync(() => setAll(yes));
    const before = print(true), after = print(false), pdf = (e: any) => print(!!e.detail)();
    window.addEventListener('scroll', ask, { capture: true, passive: true });
    window.addEventListener('resize', ask);
    document.addEventListener('focusin', focusin);
    window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after); window.addEventListener(ALL_ROWS, pdf);
    look();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', ask, { capture: true }); window.removeEventListener('resize', ask); document.removeEventListener('focusin', focusin);
      window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); window.removeEventListener(ALL_ROWS, pdf);
    };
  }, [on]);

  const segments: ReturnType<typeof windowSegments> = on && !all ? windowSegments(rows.length, heights.current, average(heights.current, estimate), view.top, view.height, [active, focus]) : [{ rows: [0, rows.length] as [number, number] }];
  // measure what was drawn: rows are as tall as their text (phones show each as a card)
  useLayoutEffect(() => {
    const body = anchor.current?.parentElement;
    if (!on || !body) return;
    const drawn: number[] = [];
    for (const s of segments) if ('rows' in s) for (let i = s.rows[0]; i < s.rows[1]; i++) drawn.push(i);
    const trs = [...body.children].filter((x) => x !== anchor.current && !x.classList.contains('vspace')) as HTMLElement[];
    drawn.forEach((i, k) => { const tr = trs[k]; if (!tr) return; tr.dataset.vrow = String(i); const h = tr.offsetHeight; if (h) heights.current.set(i, h); });
  });
  if (!on) return <>{rows.map(render)}</>;
  const space = (height: number, key: string, ref?: any) => <tr key={key} ref={ref} className="vspace" aria-hidden="true"><td colSpan={99} style={{ height }} /></tr>;
  const first = segments[0], lead = 'space' in first ? first.space : 0;
  return <>{[space(lead, 'vtop', anchor), ...segments.slice(lead ? 1 : 0).flatMap((s, n) => ('rows' in s ? rows.slice(s.rows[0], s.rows[1]).map((r, k) => render(r, s.rows[0] + k)) : [space(s.space, 'v' + n)]))]}</>;
}
const average = (m: Map<number, number>, d: number) => { if (!m.size) return d; let s = 0; for (const v of m.values()) s += v; return s / m.size; };
