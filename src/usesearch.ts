// Medicine search in a worker for the till (src/workers/search-worker.ts). useWorkerSearch(list, query) → { q, ranks }:
// the ranked ids and the query they answer (for a few milliseconds that may be the one before the last key). null when
// there is no answer to show (the worker is still starting, or this browser has none): the page then searches itself
// as before (src/search.ts), so nothing depends on the worker being there.
import { useEffect, useRef, useState } from 'react';
import { searchKey } from './fold.ts';
import type { Entry } from './searchindex.ts';

export function useWorkerSearch(list: any[], query: string): { q: string; ranks: string[][] } | null {
  const [answer, setAnswer] = useState<{ q: string; v: number; ranks: string[][] } | null>(null);
  const [ready, setReady] = useState(0); // the list version the worker holds
  const w = useRef<Worker | null>(null), sent = useRef<{ v: number; keys: string[] }>({ v: 0, keys: [] }), n = useRef(0);
  useEffect(() => {
    let live: Worker | null = null;
    try { live = new Worker(new URL('./workers/search-worker.ts', import.meta.url), { type: 'module' }); } catch { return undefined; }
    live.onmessage = ({ data }) => { if (data.loaded) setReady(data.loaded); else if (data.n === n.current) setAnswer(data); };
    live.onerror = (e) => { e.preventDefault?.(); live?.terminate(); w.current = null; setReady(0); }; // not allowed here: the page searches itself
    w.current = live;
    return () => { live.terminate(); w.current = null; sent.current = { v: sent.current.v, keys: [] }; setReady(0); };
  }, []);
  useEffect(() => {
    // the list changes with every sale (stock), the names hardly ever: they are sent only then, once the device is quiet
    const send = () => {
      if (!w.current) return;
      const keys = list.map((p) => p.id + '\n' + searchKey(p)), old = sent.current.keys;
      if (keys.length === old.length && keys.every((k, i) => k === old[i])) return;
      sent.current = { v: sent.current.v + 1, keys };
      setReady(0);
      w.current.postMessage({ v: sent.current.v, load: list.map((p): Entry => [p.id, String(p.name || ''), searchKey(p)]) });
    };
    const idle = (window as any).requestIdleCallback as undefined | ((f: () => void, o: any) => number);
    const id = idle ? idle(send, { timeout: 2000 }) : window.setTimeout(send, 200);
    return () => { if (idle) window.cancelIdleCallback(id); else clearTimeout(id); };
  }, [list]);
  useEffect(() => { if (query.trim() && ready && w.current) w.current.postMessage({ q: query, n: ++n.current }); }, [query, ready]);
  if (!ready || !answer || !query || answer.v !== ready) return null;
  // the answer to "amo" stays up while "amox" is looked for; another word starts afresh
  return query.startsWith(answer.q) || answer.q.startsWith(query) ? answer : null;
}
