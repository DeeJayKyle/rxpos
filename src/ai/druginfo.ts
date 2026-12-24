// What the AI said about medicines (ingredients, interactions), kept on this device so the same question is answered at
// once and without internet: in the on-device database on the Windows and Android apps, in memory on the web
// (src/webpolicy.ts, through src/idb.ts). Medicine names only: no patient, no sale. An answer from a Google search
// (sources given) is shown but never kept, as Google's terms ask.
import { idbDel, idbGet, idbSet } from '../idb.ts';
import { aiDrugInfo } from '../cloud.ts';

const KEEP_MS = 180 * 864e5;
export const infoKey = (mode: string, drugs: string[]) => `ai:drug:${mode}:${[...new Set(drugs.map((d) => String(d).toLowerCase().replace(/\s+/g, ' ').trim()).filter(Boolean))].sort().join('+')}`;

export async function drugInfo(cfg: any, mode: 'info' | 'interactions', drugs: string[], ask: typeof aiDrugInfo = aiDrugInfo) {
  const key = infoKey(mode, drugs);
  const kept = await idbGet(key).catch(() => null);
  if (kept?.v && Date.now() - kept.at < KEEP_MS) return { ...kept.v, cached: true };
  if (kept) await idbDel(key).catch(() => {});
  const v = await ask(cfg, mode, drugs);
  if (!v.sources?.length) await idbSet(key, { at: Date.now(), v }).catch(() => {});
  return v;
}
