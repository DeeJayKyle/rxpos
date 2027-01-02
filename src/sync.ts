// Offline-first sync with the RxPOS cloud.
// Each device keeps its full database locally and works without a network. Changes are pushed almost at once after
// they are made (store.jsx). Other devices hear about it straight away over the live connection (live.js) and pull it;
// without a live connection they check every 5 s while the app is in use (every 60 s in the background), and straight
// away when the internet comes back or the app is reopened. Requests go straight to the cloud server
// (api.rxposug.com), not through the website, which saves a hop on every sync.
//
// 1.6 (protocol 2): what to send comes from the durable outbox (storage.js), written in the same device transaction
// as each change, not from comparing timestamps. Each change carries a unique op id that the cloud remembers, so a
// request repeated after a lost reply is applied once. One action's changes (a sale with its stock movements) are
// never split across requests, and the cloud applies each request in one database transaction. Entries leave the
// outbox only after the cloud has accepted them; refused ones are kept aside for review, never dropped. Pulled
// records are saved on the device before the sync position moves past them, and that position is saved after every
// page, so an interrupted download resumes where it stopped. Failures are retried with exponential backoff and jitter.
// Conflicts: sales, stock movements, audit and other records that are only ever added carry unique ids, so two
// devices never overwrite each other's; stock is the sum of movements. Records that are edited (a medicine's price,
// settings) follow last writer wins by change time, with the cloud clamping clocks that run ahead (docs/ARCHITECTURE.md).
import { resendOrder } from './deliverystock.ts';
import { freshCfg, renewable } from './session.ts';
import { TABLES, now, isUntouchedBase, BASE_AT } from './store.tsx';
import { liveUp } from './live.ts';
import { LIVE_CLOUD, OWN_SITES } from './cloud.ts';
import { WINDOWED, recordDate } from './historywindow.ts';
import { isWeb, isAndroid, platformName } from './platform.ts';
import { BUILD, VERSION } from './update.ts';

/** Which app this is, so the owner console can show the version each device runs (stock review, 27 Nov 2026) */
const CLIENT = { build: BUILD, version: VERSION, platform: platformName };
import { plainHttpToInternet, INSECURE_LINK } from '../server/netaddr.js';

const ACTIVE = 5000; // no live connection, app in use
const LIVE_SAFETY = 30000; // live connection up: slow safety-net pull only
const BACKGROUND = 60000;
const PUSH_BATCH = 400;
export const PULL_LIMIT = 10000; // records per page asked for (a cloud before the faster sync sends 2,500)
export const FLUSH = 10000, FLUSH_MS = 3000; // downloaded records applied and saved together
export const CORE_DAYS = 3; // stage 2: a full download's core has every sale from the last days (today's cash-up, returns)
export const PROTOCOL = 2;
// Bumped when every installed app must download the whole pharmacy again once and merge it (nothing is deleted, the
// newer copy of each record wins, unsent changes are sent first). 1: Windows apps found missing deliveries, batches and
// medicine updates made on other devices since 19 Oct 2026, while the cloud had them all. 2 (1.63.1): a device that had
// changed to another pharmacy and back was never sent the records it had made itself.
export const FULL_PULL = 2;
const MAX_BACKOFF = 60000;
/** Wait before retry n (1, 2, …): 2 s, 4 s, 8 s … up to a minute, ±50 % so many devices don't retry in step */
export const backoff = (n: number, rand = Math.random) => Math.round(Math.min(MAX_BACKOFF, 1000 * 2 ** n) * (0.5 + rand()));

/** The website (rxposug.com) only forwards /api requests to the cloud server: talk to the server directly */
const apiBase = (url: any) => {
  const u = String(url).replace(/\/+$/, '');
  return OWN_SITES.includes(u) ? LIVE_CLOUD : u;
};

export function collectChanges(db: any, since: number | null) {
  const out = [];
  for (const t of TABLES) for (const r of db[t]) {
    if (since && r.updatedAt <= since) continue;
    if (isUntouchedBase(r) || r.updatedAt === BASE_AT) continue; // built-in catalog medicines and untouched defaults: every device already has them
    const { _base, ...rec } = r;
    out.push({ t, id: r.id, rec, at: r.updatedAt });
  }
  for (const x of db._tomb) if (!since || x.at > since) out.push({ t: x.t, id: x.id, deleted: true, at: x.at });
  if ((!since || db.settings.updatedAt > since) && db.settings.updatedAt !== BASE_AT) out.push({ t: 'settings', id: 'settings', rec: db.settings, at: db.settings.updatedAt }); // untouched defaults are never sent
  return out;
}

