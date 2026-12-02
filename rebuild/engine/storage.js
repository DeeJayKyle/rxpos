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
  worker.onmessage = (e) => {
    const w = waiting.get(e.data.id);
    if (!w) return;
    waiting.delete(e.data.id);
    if (e.data.ok) w.ok(e.data.result);
    else w.fail(Object.assign(new Error(e.data.error.message), { name: e.data.error.name }));
  };
  /** @param {string} method @param {any[]} args */
  const call = (method, ...args) => new Promise((ok, fail) => { const id = ++seq; waiting.set(id, { ok, fail }); worker.postMessage({ id, method, args }); });
  return {
    kind: 'sqlite',
    load: () => call('load'),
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
