// The search index behind the till (23 Dec 2026): two- and three-letter pieces of every medicine's search text → the
// medicines holding them, so a search looks at a handful of medicines instead of all 9,700. It gives exactly what
// searchProducts (src/search.ts) gives, in the same order, because it only narrows the list and then applies the same
// test; tests/unit-search-index.mjs compares the two. Pure: it runs in the search worker (src/workers/search-worker.ts).
import { fold } from './fold.ts';

export type Entry = [id: string, name: string, key: string]; // key: searchKey(medicine), folded
export type SearchIndex = { ids: string[]; names: string[]; keys: string[]; grams: Map<string, number[]> };

export function buildIndex(entries: Entry[]): SearchIndex {
  const ix: SearchIndex = { ids: [], names: [], keys: [], grams: new Map() };
  entries.forEach(([id, name, key], n) => {
    ix.ids.push(id); ix.names.push(fold(name)); ix.keys.push(key);
    const seen = new Set<string>();
    for (let i = 0; i < key.length; i++) {
      seen.add(key[i]!);
      if (i + 1 < key.length) seen.add(key.slice(i, i + 2));
      if (i + 2 < key.length) seen.add(key.slice(i, i + 3));
    }
    for (const g of seen) { const list = ix.grams.get(g); if (list) list.push(n); else ix.grams.set(g, [n]); }
  });
  return ix;
}

/** The medicines holding every piece of the word, as few as can be told without looking: its rarest piece's list */
function rarest(ix: SearchIndex, word: string): number[] {
  if (word.length <= 3) return ix.grams.get(word) || [];
  let best: number[] | null = null;
  for (let i = 0; i + 3 <= word.length; i++) {
    const list = ix.grams.get(word.slice(i, i + 3));
    if (!list) return [];
    if (!best || list.length < best.length) best = list;
  }
  return best || [];
}

/**
 * The matches by rank, each in the list's own order: names that start with the query, then those with a word starting
 * with its first word, then the rest. Who is in stock is added by the caller (rankIds): stock changes with every sale.
 */
export function queryIndex(ix: SearchIndex, query: string): [string[], string[], string[]] {
  const out: [string[], string[], string[]] = [[], [], []];
  const q = fold(query);
  if (!q) return out;
  const words = q.split(' ');
  let from = rarest(ix, words[0]!);
  for (const w of words.slice(1)) { const l = rarest(ix, w); if (l.length < from.length) from = l; }
  for (const n of from) {
    const key = ix.keys[n]!;
    if (!words.every((w: string) => key.includes(w))) continue;
    out[ix.names[n]!.startsWith(q) ? 0 : (' ' + key).includes(' ' + words[0]) ? 1 : 2].push(ix.ids[n]!);
  }
  return out;
}

/** The ranked ids as medicines, those in stock first within each rank. keep: the page's own filter (category, chip). */
export function rankIds(ranks: string[][], byId: Map<string, any>, keep: (p: any) => boolean = () => true, limit = Infinity): any[] {
  const out: any[] = [];
  for (const ids of ranks) {
    const no: any[] = [];
    for (const id of ids) { const p = byId.get(id); if (p && keep(p)) (p.stock > 0 ? out : no).push(p); }
    for (const p of no) out.push(p);
    if (out.length >= limit) break;
  }
  return out.length > limit ? out.slice(0, limit) : out;
}
