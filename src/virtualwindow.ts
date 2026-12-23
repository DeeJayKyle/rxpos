// Which rows of a long list are worth drawing (src/virtualrows.tsx). Pure, so the tests can run it.

/** A list this long or shorter is drawn whole: windowing only pays for itself on long ones */
export const WHOLE = 100;
export const OVERSCAN = 6;

/**
 * The rows to draw: from the first one touching the screen to the last, some spare rows on each side, and any pinned
 * row (the one with the keyboard's cursor or an input being typed in), so scrolling never takes it away.
 * heights: measured heights by row number; est: the height of a row not measured yet; top: how far the screen's top is
 * below the list's top (negative while the list starts lower); view: the screen's height.
 * → segments in order: { rows: [from, to] } or { space: height }
 */
export function windowSegments(count: number, heights: Map<number, number>, est: number, top: number, view: number, pins: number[] = [], overscan = OVERSCAN): ({ rows: [number, number] } | { space: number })[] {
  const h = (i: number) => heights.get(i) ?? est;
  let a = 0, y = 0;
  while (a < count - 1 && y + h(a) <= top) y += h(a++);
  let b = a, z = y;
  while (b < count && z < top + view) z += h(b++);
  a = Math.max(0, a - overscan); b = Math.min(count, Math.max(b, a + 1) + overscan);
  // the rows above are one empty row whatever their number: starting on an even one keeps the striped background in step
  if (a % 2) a--;
  const parts: [number, number][] = [[a, b]];
  for (const p of [...new Set(pins)]) if (p >= 0 && p < count && (p < a || p >= b)) parts.push([p, p + 1]);
  parts.sort((x, w) => x[0] - w[0]);
  const out: ({ rows: [number, number] } | { space: number })[] = [];
  let at = 0;
  const gap = (from: number, to: number) => { let s = 0; for (let i = from; i < to; i++) s += h(i); if (s > 0) out.push({ space: s }); };
  for (const [from, to] of parts) { gap(at, from); out.push({ rows: [from, to] }); at = to; }
  gap(at, count);
  return out;
}
