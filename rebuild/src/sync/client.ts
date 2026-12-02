// Sync with the existing RxPOS cloud, protocol 2 (docs/ARCHITECTURE.md §3, ADR-0001: wire-compatible, cloud unchanged).
//
// Push: outbox ops in the order they were made, whole txns only (a sale and its movements never split), at most 400
// per request. The cloud applies each op once (its ledger), so a resend after a lost reply is harmless.
// Acknowledge: ops are removed only after a valid reply; refused ones move to sync_rejected for a person to review.
// Pull: the cloud's own cursor; the pulled records and the new cursor are stored in one transaction, so a crash
// re-pulls (idempotent) and never skips. A record with an unsent local change is not overwritten by the pull: the
// local change goes up first and the cloud decides (last writer, clamped clock, append-only, field merge).

import { transaction, type Sql } from '../data/sql.ts';
import { toMicro } from '../domain/money.ts';
import { APPEND_ONLY } from '../data/schema.ts';
import { openText, sealText } from '../data/seal.ts';

export const MAX_OPS = 400;

export interface Transport {
  /** POST JSON; resolves with the status and parsed body; rejects only when the cloud cannot be reached */
  post(path: string, body: unknown, token?: string): Promise<{ status: number; json: Record<string, unknown> }>;
}

export type SyncOutcome =
  | { state: 'ok'; sent: number; refused: number; dupes: number; pulled: number; pending: number }
  | { state: 'offline'; pending: number; error: string }
  | { state: 'expired'; pending: number }
  | { state: 'error'; pending: number; error: string };

interface OutboxRow { seq: number; op: string; txn: string; t: string; id: string; deleted: number; at: string }
interface Change { t: string; id: string; rec?: Record<string, unknown> | null; deleted?: boolean; at: string; op?: string }

const kvGet = (db: Sql, k: string) => db.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', k)?.value;
const kvSet = (db: Sql, k: string, v: string) => db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v);
const pending = (db: Sql) => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')?.n ?? 0;

/** The next ops to send: whole txns in order, up to MAX_OPS (a single bigger txn goes alone) */
export function nextBatch(db: Sql): OutboxRow[] {
  const rows = db.all<OutboxRow>('SELECT seq, op, txn, t, id, deleted, at FROM outbox ORDER BY seq LIMIT ?', MAX_OPS * 2);
  const out: OutboxRow[] = [];
  const txns: string[] = [];
  for (const r of rows) if (!txns.includes(r.txn)) txns.push(r.txn);
  for (const txn of txns) {
    const group = db.all<OutboxRow>('SELECT seq, op, txn, t, id, deleted, at FROM outbox WHERE txn = ? ORDER BY seq', txn);
    if (out.length && out.length + group.length > MAX_OPS) break;
    out.push(...group);
    if (out.length >= MAX_OPS) break;
  }
  return out;
}

function toChange(db: Sql, r: OutboxRow): Change {
  if (r.deleted) return { t: r.t, id: r.id, deleted: true, at: r.at, op: r.op };
  const row = db.get<{ data: string }>('SELECT data FROM records WHERE t = ? AND id = ?', r.t, r.id);
  return { t: r.t, id: r.id, rec: row ? (JSON.parse(openText(db, row.data)) as Record<string, unknown>) : null, at: r.at, op: r.op };
}

/** Store one record that came from the cloud (no outbox op: it is already there) */
function applyRemote(db: Sql, c: Change): boolean {
  if (db.get('SELECT 1 AS x FROM outbox WHERE t = ? AND id = ? LIMIT 1', c.t, c.id)) return false; // ours goes up first
  const appendOnly = (APPEND_ONLY as readonly string[]).includes(c.t);
  if (c.deleted || !c.rec) {
    if (appendOnly) return false;
    db.run('DELETE FROM records WHERE t = ? AND id = ?', c.t, c.id);
    db.run('INSERT INTO tombstones (t, id, at) VALUES (?, ?, ?) ON CONFLICT (t, id) DO UPDATE SET at = excluded.at', c.t, c.id, c.at);
    return true;
  }
  const rec: Record<string, unknown> = { ...c.rec, id: c.id };
  const data = sealText(db, JSON.stringify(rec));
  const at = String(rec['updatedAt'] ?? c.at);
  if (appendOnly) {
    db.run('INSERT OR IGNORE INTO records (t, id, data, updated_at) VALUES (?, ?, ?, ?)', c.t, c.id, data, at);
    if (c.t === 'movements' && Number(rec['qty'])) {
      db.run(
        'INSERT OR IGNORE INTO stock_ledger (id, product_id, batch_id, branch_id, qty_micro, type, at, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        c.id, String(rec['productId'] ?? ''), (rec['batchId'] as string | null) ?? null, String(rec['branchId'] || 'main'),
        toMicro(Number(rec['qty'])), String(rec['type'] ?? ''), String(rec['date'] ?? at), String(rec['ref'] ?? ''),
      );
    }
  } else {
    db.run('INSERT INTO records (t, id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (t, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', c.t, c.id, data, at);
  }
  return true;
}

