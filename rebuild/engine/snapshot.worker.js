// Stands in for the live src/snapshot.worker.ts in the rebuild's build (engine/vite.config.mjs). store.jsx starts this
// self-contained function as a worker for the daily undo copy, as live. The pharmacy is in the engine, not IndexedDB,
// so the worker asks the engine's data worker to make the copy (engine/dailycopy.ts), through the page's storage
// (engine/storage.js), and answers store.jsx exactly as the live worker does: { ok, records } or { ok: false, error }.
export function snapshotWorkerMain() {
  self.onmessage = ({ data }) => {
    const { key } = data || {};
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const ch = new BroadcastChannel('rxpos-engine-daily-copy');
    ch.onmessage = ({ data: a }) => {
      if (a?.id !== id || !('ok' in a)) return;
      ch.close();
      self.postMessage(a.ok ? { ok: true, records: a.records } : { ok: false, error: a.error });
    };
    ch.postMessage({ id, key });
  };
}
