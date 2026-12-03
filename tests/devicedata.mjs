// Reading what an app keeps on the device, for tests (2026-11-26: records, copies and the sign-in are sealed with the
// device's key, src/vault.ts). Runs inside the page: it opens IndexedDB and unseals with the key stored there (a
// browser test has no Windows protection, so the key is a plain WebCrypto key in the kv store).
//   await deviceRecords(p)        → [{ t, rs: [record, …] }, …] every record bucket, opened
//   await deviceKv(p, 'sync')     → the kv value, opened
//   await deviceRaw(p)            → { records: [stored bucket values], kv: { key: stored value } } exactly as stored
//   await deviceOutboxCount(p)    → changes waiting for the cloud
//   await deviceOutbox(p)         → those changes, oldest first ({ op, t, id, … })
//   await failDeviceWrites(p, on) → every save on the device fails as on a full disk (on = false: works again)
// With the rebuild's storage engine (RXPOS_ENGINE=1) the records and the outbox are in its data worker (SQLite), noted
// by tests/appmode.mjs; the small device values (sign-in, copies) stay in IndexedDB as in the live app.
const inPage = async (what, key) => {
  const eng = window.__rxposEngine?.at(-1);
  const engine = (method, ...args) => new Promise((res, rej) => {
    const id = -Math.floor(Math.random() * 1e9) - 1;
    const on = (e) => { if (e.data?.id !== id) return; eng.removeEventListener('message', on); e.data.ok ? res(e.data.result) : rej(new Error(e.data.error?.message)); };
    eng.addEventListener('message', on);
    (eng.__realPost || eng.postMessage).call(eng, { id, method, args });
  });
  if (eng && what === 'records') {
    const l = await engine('load');
    return l ? Object.entries(l.tables).map(([t, rs]) => ({ t, rs })) : [];
  }
  if (eng && what === 'outbox') return engine('count');
  if (eng && what === 'outbox-list') return engine('outbox');
  // the storage's own values (storage-version, migrated-v1-counts …) are in the engine; the device's other values in IndexedDB
  if (eng && what === 'kv') { const v = await engine('kvValue', key); if (v !== null) return v; }
  if (what === 'fail') {
    if (key) { window.__realIdbAdd ??= IDBObjectStore.prototype.add; IDBObjectStore.prototype.add = function () { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }; }
    else if (window.__realIdbAdd) IDBObjectStore.prototype.add = window.__realIdbAdd;
    if (eng) {
      eng.__realPost ??= eng.postMessage;
      eng.postMessage = key
        ? function (m) { if (m?.method !== 'commit') return eng.__realPost.call(eng, m); setTimeout(() => eng.dispatchEvent(new MessageEvent('message', { data: { id: m.id, ok: false, error: { name: 'QuotaExceededError', message: 'The quota has been exceeded.' } } }))); }
        : eng.__realPost;
    }
    return true;
  }
  const db = await new Promise((res, rej) => { const q = indexedDB.open('pharmapos'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  try {
    if (!db.objectStoreNames.contains('kv')) return what === 'records' ? [] : what === 'raw' ? { records: [], kv: {} } : undefined;
    const get = (store, m, k) => new Promise((res, rej) => { const r = db.transaction(store).objectStore(store)[m](k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const entry = await get('kv', 'get', 'device-key');
    const open = async (v) => {
      if (!(v && typeof v === 'object' && v.__enc === 1)) return v;
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv }, entry.key, v.ct);
      return JSON.parse(new TextDecoder().decode(pt));
    };
    if (what === 'raw') {
      const keys = await get('kv', 'getAllKeys'), vals = await get('kv', 'getAll');
      // the engine's records: each stored row as the bucket shape the checks read ({ t, __enc: 1, ct } only when sealed)
      const records = eng ? (await engine('raw')).records.map((r) => (r.v.startsWith('"e1:') ? { t: r.t, __enc: 1, ct: r.v } : { t: r.t, rs: [r.v] }))
        : db.objectStoreNames.contains('records') ? await get('records', 'getAll') : [];
      return { records, kv: Object.fromEntries(keys.map((k, i) => [String(k), vals[i]])) };
    }
    if (what === 'outbox') return db.objectStoreNames.contains('outbox') ? get('outbox', 'count') : 0;
    if (what === 'outbox-list') return db.objectStoreNames.contains('outbox') ? get('outbox', 'getAll') : [];
    if (what === 'kv') {
      const v = await open(await get('kv', 'get', key));
      // a daily copy keeps its record buckets sealed one by one
      if (v?.v === 2 && Array.isArray(v.rows)) v.rows = await Promise.all(v.rows.map(async (b) => (b.__enc === 1 ? { t: b.t, rs: await open(b) } : b)));
      return v;
    }
    if (!db.objectStoreNames.contains('records')) return [];
    return Promise.all((await get('records', 'getAll')).map(async (b) => (b.__enc === 1 ? { t: b.t, rs: await open(b) } : b)));
  } finally { db.close(); }
};
export const deviceRecords = (p) => p.evaluate(inPage, 'records');
export const deviceKv = (p, key) => p.evaluate(inPage, 'kv', key);
export const deviceRaw = (p) => p.evaluate(inPage, 'raw');
export const deviceOutboxCount = (p) => p.evaluate(inPage, 'outbox');
export const deviceOutbox = (p) => p.evaluate(inPage, 'outbox-list');
export const failDeviceWrites = (p, on) => p.evaluate(inPage, 'fail', on);
