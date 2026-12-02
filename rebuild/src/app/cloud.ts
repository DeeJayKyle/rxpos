// This device and its pharmacy in the cloud (parity matrix E1, E2, E21): connect once with the internet, then sign in
// online or offline, and keep the outbox and the cloud in step. The cloud is the live RxPOS cloud code, unchanged
// (protocol 2, src/sync/client.ts).
//
// Preview rule (README, owner's law): this rebuild connects ONLY to a test cloud on this computer. A live address is
// refused here, by the page's Content-Security-Policy, and by the tests. Lifting it needs the owner's yes.
//
// Kept in the device database's kv table, never synced: the link (cloud address, pharmacy, device id, till) and the
// sign-in pass, sealed with the device key like every record.

import type { Sql } from '../data/sql.ts';
import { openText, sealText } from '../data/seal.ts';
import { listRecords } from '../data/records.ts';
import { rememberOnlineSignIn, unlockWithPassword } from '../data/unlock.ts';
import { signIn, syncNow, tillNumber, Unreachable, type SyncOutcome, type Transport } from '../sync/client.ts';

export interface Link { url: string; tenant: string; slug: string; pharmacy: string; deviceId: string; till: number }
export type SyncState = { state: SyncOutcome['state'] | 'never'; at: string | null; error?: string };

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

export class CloudRefused extends Error { override name = 'CloudRefused'; }

/** The cloud address as typed, checked against the preview rule: a test cloud on this computer only */
export function previewCloud(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  if (!LOCAL.test(u)) throw new CloudRefused('This preview connects only to a test cloud on this computer (an address starting http://localhost or http://127.0.0.1). It never connects to a live pharmacy.');
  return u;
}

const kvGet = (db: Sql, k: string) => db.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', k)?.value;
const kvSet = (db: Sql, k: string, v: string) => db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v);
const kvDel = (db: Sql, k: string) => db.run('DELETE FROM kv WHERE key = ?', k);

export const linkOf = (db: Sql): Link | undefined => { const v = kvGet(db, 'cloud:link'); return v ? (JSON.parse(v) as Link) : undefined; };
const tokenOf = (db: Sql) => { const v = kvGet(db, 'cloud:token'); return v ? openText(db, v) : undefined; };
const keepToken = (db: Sql, token: string) => kvSet(db, 'cloud:token', sealText(db, token));
export const syncStateOf = (db: Sql): SyncState => { const v = kvGet(db, 'sync:state'); return v ? (JSON.parse(v) as SyncState) : { state: 'never', at: null }; };

/**
 * Connect this device to a pharmacy: sign in with the internet, get a till number, download the pharmacy. A device
 * belongs to one pharmacy: connecting it to another is refused (its unsent work would go to the wrong place).
 */
export async function connect(db: Sql, net: Transport, a: { url: string; tenant?: string; email: string; password: string; deviceId: string; now: () => string }): Promise<{ userId: string; outcome: SyncOutcome }> {
  const url = previewCloud(a.url);
  const s = await signIn(net, a.email.trim(), a.password, a.tenant?.trim() || undefined);
  const old = linkOf(db);
  if (old && (old.tenant !== s.tenant || old.url !== url)) throw new CloudRefused(`This device already belongs to ${old.pharmacy}. It cannot be connected to another pharmacy.`);
  const till = old?.till ?? (await tillNumber(net, s.token, a.deviceId));
  const link: Link = { url, tenant: s.tenant, slug: String(s.slug ?? s.tenant), pharmacy: String(s.pharmacy ?? ''), deviceId: old?.deviceId ?? a.deviceId, till };
  kvSet(db, 'cloud:link', JSON.stringify(link));
  keepToken(db, s.token);
  const outcome = await syncWith(db, net, a.now);
  await rememberOnlineSignIn(db, link.tenant, s.user.id, a.password, Date.parse(a.now()));
  return { userId: s.user.id, outcome };
}

/**
 * A person signs in on a connected device: with the internet when the cloud answers (and the device remembers them
 * for 30 days), else offline by the device's rules (src/data/unlock.ts). A wrong password from the cloud is final:
 * it never falls back to the offline check.
 */
export async function signInPerson(db: Sql, net: Transport, email: string, password: string, nowMs: number): Promise<{ userId: string; online: boolean }> {
  const link = linkOf(db);
  if (!link) throw new CloudRefused('This device is not connected to a pharmacy yet.');
  try {
    const s = await signIn(net, email.trim(), password, link.slug);
    if (s.tenant !== link.tenant) throw new CloudRefused(`That account is not in ${link.pharmacy}.`);
    keepToken(db, s.token);
    await rememberOnlineSignIn(db, link.tenant, s.user.id, password, nowMs);
    return { userId: s.user.id, online: true };
  } catch (e) {
    if (!(e instanceof Unreachable)) throw e;
    const want = email.trim().toLowerCase();
    const user = listRecords(db, 'users').find((u) => String(u['email'] ?? '').toLowerCase() === want);
    // the same refusal as an unknown person, so the device does not tell who has an account
    if (!user) await unlockWithPassword(db, link.tenant, '\u0000nobody', password, nowMs);
    await unlockWithPassword(db, link.tenant, user!.id, password, nowMs);
    return { userId: user!.id, online: false };
  }
}

/** Send and fetch now with the kept pass. The outcome is kept for the status bar; an expired pass is dropped. */
export async function syncWith(db: Sql, net: Transport, now: () => string): Promise<SyncOutcome> {
  const link = linkOf(db);
  const token = tokenOf(db);
  let out: SyncOutcome;
  if (!link) throw new CloudRefused('This device is not connected to a pharmacy yet.');
  if (!token) out = { state: 'expired', pending: db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')?.n ?? 0 };
  else out = await syncNow(db, net, { token, deviceId: link.deviceId, now });
  if (out.state === 'expired') kvDel(db, 'cloud:token');
  const prev = syncStateOf(db);
  const at = out.state === 'ok' ? now() : prev.at; // "last synced" means the last time it worked
  kvSet(db, 'sync:state', JSON.stringify({ state: out.state, at, ...('error' in out ? { error: out.error } : {}) } satisfies SyncState));
  return out;
}
