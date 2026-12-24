// The app's side of the AI helpers (worker/gemini.ts). The AI's key lives in the cloud only; this file holds what to do
// when the AI can't answer: another reader, the search on this device, or "try again later" (src/ai/scans.ts). Nothing
// here saves or sells anything: what the AI read is always shown to a person first.
import { aiScan, aiVision } from '../cloud.ts';

/** The AI can't answer now, but nothing is wrong with the request: no internet, busy, out of today's allowance, not set
 *  up, or an older hub without these routes. A refusal (401, 403, 400) is not one of these. */
export const cantAnswer = (e: any) => !e?.status || [404, 408, 429, 500, 502, 503, 504].includes(e.status);
/** …and is it worth trying the same scan again later? (not when no AI is set up at all) */
export const laterMayWork = (e: any) => !e?.status || [408, 429, 500, 502, 504].includes(e.status);

export type ScanKind = 'invoice' | 'prescription';
type Readers = { scan: typeof aiScan; vision: typeof aiVision };

/**
 * One page read by the first reader that answers: Gemini, then the cloud's other reader. Throws the last error, with
 * `later: true` when trying again later may work.
 */
export async function readPage(cfg: any, kind: ScanKind, image: string, text?: string, readers: Readers = { scan: aiScan, vision: aiVision }) {
  let later: boolean;
  try { return await readers.scan(cfg, kind, image, text); } catch (e: any) { if (!cantAnswer(e)) throw e; later = laterMayWork(e); }
  try { return await readers.vision(cfg, kind, image, text); } catch (e: any) {
    throw Object.assign(e, { later: later || (cantAnswer(e) && laterMayWork(e)) });
  }
}

/**
 * All pages, one after the other. parts: pages already read (a scan carried on later); each finished page is added to
 * it, so a retry never pays for a page twice. → invoice: { lines } · prescription: { prescriber, patient, items }
 */
export async function readScan(cfg: any, kind: ScanKind, pages: string[], texts: string[] = [], { parts = [], onPage, readers }: { parts?: any[]; onPage?: (n: number, of: number) => void; readers?: Readers } = {}) {
  for (let i = parts.length; i < pages.length; i++) {
    onPage?.(i + 1, pages.length);
    parts.push(await readPage(cfg, kind, pages[i]!, texts[i], readers));
  }
  return merged(kind, parts);
}
export const merged = (kind: ScanKind, parts: any[]) => (kind === 'invoice'
  ? { lines: parts.flatMap((r) => r.lines || []) }
  : { patient: '', prescriber: parts.map((r) => r.prescriber).find(Boolean) || '', items: parts.flatMap((r) => r.items || []) });

/** How sure the AI was of a line, for its badge: [level, words]; null when the reader didn't say */
export function confidenceOf(v: any): ['ok' | 'warn' | 'danger', string] | null {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return null;
  const n = Number(v), pct = `${Math.round(n * 100)}%`;
  return n >= 0.85 ? ['ok', `Read clearly ${pct}`] : n >= 0.6 ? ['warn', `Check ${pct}`] : ['danger', `Hard to read ${pct}`];
}

/** A box in fractions of the picture, kept inside it and never smaller than a tenth of it */
export type Box = { x: number; y: number; w: number; h: number };
export function clampBox(b: Box): Box {
  const w = Math.min(1, Math.max(0.1, b.w)), h = Math.min(1, Math.max(0.1, b.h));
  return { w, h, x: Math.min(1 - w, Math.max(0, b.x)), y: Math.min(1 - h, Math.max(0, b.y)) };
}
/** …as whole pixels of a picture */
export const boxPixels = (b: Box, width: number, height: number) => { const c = clampBox(b); return { sx: Math.round(c.x * width), sy: Math.round(c.y * height), sw: Math.max(1, Math.round(c.w * width)), sh: Math.max(1, Math.round(c.h * height)) }; };
