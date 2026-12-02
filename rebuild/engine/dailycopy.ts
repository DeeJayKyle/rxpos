// The daily on-device undo copy (live: src/snapshot.worker.js), made by the engine's data worker: it reads the saved
// pharmacy from the engine and writes the copy where the live app keeps its copies, IndexedDB's kv `snap:<day>`, in
// the live format: { v: 2, at, rows, settings, tomb }, rows being the record buckets as the live storage keeps them
// (64 per table by FNV-1a of the id, each sealed with the device's live key as src/vault.js seals: { t, __enc: 1, iv,
// ct }), so store.jsx's listSnapshots / loadSnapshot / restore read it unchanged. The newest seven are kept.
/// <reference lib="webworker" />
import type { Engine } from './core.ts';

const DB_NAME = 'pharmapos'; // src/idb.js
const KEEP = 7;
const BUCKETS = 64; // src/storage.js
const bucketOf = (t: string, id: unknown) => {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return t + '|#' + ((h >>> 0) % BUCKETS).toString(16);
};
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const te = new TextEncoder();

/** Write today's copy; resolves with the number of records copied. `vaultKey`: the live device key (src/vault.js). */
export async function dailyCopy(eng: Engine, key: string, vaultKey: CryptoKey): Promise<number> {
  const got = eng.load();
  const buckets = new Map<string, { t: string; rs: unknown[] }>();
  for (const [t, rs] of Object.entries(got?.tables ?? {})) for (const r of rs) {
    const k = bucketOf(t, (r as { id?: unknown }).id);
    (buckets.get(k) ?? buckets.set(k, { t, rs: [] }).get(k)!).rs.push(r);
  }
  if (!buckets.size) throw new Error('nothing to copy yet');
  const rows = await Promise.all([...buckets.values()].map(async ({ t, rs }) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, te.encode(JSON.stringify(rs)));
    return { t, __enc: 1, iv, ct };
  }));
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(DB_NAME); // the app's own version: never upgrades or creates stores
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
    r.onupgradeneeded = () => { r.transaction?.abort(); fail(new Error('no pharmacy on this device')); };
  });
  try {
    if (!db.objectStoreNames.contains('kv')) throw new Error('no pharmacy on this device');
    const keys = await req(db.transaction('kv').objectStore('kv').getAllKeys());
    const write = db.transaction('kv', 'readwrite');
    const kv = write.objectStore('kv');
    kv.put({ v: 2, at: new Date().toISOString(), rows, settings: got?.settings || null, tomb: got?.tomb || [] }, key);
    const snaps = [...new Set([...keys.map(String).filter((k) => k.startsWith('snap:')), key])].sort();
    for (const old of snaps.slice(0, -KEEP)) kv.delete(old);
    await new Promise<void>((ok, fail) => { write.oncomplete = () => ok(); write.onerror = () => fail(write.error); write.onabort = () => fail(write.error || new Error('Not saved')); });
    return [...buckets.values()].reduce((a, b) => a + b.rs.length, 0);
  } finally { db.close(); }
}