/**
 * Send what waits and fetch what is new, until both are done (or `rounds` requests). Never throws for a network,
 * sign-in or server problem: it says which, and everything unsent stays in the outbox.
 */
export async function syncNow(db: Sql, net: Transport, s: { token: string; deviceId: string; now: () => string; rounds?: number }): Promise<SyncOutcome> {
  let sent = 0, refused = 0, dupes = 0, pulled = 0;
  for (let round = 0; round < (s.rounds ?? 50); round++) {
    const batch = nextBatch(db);
    const since = Number(kvGet(db, 'sync:cursor') ?? 0);
    let res: { status: number; json: Record<string, unknown> };
    try {
      res = await net.post('/api/sync', { v: 2, deviceId: s.deviceId, since, changes: batch.map((r) => toChange(db, r)) }, s.token);
    } catch (e) {
      return { state: 'offline', pending: pending(db), error: e instanceof Error ? e.message : String(e) };
    }
    if (res.status === 401) return { state: 'expired', pending: pending(db) };
    if (res.status !== 200) return { state: 'error', pending: pending(db), error: String(res.json['error'] ?? `HTTP ${res.status}`) };
    const j = res.json;
    const changes = Array.isArray(j['changes']) ? (j['changes'] as Change[]) : [];
    const refusedKeys = new Set(Array.isArray(j['refusedKeys']) ? (j['refusedKeys'] as string[]) : []);
    const epoch = String(j['epoch'] ?? '0');
    const knownEpoch = kvGet(db, 'sync:epoch');

    transaction(db, () => {
      // acknowledge: the cloud has every op of this batch, except the refused ones, which are kept for review
      for (const r of batch) {
        if (refusedKeys.has(`${r.t}|${r.id}`)) {
          const row = db.get<{ data: string }>('SELECT data FROM records WHERE t = ? AND id = ?', r.t, r.id);
          db.run('INSERT OR REPLACE INTO sync_rejected (op, txn, t, id, deleted, data, at, refused_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            r.op, r.txn, r.t, r.id, r.deleted, row?.data ?? null, r.at, s.now());
          refused++;
        } else sent++;
        db.run('DELETE FROM outbox WHERE op = ?', r.op);
      }
      if (knownEpoch !== undefined && knownEpoch !== epoch) {
        // the cloud was restored from a backup: download everything again from the start (nothing local is deleted)
        kvSet(db, 'sync:cursor', '0');
      } else {
        for (const c of changes) if (applyRemote(db, c)) pulled++;
        kvSet(db, 'sync:cursor', String(Number(j['cursor']) || since));
      }
      kvSet(db, 'sync:epoch', epoch);
      kvSet(db, 'sync:last', s.now());
    });
    dupes += Number(j['dupes']) || 0;
    if (!j['more'] && pending(db) === 0 && (knownEpoch === undefined || knownEpoch === epoch)) break;
  }
  return { state: 'ok', sent, refused, dupes, pulled, pending: pending(db) };
}

/** Sign in with the internet (POST /api/login): the cloud's token and the person, as the live app gets them */
export async function signIn(net: Transport, email: string, password: string, tenant?: string) {
  const r = await net.post('/api/login', { email, password, ...(tenant ? { tenant } : {}) });
  if (r.json['twoFactor'] && typeof r.json['token'] !== 'string') throw new Error('This account uses two-step sign-in, which the preview cannot do yet. Use an account without it.');
  if (Array.isArray(r.json['choose'])) throw new Error('This email works in more than one pharmacy: type the pharmacy code too.');
  if (r.status !== 200 || typeof r.json['token'] !== 'string') throw new Error(String(r.json['error'] ?? `Sign-in failed (HTTP ${r.status})`));
  return r.json as { token: string; user: { id: string; name: string; role: string; email?: string }; tenant: string; slug?: string; pharmacy?: string } & Record<string, unknown>;
}

/** This device's till number in its pharmacy (POST /api/till), needed to number receipts */
export async function tillNumber(net: Transport, token: string, deviceId: string): Promise<number> {
  const r = await net.post('/api/till', { deviceId }, token);
  const n = Number(r.json['till']);
  if (r.status !== 200 || !(n > 0)) throw new Error(String(r.json['error'] ?? 'No till number'));
  return n;
}

/** The cloud could not be reached (no internet, cloud down): not an answer from the cloud */
export class Unreachable extends Error { override name = 'Unreachable'; }

/** A Transport over fetch */
export const fetchTransport = (base: string, f: typeof fetch = fetch): Transport => ({
  async post(path, body, token) {
    let res: Response;
    try {
      res = await f(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
    } catch (e) {
      throw new Unreachable(e instanceof Error ? e.message : String(e));
    }
    let json: Record<string, unknown> = {};
    try { json = (await res.json()) as Record<string, unknown>; } catch { /* not JSON */ }
    return { status: res.status, json };
  },
});
