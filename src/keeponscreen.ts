// A box that opens under a button (the date choices, a page's tip) moves sideways when it would run off the screen.
import { useLayoutEffect } from 'react';

/** How far to move a box that starts at [left] and is [width] wide, so that it stays [edge] inside a window [view] wide. */
export function shiftInto(left: number, width: number, view: number, edge = 8): number {
  const over = left + width - (view - edge);
  if (over <= 0) return left < edge ? edge - left : 0;
  return Math.max(edge - left, -over);
}

export function useKeepOnScreen(ref: any, open: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return undefined;
    const place = () => {
      el.style.left = el.style.right = '';
      // the window's true width: on a phone a box that runs off the side widens the page itself, so the page can't tell
      const v = window.visualViewport;
      const view = Math.min(document.documentElement.clientWidth, v ? Math.round(v.width * v.scale) : Infinity);
      const r = el.getBoundingClientRect(), x = shiftInto(r.left, r.width, view);
      // its place itself, not a shift: the browser counts a shifted box's first place in the page's width too
      if (x) { el.style.left = `${Math.round(el.offsetLeft + x)}px`; el.style.right = 'auto'; }
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [ref, open]);
}