/** 1.47 compressed uploads: the clouds and Hubs that said they read gzip-compressed sync uploads (their sync reply's
 *  gzipUploads), by address. Only a push bigger than GZIP_FROM goes compressed; anything else goes as plain JSON. */
const gzipOk = new Set<string>();
export const GZIP_FROM = 16 * 1024;
/** [text] gzip-compressed, or null where the browser can't (an old WebView) */
export async function gzipText(text: string): Promise<Uint8Array | null> {
  if (typeof CompressionStream !== 'function') return null;
  try { return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); } catch { return null; }
}
async function post(url: any, key: string, body: any, plain = false): Promise<any> {
  if (plainHttpToInternet(url)) throw new Error(INSECURE_LINK); // 2026-11 audit: no sign-in pass over plain http to the internet
  const base = apiBase(url), text = JSON.stringify(body);
  const packed = !plain && gzipOk.has(base) && text.length > GZIP_FROM ? await gzipText(text) : null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const res = await fetch(base + '/api/sync', {
      method: 'POST', signal: ctl.signal,
      // a compressed body goes as plain bytes: the cloud recognises gzip itself (worker/body.ts)
      headers: { 'Content-Type': packed ? 'application/octet-stream' : 'application/json', Authorization: 'Bearer ' + key },
      body: (packed || text) as BodyInit,
    });
    const j = await res.json().catch(() => ({}));
    // a cloud that turned out not to read it: back to plain JSON for this address, and this push again at once
    if (packed && (res.status === 400 || res.status === 415)) { gzipOk.delete(base); return post(url, key, body, true); }
    if (!res.ok) throw Object.assign(new Error(j.error || `Cloud replied ${res.status}`), { status: res.status });
    if (!j || !Array.isArray(j.changes) || !Number.isFinite(Number(j.cursor))) throw new Error('The cloud sent an unexpected reply; trying again shortly.');
    if (j.gzipUploads === true) gzipOk.add(base); else gzipOk.delete(base);
    return j;
  } catch (e: any) {
    throw e.name === 'AbortError' ? new Error('The cloud took too long to answer') : e;
  } finally {
    clearTimeout(timer);
  }
}


/**
 * Faster sync, stage 3 (docs/SYNC-SPEED-PLAN.md): a full download's ready-made chunks, kept compressed by the cloud
 * (worker/snapshot.ts). The list of chunks for a phase, or null when the cloud has none (a hub, an older cloud, or
 * any problem): the download then pages as before.
 */
/**
 * 1.42 (review item 27): the website asks for the core's chunk list as soon as it knows the sign-in, while the rest of
 * the app is still starting, instead of after the first sync begins. The sync takes that answer if it asks for exactly
 * the same thing (same device, phase, cutoff and window); otherwise it is dropped and the sync asks as before.
 */
let early: { body: string, p: Promise<any> } | null = null;
export const coreCutoff = () => new Date(Date.now() - CORE_DAYS * 864e5).toISOString().slice(0, 10) + 'T00:00:00.000Z'; // whole days (stage 3 chunks)
export function startCoreEarly(c: any) {
  if (!c?.url || !c?.key || !c?.deviceId) return;
  const body = { deviceId: c.deviceId, phase: 'core', cutoff: coreCutoff(), ...(c.window ? { window: c.window } : {}) };
  early = { body: JSON.stringify(body), p: fetchSnapshotList(c.url, c.key, body) };
}
async function snapshotList(url: any, key: string, body: any) {
  if (early && early.body === JSON.stringify(body)) { const p = early.p; early = null; return p; }
  early = null;
  return fetchSnapshotList(url, key, body);
}
async function fetchSnapshotList(url: any, key: string, body: any) {
  try {
    const res = await fetch(apiBase(url) + '/api/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(30000) });
    if (!res.ok) return null;
    const j = await res.json();
    return Array.isArray(j?.chunks) ? j : null;
  } catch { return null; }
}
/** One chunk: { changes } like a sync page (the browser undoes the compression) */
async function snapshotChunk(url: any, key: string, body: any) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 90000);
  try {
    const res = await fetch(apiBase(url) + '/api/snapshot/chunk', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(body), signal: ctl.signal });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(j.changes)) throw Object.assign(new Error(j.error || `Cloud replied ${res.status}`), { status: res.status });
    return j;
  } catch (e: any) {
    throw e.name === 'AbortError' ? new Error('The cloud took too long to answer') : e;
  } finally { clearTimeout(timer); }
}
export const CHUNKS_AT_ONCE = 6; // chunks downloaded side by side (1.34: 6, so slow, far links fill the line)

