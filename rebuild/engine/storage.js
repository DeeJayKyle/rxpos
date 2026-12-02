// @ts-check
// Stands in for the live app's src/storage.js in the rebuild's build (engine/vite.config.mjs swaps it in). Everything
// is the live module's own (diff, uuid, storageError, openBuckets, STORAGE_VERSION, the web version's memory storage),
// except where the pharmacy is kept on a device: SQLite in the engine's data worker instead of IndexedDB.
import * as live from 'live-storage';
import { memoryOnly } from '../../src/idb.js';

export const { STORAGE_VERSION, storageError, openBuckets, diff, uuid } = live;

/** The live storage contract, served by the data worker (engine/db.worker.ts) */
function sqliteStorage() {
  const worker = new Worker(new URL('./db.worker.ts', import.meta.url), { type: 'module' });
  let seq = 0;
  /** @type {Map<number, {ok: (v: any) => void, fail: (e: Error) => void}>} */
  const waiting = new Map();
  // the Windows app's key protection (the live preload's rxposShell.protect/unprotect), asked for by the worker
  const sh = /** @type {any} */ (globalThis).rxposShell;
  worker.postMessage({ init: { shell: !!(sh?.protect && sh?.unprotect) } });
  worker.onmessage = (e) => {
    if (e.data?.guard) {
      const { guard, gid, value } = e.data;
      Promise.resolve().then(() => (guard === 'protect' ? sh.protect(value) : sh.unprotect(value)))
        .then((v) => worker.postMessage({ gid, ok: true, value: v ?? null }), (err) => worker.postMessage({ gid, ok: false, value: String(err?.message || err) }));
      return;
    }
    const w = waiting.get(e.data.id);
    if (!w) return;
    waiting.delete(e.data.id);
    if (e.data.ok) w.ok(e.data.result);
    else w.fail(Object.assign(new Error(e.data.error.message), { name: e.data.error.name }));
  };
  /** @param {string} method @param {any[]} args */
  const call = (method, ...args) => new Promise((ok, fail) => { const id = ++seq; waiting.set(id, { ok, fail }); worker.postMessage({ id, method, args }); });
  /**
   * The move from the live app's IndexedDB (a device updated from today's RxPOS): when the engine has nothing and
   * IndexedDB has a pharmacy, everything comes across in ONE engine transaction (records, settings, deletions, the
   * unsent outbox in its order, refusals kept for review). Only then is IndexedDB emptied. A failure leaves IndexedDB
   * as it was (nothing is lost; the move is tried again at the next start).
   */
  const moveFromIndexedDb = async () => {
    if (await call('recordCount')) return;
    const idb = live.storage();
    if (idb.kind !== 'indexeddb' || !(await idb.recordCount())) return;
    const old = await idb.load();
    if (!old) return; // an older layout: the live store's own 1.5 move runs first (store.jsx), then this
    const [ops, rejected] = await Promise.all([idb.outbox(), idb.rejected()]);
    const puts = Object.entries(old.tables).flatMap(([t, rs]) => rs.map((rec) => ({ t, rec })));
    await call('commit', {
      puts, dels: [], reset: true, clearOutbox: true, version: STORAGE_VERSION,
      settings: old.settings, tomb: old.tomb,
      ops: ops.map(({ key: _key, ...op }) => op),
      kv: rejected.length ? { 'sync-rejected': rejected } : {},
    });
    await idb.commit({ puts: [], dels: [], ops: [], reset: true, clearOutbox: true });
    if (rejected.length) await idb.clearRejected();
  };
  let moved;
  return {
    kind: 'sqlite',
    // a failed move fails the load: the live store then opens without saving or syncing anything (store.jsx), so an
    // empty engine can never be saved over the pharmacy still in IndexedDB; the move is tried again at the next start
    load: async () => { await (moved ??= moveFromIndexedDb().catch((e) => { moved = undefined; throw e; })); return call('load'); },
    /** @param {any} c */
    commit: (c) => call('commit', c).catch((e) => { throw storageError(e); }),
    outbox: () => call('outbox'),
    count: () => call('count'),
    recordCount: () => call('recordCount'),
    /** @param {number[]} keys */ ack: (keys) => call('ack', keys),
    /** @param {any[]} entries */ reject: (entries, reason = '') => call('reject', entries, reason),
    rejected: () => call('rejected'),
    clearRejected: () => call('clearRejected'),
  };
}

/** @type {any} */ let current;
/** The storage for this device: the web version keeps nothing (live behaviour); the apps keep the pharmacy in SQLite */
export const storage = () => (current ??= memoryOnly() ? live.storage() : sqliteStorage());
export const resetStorageForTests = () => { current = undefined; live.resetStorageForTests(); };
