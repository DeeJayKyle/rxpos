// The till's search, off the main thread: typing never waits for it (src/usesearch.ts talks to it).
//   in:  { load: Entry[], v }      the medicines to look through (sent again only when names change, not stock)
//        { q, n }                  a search
//   out: { loaded: v } | { n, q, v, ranks }
import { buildIndex, queryIndex } from '../searchindex.ts';
import type { SearchIndex } from '../searchindex.ts';

let index: SearchIndex | null = null, version = 0;
self.onmessage = ({ data }: MessageEvent) => {
  if (data.load) { index = buildIndex(data.load); version = data.v; self.postMessage({ loaded: version }); return; }
  if (index) self.postMessage({ n: data.n, q: data.q, v: version, ranks: queryIndex(index, data.q) });
};
