// Older history from the cloud, for a page whose dates go back before this device's window (faster sync, stage 4:
// docs/SYNC-HISTORY-WINDOW.md). The records are fetched for the page only and never stored; a record this device
// already holds wins (it may be newer). Without a window, or for dates inside it, nothing is fetched and the page
// uses the device's own records exactly as before.
import { asKept } from './custmerge.ts';
import { showDate } from './showdate.ts';
import { useEffect, useMemo, useState } from 'react';
import { LIVE_CLOUD, OWN_SITES } from './cloud.ts';
import { freshCfg } from './session.ts';

const base = (url: any) => { const u = String(url).replace(/\/+$/, ''); return OWN_SITES.includes(u) ? LIVE_CLOUD : u; };

/** Every record of table t dated in [from, to) from the cloud (paged). `has`: only records whose text holds this id
 * (a batch, a medicine), so a recall doesn't fetch every sale; a hub that doesn't know it sends them all. */
export async function fetchOlder(cfg: any, t: any, from: any, to: any, has = '') {
  const out = [];
  let after = 0;
  for (let n = 0; n < 200; n++) {
    const res = await fetch(base(cfg.url) + '/api/history', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await freshCfg(cfg)).key }, body: JSON.stringify({ t, from, to, after, deviceId: cfg.deviceId, ...(has ? { has } : {}) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(j.records)) throw new Error(j.error || `Cloud replied ${res.status}`);
    out.push(...j.records);
    if (!j.more) break;
    after = j.after;
  }
  return out;
}

// The last few answers, kept while the app is open: going back to the dashboard doesn't fetch a year again. Only for ten
// minutes, and only in memory (older records are never stored on the device).
const KEEP_MS = 10 * 60000, KEEP = 4;
const kept = new Map<string, { at: number; recs: any }>();
const recall = (key: string) => { const k = kept.get(key); if (k && Date.now() - k.at < KEEP_MS) return k.recs; kept.delete(key); return null; };
const remember = (key: string, recs: any) => { kept.delete(key); kept.set(key, { at: Date.now(), recs }); while (kept.size > KEEP) kept.delete(kept.keys().next().value as string); };

/**
 * The page's database with the older records of `tables` added when `from` (YYYY-MM-DD) is before the window start:
 * { db, state: 'local' | 'loading' | 'cloud' | 'offline', W }. `from` empty means "from the beginning". `has`: ids the
 * records must mention (one of them is enough); [] asks for nothing yet.
 */
export function useOlderHistory(db: any, syncCfg: any, from: any, tables: any[], has: string[] | null = null) {
  const W = db?._window?.W || '';
  const need = !!W && (!from || from < W) && !!syncCfg?.key && !(has && !has.length);
  const key = need ? `${from || ''}|${W}|${tables.join(',')}|${(has || []).join(',')}|${syncCfg.tenantId || ''}|${String(syncCfg.key).slice(-12)}` : '';
  const [got, setGot] = useState<{ key: string; recs: any; error: string }>({ key: '', recs: null, error: '' });
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    const before = recall(key);
    if (before) { setGot({ key, recs: before, error: '' }); return undefined; }
    (async () => {
      try {
        const recs: Record<string, any> = {};
        await Promise.all(tables.map(async (t: any) => {
          const lists = await Promise.all((has || ['']).map((x) => fetchOlder(syncCfg, t, from || '0000-00-00', W, x)));
          recs[t] = lists.length === 1 ? lists[0] : [...new Map(lists.flat().map((r: any) => [String(r.id), r])).values()];
        }));
        remember(key, recs);
        if (live) setGot({ key, recs, error: '' });
      } catch (e: any) { if (live) setGot({ key, recs: null, error: e.message }); }
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    if (!need) return { db, state: 'local', W };
    if (got.key !== key) return { db, state: 'loading', W };
    if (!got.recs) return { db, state: 'offline', W, error: got.error };
    const merged = { ...db };
    for (const t of tables) {
      const have = new Set((db[t] || []).map((r: any) => String(r.id)));
      const older = asKept(t, got.recs[t].filter((r: any) => !have.has(String(r.id))), db._alias || new Map()); // merged clients (1.56)
      if (older.length) merged[t] = [...(db[t] || []), ...older];
    }
    return { db: merged, state: 'cloud', W };
  }, [db, need, key, got, W]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The note a page shows about its older part */
export function olderNote(h: any) {
  if (h.state === 'loading') return `Fetching records before ${showDate(h.W)} from the cloud…`;
  if (h.state === 'offline') return `Records before ${showDate(h.W)} are kept in the cloud: connect to the internet to include them`;
  if (h.state === 'cloud') return `Includes records before ${showDate(h.W)} from the cloud`;
  return '';
}