/**
 * Faster sync, stage 4 (docs/SYNC-HISTORY-WINDOW.md): the window start for keeping `months` of history on this device
 * (the first day of the month that many months back), or '' for everything. Whole months: the window moves once a
 * month, and every device with the same setting shares the cloud's brought-forward figures.
 */
/** How many months of history this device keeps (docs/SYNC-SPEED-PLAN.md, the owner's decisions G and H): what was chosen on
 * This device, else 12 months in the Windows and Android apps and 1 month on the website. 0 = everything (a choice, or
 * the fallback when the cloud or hub has no brought-forward figures). */
export const historyMonthsOf = (cfg: any, { android = isAndroid, memoryGB = deviceMemoryGB() }: any = {}) =>
  cfg?.historyMonths ?? (isWeb ? 1 : android && smallPhone(memoryGB) ? 6 : 12);
/** 1.42 (review item 29): a phone with under 3 GB of memory keeps 6 months by default; still changeable on This device */
export const smallPhone = (memoryGB: any) => typeof memoryGB === 'number' && memoryGB > 0 && memoryGB < 3;
/** The device's memory as the browser reports it (Chrome and Android WebView: 0.25 to 8), or undefined */
export const deviceMemoryGB = () => (typeof navigator !== 'undefined' ? (navigator as any).deviceMemory : undefined);

export function windowStart(months: any, now = new Date()) {
  const m = Number(months) || 0;
  if (m <= 0) return '';
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
  return d.toISOString().slice(0, 10);
}

/** The cloud's brought-forward figures at window start W (null when it has none: a hub or an older cloud) */
async function fetchBalances(url: any, key: string, W: any, deviceId: any) {
  const res = await fetch(apiBase(url) + '/api/balances', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ window: W, deviceId }) });
  if (res.status === 404) return null; // this cloud has none
  const j = res.ok ? await res.json().catch(() => null) : null;
  if (!(j && j.W === W && Array.isArray(j.stock))) throw new Error(`Cloud replied ${res.status}`);
  return j;
}

/** Does the view `next` show any table `before` hid? Views are the codes of the hidden groups ('all' = none hidden) */
export const widened = (before: any, next: any) => { const hid = (v: string) => (v === 'all' ? '' : String(v || '')); return [...hid(before)].some((c) => !hid(next).includes(c)); };

