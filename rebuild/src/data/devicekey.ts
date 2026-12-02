// The device's database key (seal.ts): 32 random bytes made on first use, stored in the database only WRAPPED by a key
// the platform guards, so a copied database file cannot be read elsewhere.
//   browser / Android WebView / Electron renderer today: a non-extractable WebCrypto key kept in IndexedDB (the page
//     can use it but never read it out), as the live app does (src/vault.js)
//   Windows app (to come with the Windows build): Windows DPAPI through Electron safeStorage
//   Android app (to come with the Android build): Android Keystore
// A key is never replaced while sealed data may exist: a missing or unusable key makes opening fail, and the app says
// so; it never starts over with an empty pharmacy.
import type { Sql } from './sql.ts';
import { SealError, isSealedText } from './seal.ts';

export interface KeyGuard { name: string; wrap(raw: Uint8Array): Promise<string>; unwrap(wrapped: string): Promise<Uint8Array> }

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A non-extractable AES-GCM key in IndexedDB, made once per device (store `name` per database family) */
export async function browserGuard(store = 'rxpos-keys'): Promise<KeyGuard> {
  const idb = await new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(store, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('keys');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
  const req = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  let key = await req(idb.transaction('keys').objectStore('keys').get('wrap')) as CryptoKey | undefined;
  if (!key) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await req(idb.transaction('keys', 'readwrite').objectStore('keys').put(key, 'wrap'));
  }
  const k = key;
  return {
    name: 'browser',
    async wrap(raw) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, raw as BufferSource));
      return `${b64(iv)}.${b64(ct)}`;
    },
    async unwrap(w) {
      const [iv = '', ct = ''] = w.split('.');
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, k, unb64(ct) as BufferSource));
    },
  };
}

/** This database's key: unwrapped if it has one, made if it is new. Throws, never starts over, if the key is lost. */
export async function deviceKey(db: Sql, guard: KeyGuard, sampleSql = 'SELECT data FROM records LIMIT 1'): Promise<Uint8Array> {
  const stored = db.get<{ value: string }>("SELECT value FROM kv WHERE key = 'device:key'")?.value;
  if (stored) {
    try { return await guard.unwrap(stored); } catch { throw new SealError('This device\'s key cannot open its database (was the data copied from another device, or the app\'s storage partly cleared?). Nothing was changed.'); }
  }
  const sample = db.get<{ data: string }>(sampleSql);
  if (sample && isSealedText(sample.data)) throw new SealError('This database is sealed but its key is missing. Nothing was changed.');
  const raw = crypto.getRandomValues(new Uint8Array(32));
  db.run("INSERT INTO kv (key, value) VALUES ('device:key', ?)", await guard.wrap(raw));
  return raw;
}
