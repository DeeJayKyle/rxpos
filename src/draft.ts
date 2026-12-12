/**
 * A working copy of the pharmacy for one change (src/store.tsx update and mergeRemote). 1.42 (review item 21): a
 * table, the settings and the deletion list are copied only when the change first reads or replaces them; `sealDraft`
 * then puts the untouched ones back as the very same objects. A sale used to copy all ~40 tables (tens of thousands of
 * rows on a busy pharmacy) and the save then compared every one; now only the tables the sale used are copied and
 * compared (storage.ts diff skips identical tables), and anything worked out from the other tables (stock, medicine
 * lists, permissions) is not worked out again.
 */
const copyOf = (k: string, v: any) => (k === 'settings' ? { ...v } : (v || []).slice());
const own = (d: any, k: string, value: any) => Object.defineProperty(d, k, { value, writable: true, configurable: true, enumerable: true });

export function draftOf(db: any, parts: string[]) {
  const d = { ...db };
  for (const k of parts) {
    Object.defineProperty(d, k, { configurable: true, enumerable: true,
      get() { const v = copyOf(k, db[k]); own(d, k, v); return v; },
      set(v) { own(d, k, v); } });
  }
  return d;
}

/** After the change: every part it never touched is the same object as before (tables that were missing become []) */
export function sealDraft(d: any, db: any, parts: string[]) {
  for (const k of parts) if (Object.getOwnPropertyDescriptor(d, k)?.get) own(d, k, k === 'settings' || k === '_tomb' ? db[k] : db[k] || []);
  return d;
}
