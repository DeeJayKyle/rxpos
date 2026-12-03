// @ts-check
// Stands in for the live app's src/storage.ts in the rebuild's build (engine/vite.config.mjs swaps it in). Everything
// is the live module's own (diff, uuid, storageError, openBuckets, STORAGE_VERSION, the web version's memory storage),
// except where the pharmacy is kept on a device: SQLite in the engine's data worker instead of IndexedDB.
import * as live from 'live-storage';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { memoryOnly, conn } from '../../src/idb.ts';
import { deviceKey as vaultKey } from '../../src/vault.ts';
import { isAndroid } from '../../src/platform.ts';
import { DEFAULT_CLOUD } from '../../src/cloud.ts';

// Updates (src/update.ts, unchanged): the Android app asks the cloud for the newest build and installs it. The newest
// live build would replace this app with the live one, which keeps the pharmacy in IndexedDB, not in the engine. So
// that one question is answered from this build's own version.json: the app runs every step of its update check as
// the live app does and finds itself current. (Windows: the live updater reads its own version.json the same way,
// engine/stage-shell.mjs; the web version already asks ./version.json.)
if (isAndroid && typeof fetch === 'function') {
  const real = globalThis.fetch.bind(globalThis);
  const asked = DEFAULT_CLOUD.replace(/\/+$/, '') + '/api/version';
  globalThis.fetch = (input, init) => (String(input?.url ?? input).split('?')[0] === asked ? real('./version.json', init) : real(input, init));
}

export const { STORAGE_VERSION, storageError, openBuckets, diff, uuid } = live;

/** The live storage contract, served by the data worker (engine/db.worker.ts) */
function sqliteStorage() {
  const worker = new Worker(new URL('./db.worker.ts', import.meta.url), { type: 'module' });
  let seq = 0;
  /** @type {Map<number, {ok: (v: any) => void, fail: (e: Error) => void}>} */
  const waiting = new Map();
  // the Windows app's key protection (the live preload's rxposShell.protect/unprotect), asked for by the worker
  const sh = /** @type {any} */ (globalThis).rxposShell;
  // the page fetches SQLite's WebAssembly and hands it over, so the worker (which carries SQLite's code in its own
  // script) makes no request of its own: every file the app loads is asked for by the page, as in the live app
  const ready = fetch(wasmUrl).then((r) => { if (!r.ok) throw new Error('SQLite could not be loaded (' + r.status + ')'); return r.arrayBuffer(); });
  ready.then(
    (wasm) => worker.postMessage({ init: { shell: !!(sh?.protect && sh?.unprotect), wasm } }, [wasm]),
    () => worker.postMessage({ init: { shell: !!(sh?.protect && sh?.unprotect) } }), // SQLite then fetches it itself
  );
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
  // the daily undo copy: store.jsx's worker (engine/snapshot.worker.js) asks for it; the data worker makes it with the
  // live device key (src/vault.ts), so the copy is sealed and read back exactly as the live app's
  const copies = typeof BroadcastChannel === 'function' ? new BroadcastChannel('rxpos-engine-daily-copy') : null;
  if (copies) copies.onmessage = async ({ data }) => {
    if (!data?.key || 'ok' in data) return;
    try { copies.postMessage({ id: data.id, ok: true, records: await call('dailyCopy', data.key, await vaultKey(await conn())) }); }
    catch (e) { copies.postMessage({ id: data.id, ok: false, error: String(/** @type {any} */ (e)?.message || e) }); }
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
// the apps start their data worker as this module loads, so SQLite is ready by the time the store first asks (the
// live app's IndexedDB opens at once; without this the worker, SQLite and its WebAssembly would load one after another
// only then)
if (typeof Worker === 'function' && !memoryOnly()) storage();
export const resetStorageForTests = () => { current = undefined; live.resetStorageForTests(); };
