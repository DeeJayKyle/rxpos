// Scans waiting to be read (23 Dec 2026): no internet, or the AI's allowance for the day is used up. The pictures wait
// on the device, are read when the AI answers again, and then wait for a person to check them; nothing goes into stock
// or a sale by itself. The Windows and Android apps keep them in the on-device database, sealed (src/idb.ts SEALED,
// prefix "ai:scan:"); the web version keeps them in memory for this visit only (src/webpolicy.ts). A prescription is
// already cropped to the medicines before it gets here. Read or not, a scan is forgotten after 7 days.
import { idbDel, idbGet, idbKeys, idbSet } from '../idb.ts';
import { merged, readScan } from './client.ts';
import type { ScanKind } from './client.ts';

export const MAX_WAITING = 12;
const KEEP_MS = 7 * 864e5;
export const SCANS_EVENT = 'rxpos:ai-scans';
export type Scan = { id: string; kind: ScanKind; pages: string[]; texts: string[]; parts: any[]; at: number; by: string; tries: number; state: 'waiting' | 'ready' | 'failed'; error?: string };

const prefix = (tenant: any) => `ai:scan:${tenant || 'device'}:`;
const tell = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(SCANS_EVENT)); };

/** This pharmacy's scans on this device, oldest first; those over 7 days old are dropped */
export async function scans(tenant: any): Promise<Scan[]> {
  const keys = (await idbKeys()).filter((k: any) => String(k).startsWith(prefix(tenant)));
  const out: Scan[] = [];
  for (const k of keys) {
    const s = await idbGet(k).catch(() => null);
    if (!s || Date.now() - s.at > KEEP_MS) await idbDel(k).catch(() => {}); else out.push(s);
  }
  return out.sort((a, b) => a.at - b.at);
}
export async function keepScan(tenant: any, s: { kind: ScanKind; pages: string[]; texts?: string[]; parts?: any[]; by?: string }): Promise<Scan> {
  if ((await scans(tenant)).length >= MAX_WAITING) throw new Error(`${MAX_WAITING} scans are already waiting on this device. Check or remove some first.`);
  const rec: Scan = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), kind: s.kind, pages: s.pages, texts: s.texts || [], parts: s.parts || [], at: Date.now(), by: s.by || '', tries: 0, state: 'waiting' };
  await idbSet(prefix(tenant) + rec.id, rec);
  tell();
  return rec;
}
export async function dropScan(tenant: any, id: string) { await idbDel(prefix(tenant) + id); tell(); }
/** What a scan that was read says, for the person to check */
export const scanResult = (s: Scan) => merged(s.kind, s.parts);

let busy = false;
/** Read what is waiting, oldest first; stops at the first "not now" (or a sign-in to renew). → how many became ready to check */
export async function readWaiting(cfg: any, read: typeof readScan = readScan): Promise<number> {
  if (busy || !cfg?.url || !cfg?.key || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 0;
  busy = true;
  let ready = 0;
  try {
    for (const s of await scans(cfg.tenant)) {
      if (s.state !== 'waiting') continue;
      let stop = false;
      const next: Scan = { ...s, parts: [...s.parts], tries: s.tries + 1 };
      try { await read(cfg, s.kind, s.pages, s.texts, { parts: next.parts }); next.state = 'ready'; next.pages = []; next.texts = []; ready++; } catch (e: any) {
        next.error = String(e.message || e).slice(0, 200);
        if (e.later || e.status === 401) stop = true; else next.state = 'failed';
      }
      // removed by the person while it was being read: it stays removed
      if (await idbGet(prefix(cfg.tenant) + s.id).catch(() => null)) await idbSet(prefix(cfg.tenant) + s.id, next);
      if (stop) break;
    }
  } finally { busy = false; }
  if (ready) tell();
  return ready;
}