/** Outbox entries in request-sized groups, never splitting one action (txn) unless it alone is too big */
export function groupOutbox(entries: any, max = PUSH_BATCH) {
  const out = [];
  let cur = [];
  for (let i = 0; i < entries.length;) {
    let j = i;
    while (j < entries.length && entries[j].txn === entries[i].txn) j++;
    const g = entries.slice(i, j);
    if (cur.length && cur.length + g.length > max) { out.push(cur); cur = []; }
    if (g.length > max) for (let k = 0; k < g.length; k += max) out.push(g.slice(k, k + max));
    else cur.push(...g);
    i = j;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** The changes to send for a group of outbox entries: one per record, its current version, with the latest op id */
export function toChanges(entries: any, db: any) {
  const latest = new Map();
  for (const e of entries) latest.set(e.t + '|' + e.id, e);
  const index: Record<string, any> = {};
  const out = [];
  for (const e of latest.values()) {
    const made = { ...(typeof e.by === 'string' ? { by: e.by } : {}), g: e.txn }; // who made it, in which action (1.60)
    if (e.deleted) { out.push({ t: e.t, id: e.id, deleted: true, at: e.at, op: e.op, ...made }); continue; }
    if (e.t === 'settings') { out.push({ t: 'settings', id: 'settings', rec: db.settings, at: db.settings.updatedAt || e.at, op: e.op }); continue; }
    if (!db[e.t]) continue;
    index[e.t] ??= new Map(db[e.t].map((r: any) => [String(r.id), r]));
    const r = index[e.t].get(String(e.id));
    if (!r) continue; // removed since: its delete is a later entry
    const { _base, ...rec } = r;
    out.push({ t: e.t, id: String(e.id), rec, at: r.updatedAt || e.at, op: e.op, ...made });
  }
  return out;
}

/**
 * Entries of a batch that cannot be sent: their record is gone from this device and nothing later in the outbox (a
 * delete) is coming for it. toChanges leaves them out; they are listed as rejected ("record not found on this
 * device"), never acknowledged as if the cloud had them. laterKeys: `t|id` of the entries queued after this batch.
 */
export function missingEntries(entries: any[], db: any, laterKeys: Set<any> = new Set()) {
  const latest = new Map();
  for (const e of entries) latest.set(e.t + '|' + e.id, e);
  const gone = new Set();
  for (const [k, e] of latest) {
    if (e.deleted || e.t === 'settings' || !db[e.t] || laterKeys.has(k)) continue;
    if (!db[e.t].some((r: any) => String(r.id) === String(e.id))) gone.add(k);
  }
  return entries.filter((e) => gone.has(e.t + '|' + e.id));
}

export function createSync({ getDb, getCfg, saveCfg: save, applyRemote: apply, putBack = async () => {}, onStatus, store, pruneWindow = async () => {} }: any) {
  let busy = false, again = false, timer: any = null, stopped = false;
  let lastRun = 0, failures = 0, retryAt = 0;
  let missed = 0; // 1.34: runs in a row that could not reach the cloud (one miss alone is not "offline")
  let waiters: ((value: any) => void)[] = []; // callers waiting for the sync running now (and the extra round it may need)
  // 1.63.1: the device may change to another pharmacy while a run is waiting for the cloud: that run then stops, so
  // neither its records, its place in the download nor its pass is ever written into the other pharmacy
  let mine: any = null;
  const still = () => { if (mine !== null && (getCfg()?.tenant || '') !== mine) throw new Error('switched'); };
  const saveCfg = async (n: any) => { still(); return save(n); };
  const applyRemote = async (ch: any) => { still(); return apply(ch); };
  const counts = async () => ({ pending: await store.count().catch(() => 0), rejected: (await store.rejected().catch(() => [])).length });

  /** A short pass about to run out (or refused: force) is renewed and saved first (src/session.ts) */
  const renewPass = async (force = false) => {
    const cur = getCfg(), f = await freshCfg(cur, { force });
    if (f.key !== getCfg().key || f.refresh !== getCfg().refresh) await saveCfg({ ...getCfg(), key: f.key, refresh: f.refresh, sid: f.sid, ...(f.swapTried ? { swapTried: true } : {}) });
    return f.key !== cur.key;
  };
  /** 1.57: the cloud has a delivery but not its stock lines, and names them. The ones this device still holds go up (the
   *  cloud only ever adds a stock line once, by its id), with their batches; ones already waiting to go are left alone. */
  const sendWanted = async (keys: any[]) => {
    const db = getDb(), waiting = new Set((await store.outbox()).map((e: any) => e.t + '|' + e.id));
    const ids = new Set(keys.map(String).filter((k) => k.startsWith('movements|') && !waiting.has(k)).map((k) => k.slice(10)));
    const moves = (db.movements || []).filter((m: any) => ids.has(String(m.id)));
    if (!moves.length) return;
    const lots = new Set(moves.map((m: any) => m.batchId).filter(Boolean));
    const txn = crypto.randomUUID(), recs = [...(db.batches || []).filter((b: any) => lots.has(b.id)).map((r: any) => ['batches', r]), ...moves.map((r: any) => ['movements', r])];
    await store.commit({ puts: [], dels: [], ops: recs.map(([t, r]: any) => ({ op: crypto.randomUUID(), txn, t, id: String(r.id), deleted: false, at: r.updatedAt, by: '' })) });
    again = true;
  };
  let renewedAfter401 = false;

  /** Sync now. Resolves with the final status once this device is up to date (or the attempt failed). */
  async function run() {
    const cfg = getCfg();
    if (!cfg?.url || !cfg?.key) { onStatus({ state: 'off', ...(await counts()) }); return { state: 'off' }; }
    if (stopped) return { state: 'off' };
    if (busy) { again = true; return new Promise((res) => waiters.push(res)); } // a change came in while syncing: go round once more afterwards
    if (!navigator.onLine) { const r = { state: 'offline', lastSync: cfg.lastSync, ...(await counts()) }; onStatus(r); return r; }
    busy = true;
    mine = cfg.tenant || '';
    lastRun = Date.now();
    let result: any;
    onStatus({ state: 'syncing', lastSync: cfg.lastSync, first: !cfg.lastSync, ...(await counts()) });
    let retryNow = false;
    try {
      await renewPass();
      // once: changes made before the outbox existed (a 1.5 device), or everything a device holds when it is first
      // linked to a pharmacy, go into the outbox with the rule 1.5 used
      if (!getCfg().outboxV2) {
        const old = collectChanges(getDb(), getCfg().pushedAt);
        await store.commit({ puts: [], dels: [], ops: resendOrder(old).map(({ ch, txn }) => ({ op: crypto.randomUUID(), txn, t: ch.t, id: String(ch.id), deleted: !!ch.deleted, at: ch.at, by: '' })) });
        await saveCfg({ ...getCfg(), outboxV2: true });
      }
      // stage 4: the history kept on this device (This device → "History kept on this device"; off: everything).
      // A longer window downloads the pharmacy again with it (the older records arrive and merge); a shorter one, or
      // the window moving on at a new month, removes the older records from this device only (never in the cloud).
      {
        const cc = getCfg(), want = windowStart(historyMonthsOf(cc));
        if ((cc.window || '') !== want) {
          const longer = !want || (cc.window && want < cc.window);
          await saveCfg({ ...cc, window: want, balances: null, ...(longer ? { fullPull: 0, fullInProgress: false } : {}) });
          if (want && !longer) await pruneWindow(want);
        }
      }
      const c = getCfg();
      const batches = groupOutbox(await store.outbox());
      const total = batches.reduce((a, b) => a + b.length, 0);
      // download everything this time. It starts from 0 once (fullInProgress); a run cut off part-way leaves the pages
      // that arrived on the device, and the next run carries on from the last one instead of starting again.
      const full = (c.fullPull || 0) < FULL_PULL;
      // Faster sync, stage 2: a full download comes in phases. First the core (medicines, stock, clients, staff, open
      // debts: the app is usable once it is in), then the history (older cash sales, audit log, messages…), then
      // whatever changed meanwhile, from where the core ended. A cloud without phases sends everything at once.
      if (full && !c.fullInProgress) await saveCfg({ ...getCfg(), cursor: 0, fullInProgress: true, phase: 'core', coreCursor: 0, cutoff: coreCutoff() });
      let phase = full ? getCfg().phase || null : null; // a download begun by an older version carries on without phases
      let cursor = full ? getCfg().cursor || 0 : c.cursor || 0, epoch = c.epoch, i = 0, sent = 0, pulled = 0, refused = 0, stale = 0, clockSkew = 0;
      // Faster sync, stage 1 (docs/SYNC-SPEED-PLAN.md): downloaded pages are applied and saved in batches (FLUSH records
      // or every FLUSH_MS) instead of one by one, since each save rewrites the storage buckets it touches and redraws
      // the app; and while a batch is being saved, the next page is already on its way. The sync position is saved only
      // after the records before it are on the device, so an interrupted download still resumes where it stopped.
      let held: any[] = [], heldCursor = cursor, heldAt = Date.now();
      let needBalances = false; // stage 4: an old record arrived (an entry before the window may have changed)
      // 1.34: a full download asks for the brought-forward figures at once, side by side with the records, and saves
      // them when the core is in, so stock, debts and cash are right on the first screen (they used to come after the
      // whole history). The end of the run asks once more (in the background, the app already in use), so a change
      // to an old record made while downloading is still counted.
      let early: Promise<any> | null = null, earlyUsed = false;
      if (full && c.window && c.balances?.W !== c.window) { early = fetchBalances(c.url, c.key, c.window, c.deviceId).catch(() => undefined); }
      const takeEarly = async () => {
        if (!early) return;
        const bf = await early; early = null;
        if (bf && bf.W === getCfg().window) { await saveCfg({ ...getCfg(), balances: bf }); earlyUsed = true; }
      };
      const flush = async () => {
        if (held.length) {
          const ch = held; held = [];
          const W = getCfg().window;
          if (W && !needBalances) needBalances = ch.some((x) => WINDOWED.has(x.t) && (x.deleted || recordDate(x.rec) < W || (x.rec?.refundedAt && x.rec.refundedAt < W)));
          await applyRemote(ch); pulled += ch.length;
        }
        await saveCfg({ ...getCfg(), cursor: heldCursor, epoch });
        heldAt = Date.now();
      };
      let missing: any[] = []; // entries of the batch being sent whose record is gone (see missingEntries)
      const ask = (since: any, batch: any) => {
        const db = getDb();
        if (batch.length) missing = missingEntries(batch, db, new Set(batches.slice(i + 1).flat().map((e) => e.t + '|' + e.id)));
        return post(c.url, c.key, { deviceId: c.deviceId, client: CLIENT, since, changes: toChanges(batch, db), v: PROTOCOL, limit: PULL_LIMIT, ...(full ? { all: true } : {}),
        ...(phase === 'core' || phase === 'history' ? { phase, cutoff: getCfg().cutoff } : {}), ...(full && getCfg().window ? { window: getCfg().window } : {}) });
      };
      const later = () => phase === 'history' || phase === 'tail'; // the core is in: the app can be used
      let ahead = null; // the next page, asked for while this one is saved
      const chunked = new Set(); // phases whose ready-made chunks were tried
      try {
        for (;;) {
          // stage 3: at the start of a phase of a full download, take the cloud's ready-made chunks (several at once),
          // then page from the last one as before. Each chunk is saved with its position, so a cut-off run resumes.
          if (full && !ahead && i >= batches.length && (phase === 'core' || phase === 'history') && !chunked.has(phase)) {
            chunked.add(phase);
            // stage 4: with the window, so the chunks leave out the older history this device doesn't keep (the cloud filters them)
            const win = getCfg().window ? { window: getCfg().window } : {};
            const list = await snapshotList(c.url, c.key, { deviceId: c.deviceId, phase, cutoff: getCfg().cutoff, ...win });
            if (list && (epoch === undefined || list.epoch === epoch)) {
              epoch = list.epoch ?? epoch;
              const todo = list.chunks.filter((ch: any) => ch.to > cursor);
              const get = (ch: any) => { const pr = snapshotChunk(c.url, c.key, { deviceId: c.deviceId, phase, cutoff: getCfg().cutoff, from: ch.from, to: ch.to, ...win }); pr.catch(() => {}); return pr; };
              const inFlight = todo.slice(0, CHUNKS_AT_ONCE).map(get);
              for (let k = 0; k < todo.length; k++) {
                const r = await inFlight[k];
                if (todo[k + CHUNKS_AT_ONCE]) inFlight.push(get(todo[k + CHUNKS_AT_ONCE]));
                held.push(...r.changes);
                cursor = heldCursor = todo[k].to;
                await flush();
                onStatus({ state: 'syncing', first: !c.lastSync, history: later(), progress: `${later() ? 'Downloading older records' : 'Downloading'}… ${pulled.toLocaleString()} records`, ...(await counts()) });
              }
            }
          }
          const batch = batches[i] || [];
          const r = ahead ? await ahead : await ask(cursor, batch);
          ahead = null;
          i++;
          // the request was applied as a whole: refused changes are kept for review, the rest leave the outbox
          if (batch.length) {
            const no = new Set(r.refusedKeys || []);
            // 2026-11 audit: changes the cloud kept its newer copy over (this device's clock is behind, or someone
            // changed the record later). The reply carries the cloud's copy, which is now on this device; the change
            // that lost is listed on This device so it is not lost silently (and the owner sees it as a sale check).
            const late = new Set((r.staleKeys || []).filter((k: any) => !no.has(k)));
            const bad = batch.filter((e: any) => no.has(e.t + '|' + e.id));
            const older = batch.filter((e: any) => late.has(e.t + '|' + e.id));
            const why = r.refusedWhy || {}, undone = bad.filter((e: any) => why[e.t + '|' + e.id]), other = bad.filter((e: any) => !why[e.t + '|' + e.id]);
            if (other.length) await store.reject(other, 'Refused by the cloud: no permission for this change, or it is too large.');
            // 1.60: an action refused whole (another branch's record, a closed day) is taken back on this device as well
            if (undone.length) {
              const w = String(why[undone[0].t + '|' + undone[0].id]);
              const text = w === 'closed' ? 'Not saved: that day is closed. This device shows it as it was.' : `Not saved: it belongs to ${w.replace(/^branch:/, '')}, where the person who did it doesn't work. This device shows it as it was.`;
              await store.reject(undone, text);
              await putBack(undone.map((e: any) => e.t + '|' + e.id), r.putBack || [], text);
            }
            if (older.length) await store.reject(older, "Not applied: the cloud has a newer copy of this record (is this device's clock behind?). The cloud's copy is now on this device.");
            // not sent at all (the record is gone from this device): kept for review, not acknowledged as sent
            const gone = new Set(missing.filter((e) => !no.has(e.t + '|' + e.id) && !late.has(e.t + '|' + e.id)).map((e) => e.t + '|' + e.id));
            if (gone.size) await store.reject(batch.filter((e: any) => gone.has(e.t + '|' + e.id)), 'record not found on this device');
            await store.ack(batch.filter((e: any) => !no.has(e.t + '|' + e.id) && !late.has(e.t + '|' + e.id) && !gone.has(e.t + '|' + e.id)).map((e: any) => e.key));
            missing = [];
            if (Array.isArray(r.wanted) && r.wanted.length) await sendWanted(r.wanted);
            sent += batch.length; refused += bad.length; stale += older.length;
          }
          // 1.4 the cloud was restored from a backup: its database epoch changed, so re-pull everything from the start
          // and merge (last-writer-wins). Restored rows keep their old sequence numbers, below this device's cursor.
          // It also lost what this device sent after that backup (already acknowledged, so no longer in the outbox): once
          // the download is done, everything this device holds goes up once more (resendAfterRestore, kept with the sync
          // settings so an interrupted run still does it).
          if (r.epoch !== undefined && epoch !== undefined && r.epoch !== epoch) {
            if (held.length) await flush(); // what arrived before the restore is still merged (newest copy wins)
            epoch = r.epoch; cursor = 0; heldCursor = 0;
            if (phase) phase = 'core';
            await saveCfg({ ...getCfg(), cursor, epoch, resendAfterRestore: true, ...(phase ? { phase, coreCursor: 0 } : {}) }); continue;
          }
          // a cloud without phases ignored the phase and sent everything in order: carry on as one plain download
          if ((phase === 'core' || phase === 'history') && r.phase !== phase) { phase = null; await saveCfg({ ...getCfg(), phase: null }); }
          epoch = r.epoch ?? epoch;
          // how far this device's clock is from the cloud's (its edits are timed by it: one far behind loses them)
          if (typeof r.serverTime === 'number') clockSkew = Date.now() - r.serverTime;
          // 2026-11 audit: the cloud sends each role only the tables it uses. When this person's role now receives
          // more (a promotion, a changed role), the records they didn't get before are behind the cursor: start again
          if (typeof r.view === 'string' && getCfg().view !== r.view) {
            const before = getCfg().view;
            await saveCfg({ ...getCfg(), view: r.view, ...(before && widened(before, r.view) ? { fullPull: 0, fullInProgress: false, balances: null } : {}) });
            if (before && widened(before, r.view)) again = true;
          }
          cursor = Number(r.cursor);
          const sending = i < batches.length;
          // only downloading, and more to come: ask for the next page now, so it travels while this batch is saved
          if (!sending && r.more) { ahead = ask(cursor, []); ahead.catch(() => {}); }
          if (r.changes.length) held.push(...r.changes);
          heldCursor = cursor;
          if (sending || !r.more || held.length >= FLUSH || Date.now() - heldAt >= FLUSH_MS) await flush();
          if (!sending && !r.more) {
            // the core is in: the history next, from the start; then what changed since the core ended
            if (phase === 'core') { await takeEarly(); phase = 'history'; await saveCfg({ ...getCfg(), phase, coreCursor: cursor, cursor: 0 }); cursor = 0; heldCursor = 0; }
            else if (phase === 'history') { phase = 'tail'; cursor = getCfg().coreCursor || 0; heldCursor = cursor; await saveCfg({ ...getCfg(), phase, cursor }); }
            else { await takeEarly(); break; }
          }
          const what = later() ? 'Downloading older records' : 'Downloading';
          onStatus({ state: 'syncing', first: !c.lastSync, history: later(), progress: sending ? `Sending ${sent.toLocaleString()} of ${total.toLocaleString()} changes` : `${what}… ${(pulled + held.length).toLocaleString()} records`, ...(await counts()) });
        }
      } catch (e: any) {
        // cut off part-way (the connection dropped): what already arrived is saved, so the next run carries on after it
        if (held.length) await flush().catch(() => {});
        throw e;
      }
      // stage 4: brought-forward figures for the window, when there are none yet or an old record changed
      {
        const cc = getCfg();
        if (cc.window && (needBalances || earlyUsed || cc.balances?.W !== cc.window)) {
          const bf = await fetchBalances(c.url, c.key, cc.window, c.deviceId).catch(() => undefined); // undefined: try again next time
          if (bf) await saveCfg({ ...getCfg(), balances: bf });
          // a cloud or hub without them: this device keeps everything (downloaded again in full, merged)
          else if (bf === null) await saveCfg({ ...getCfg(), window: '', historyMonths: 0, balances: null, fullPull: 0, fullInProgress: false });
        }
      }
      if (getCfg().resendAfterRestore) {
        // Each change goes with its own updatedAt, so the cloud keeps whichever copy is newer (last writer wins) and
        // never changes add-only rows: resending what it already has does nothing. A record deleted and later made
        // again still has its old tombstone; the record is what this device has now, so that delete is not sent.
        const db = getDb();
        const live = new Set(TABLES.flatMap((t) => (db[t] || []).map((x: any) => t + '|' + x.id)));
        const all = collectChanges(db, null).filter((ch) => !(ch.deleted && live.has(ch.t + '|' + ch.id)));
        await store.commit({ puts: [], dels: [], ops: resendOrder(all).map(({ ch, txn }) => ({ op: crypto.randomUUID(), txn, t: ch.t, id: String(ch.id), deleted: !!ch.deleted, at: ch.at, by: '' })) });
        await saveCfg({ ...getCfg(), resendAfterRestore: false }); // after the commit: a crash in between only queues it twice
        if (all.length) again = true; // send them straight away
      }
      const next = { ...getCfg(), lastSync: now(), lastError: '', ...(full ? { fullPull: FULL_PULL, fullInProgress: false, phase: null } : {}) };
      await saveCfg(next);
      failures = 0; retryAt = 0; renewedAfter401 = false; missed = 0;
      const pendingBf = !!next.window && next.balances?.W !== next.window; // stage 4: balances not complete yet
      result = { state: 'ok', lastSync: next.lastSync, pushed: sent, pulled, refused, stale, clockSkew, ...(pendingBf ? { balancesPending: true } : {}), ...(await counts()) };
    } catch (e: any) {
      if (e.message === 'switched') { busy = again = false; mine = null; const w = waiters; waiters = []; result = { state: 'off' }; w.forEach((res) => res(result)); return result; }
      failures++;
      let expired = e.status === 401;
      // the pass was refused (it ran out while the device slept, or the clock is off): renew it once and go again
      if (expired && !renewedAfter401 && renewable(getCfg())) { renewedAfter401 = true; retryNow = await renewPass(true).catch(() => false); if (retryNow) { failures--; expired = false; } }
      // the cloud can't be reached (no route, DNS, refused): that is "offline", not a fault to look into
      const unreachable = !e.status && (e instanceof TypeError || /fetch|network|took too long/i.test(e.message || ''));
      // 1.34: one miss on a working connection (a dropped request, a slow reply, a phone switching networks) is not
      // "Offline": it is tried again in 2 s and the status stays as it was. Offline is shown when the browser says the
      // internet is off, or the cloud stayed out of reach twice in a row while the live line is down too.
      missed = unreachable ? missed + 1 : 0;
      const blip = unreachable && navigator.onLine && (missed < 2 || liveUp());
      retryAt = expired ? 0 : Date.now() + (blip ? 2000 : backoff(failures));
      await saveCfg({ ...getCfg(), lastError: e.message }).catch(() => {}); // a storage problem is already shown
      result = blip ? { state: 'syncing', quiet: true, first: !cfg.lastSync, lastSync: cfg.lastSync, retryAt, ...(await counts()) }
        : unreachable ? { state: 'offline', error: 'The cloud can\'t be reached right now.', lastSync: cfg.lastSync, retryAt, ...(await counts()) }
        : { state: 'error', error: expired ? 'Sign-in expired. Sign out and sign in again to keep syncing.' : e.message, lastSync: cfg.lastSync, expired, retryAt, ...(await counts()) };
    } finally {
      busy = false;
      mine = null;
    }
    if (retryNow && !stopped) return run();
    onStatus(result);
    if (again && !stopped && result.state === 'ok') { again = false; return run(); }
    again = false;
    const w = waiters; waiters = [];
    w.forEach((res) => res(result));
    return result;
  }

  // The live connection tells us the moment something changes, so then we only need a slow safety-net pull
  const schedule = () => {
    clearTimeout(timer);
    const base = document.visibilityState === 'hidden' ? BACKGROUND : liveUp() ? LIVE_SAFETY : ACTIVE;
    const delay = retryAt > Date.now() ? Math.max(1000, retryAt - Date.now()) : base; // after a failure: back off
    timer = setTimeout(() => { run(); schedule(); }, delay);
  };
  // back to the app (or the window got focus): pull at once, unless a sync ran in the last 3 s
  const onVisible = () => { schedule(); if (document.visibilityState === 'visible' && Date.now() - lastRun > 3000) run(); };
  const onOnline = () => { failures = 0; retryAt = 0; run(); };
  const onOffline = () => getCfg().url && onStatus({ state: 'offline', lastSync: getCfg().lastSync });
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  schedule();
  const first = setTimeout(run, 300);

  return {
    run,
    /** "Download everything again" (This device): the next sync re-pulls the whole pharmacy and merges it */
    async pullAll() { await saveCfg({ ...getCfg(), fullPull: 0, fullInProgress: false }); return run(); }, // from the start again
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(first);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    },
  };
}
