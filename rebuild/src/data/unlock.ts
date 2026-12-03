// Offline sign-in and the quick PIN on this device (matrix E2; brief §9). The live app's rules (src/offline.js,
// src/pages/Auth.jsx), kept in the device database instead of localStorage and never synced:
//
// - A device can check a password offline only for someone who signed in on it with the internet, within the last
//   30 days (each online sign-in renews it). The verifier is PBKDF2-SHA-256 with a salt made on this device, so it is
//   useless on another device and is not the cloud's password hash.
// - The PIN (4 to 8 digits) is that same person's shortcut on this device: it unlocks only them, only inside the same
//   30 days, and is forgotten after 5 wrong tries (then the full password is needed).
// - Someone disabled or removed in the synced staff list cannot unlock, whatever the device remembers. A device that
//   has been offline since the change cannot know about it: that is the stated limit (ADR-0001), at most 30 days.
// - Two-step accounts unlock offline only on a device that passed two-step with the internet.

import type { Sql } from './sql.ts';
import { getRecord } from './records.ts';

export const OFFLINE_DAYS = 30;
export const PW_ITER = 100_000;
export const PIN_ITER = 310_000;
export const PIN_MAX_TRIES = 5;
const DAY = 86_400_000;

export type UnlockRefusal = 'not-on-this-device' | 'expired' | 'wrong' | 'disabled' | 'two-step-needed' | 'no-pin' | 'pin-forgotten';

export class UnlockError extends Error {
  override name = 'UnlockError';
  readonly reason: UnlockRefusal;
  readonly triesLeft: number | undefined;
  constructor(reason: UnlockRefusal, message: string, triesLeft?: number) {
    super(message);
    this.reason = reason;
    this.triesLeft = triesLeft;
  }
}

const MESSAGES: Record<UnlockRefusal, string> = {
  'not-on-this-device': 'No internet connection. The first sign-in on a device needs the internet to download your pharmacy.',
  expired: `It has been more than ${OFFLINE_DAYS} days since you last signed in on this device with the internet. Connect once to sign in again.`,
  wrong: 'Wrong email or password.',
  disabled: 'This account is disabled. Ask your administrator.',
  'two-step-needed': 'You use two-step sign-in, and this device has not been signed in with your code yet. Connect to the internet once to sign in.',
  'no-pin': 'There is no PIN for you on this device. Sign in with your password.',
  'pin-forgotten': 'Too many wrong PINs: the PIN was removed. Sign in with your password.',
};

interface Hash { salt: string; iter: number; hash: string }
interface Entry { pw?: Hash; pin?: Hash & { tries: number }; at: number; twoStepOk?: boolean }

const te = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
// base64 without Node's Buffer, so the same code runs in the app's data worker
const newSalt = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

async function pbkdf2(secret: string, saltB64: string, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, key, 256));
}

/** Compare two hex strings in time that does not depend on where they differ */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const keyOf = (tenant: string, userId: string) => `unlock:${tenant}:${userId}`;
const read = (db: Sql, tenant: string, userId: string): Entry | undefined => {
  const row = db.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', keyOf(tenant, userId));
  return row ? (JSON.parse(row.value) as Entry) : undefined;
};
const write = (db: Sql, tenant: string, userId: string, e: Entry) =>
  db.run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', keyOf(tenant, userId), JSON.stringify(e));

const refuse = (reason: UnlockRefusal, triesLeft?: number) => new UnlockError(reason, MESSAGES[reason], triesLeft);

/** After a successful sign-in with the internet: remember the verifier and restart the 30 days */
export async function rememberOnlineSignIn(db: Sql, tenant: string, userId: string, password: string, now: number, opts: { twoStepPassed?: boolean } = {}): Promise<void> {
  const old = read(db, tenant, userId);
  const salt = newSalt();
  write(db, tenant, userId, {
    ...(old ?? {}), at: now, pw: { salt, iter: PW_ITER, hash: await pbkdf2(password, salt, PW_ITER) },
    ...(opts.twoStepPassed || old?.twoStepOk ? { twoStepOk: true } : {}),
  });
}

function checkPerson(db: Sql, tenant: string, userId: string, now: number): Entry {
  const user = getRecord(db, 'users', userId);
  if (!user) throw refuse('not-on-this-device');
  if (user['disabled']) throw refuse('disabled');
  const e = read(db, tenant, userId);
  if (!e?.pw) throw refuse('not-on-this-device');
  if (now - e.at >= OFFLINE_DAYS * DAY) throw refuse('expired');
  if (user['twoFactor'] && !e.twoStepOk) throw refuse('two-step-needed');
  return e;
}

/** Sign in without the internet with the full password */
export async function unlockWithPassword(db: Sql, tenant: string, userId: string, password: string, now: number): Promise<void> {
  const e = checkPerson(db, tenant, userId, now);
  const pw = e.pw as Hash;
  if (!same(await pbkdf2(password, pw.salt, pw.iter), pw.hash)) throw refuse('wrong');
}

export async function setPin(db: Sql, tenant: string, userId: string, pin: string, now: number): Promise<void> {
  if (!/^\d{4,8}$/.test(pin)) throw new UnlockError('wrong', 'A PIN is 4 to 8 digits.');
  const e = checkPerson(db, tenant, userId, now);
  const salt = newSalt();
  write(db, tenant, userId, { ...e, pin: { salt, iter: PIN_ITER, hash: await pbkdf2(pin, salt, PIN_ITER), tries: 0 } });
}

export const hasPin = (db: Sql, tenant: string, userId: string) => !!read(db, tenant, userId)?.pin;

/** Unlock with the PIN. Wrong tries are counted on this device; the 5th wrong one removes the PIN. */
export async function unlockWithPin(db: Sql, tenant: string, userId: string, pin: string, now: number): Promise<void> {
  const e = checkPerson(db, tenant, userId, now);
  if (!e.pin) throw refuse('no-pin');
  if (same(await pbkdf2(pin, e.pin.salt, e.pin.iter), e.pin.hash)) {
    write(db, tenant, userId, { ...e, pin: { ...e.pin, tries: 0 } });
    return;
  }
  const tries = e.pin.tries + 1;
  const left = Math.max(0, PIN_MAX_TRIES - tries);
  if (left === 0) {
    const { pin: _gone, ...rest } = e;
    write(db, tenant, userId, rest);
    throw refuse('pin-forgotten', 0);
  }
  write(db, tenant, userId, { ...e, pin: { ...e.pin, tries } });
  throw refuse('wrong', left);
}

/** Forget everything this device remembers for a person (device handed over). Never touches unsent work. */
export function forgetPerson(db: Sql, tenant: string, userId: string): void {
  db.run('DELETE FROM kv WHERE key = ?', keyOf(tenant, userId));
}
