// Offline sign-in and PIN unlock (matrix E2, brief §9 and §12: offline login rules, revocation, device-specific unlock)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate } from '../src/data/schema.ts';
import { putRecord, pendingOps } from '../src/data/records.ts';
import {
  rememberOnlineSignIn, unlockWithPassword, unlockWithPin, setPin, hasPin, forgetPerson, UnlockError, OFFLINE_DAYS, PIN_MAX_TRIES,
} from '../src/data/unlock.ts';

const NOW = Date.UTC(2026, 11, 2, 9);
const DAY = 86_400_000;
const T = 'demo-pharmacy';

function device() {
  const db = openNodeSqlite();
  migrate(db);
  const w = { txn: 's', at: '2026-12-02T09:00:00Z', uid: crypto.randomUUID.bind(crypto) };
  putRecord(db, w, 'users', { id: 'ann', name: 'Ann', role: 'cashier' });
  putRecord(db, w, 'users', { id: 'ben', name: 'Ben', role: 'pharmacist', twoFactor: true });
  db.exec('DELETE FROM outbox');
  return db;
}
const reason = (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof UnlockError ? e.reason : String(e)));

test('nobody unlocks offline before signing in on this device with the internet', async () => {
  const db = device();
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW)), 'not-on-this-device');
});

test('after an online sign-in: right password unlocks, wrong is refused, 30 days later it has expired', async () => {
  const db = device();
  await rememberOnlineSignIn(db, T, 'ann', 'secret-1', NOW);
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW + DAY)), 'ok');
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-2', NOW + DAY)), 'wrong');
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW + OFFLINE_DAYS * DAY)), 'expired');
  // signing in online again renews it
  await rememberOnlineSignIn(db, T, 'ann', 'secret-1', NOW + OFFLINE_DAYS * DAY);
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW + OFFLINE_DAYS * DAY + 1)), 'ok');
});

test('nothing about unlocking is ever queued for the cloud, and no password is stored', async () => {
  const db = device();
  await rememberOnlineSignIn(db, T, 'ann', 'secret-1', NOW);
  await setPin(db, T, 'ann', '4821', NOW);
  assert.equal(pendingOps(db), 0);
  const stored = db.all<{ value: string }>('SELECT value FROM kv').map((r) => r.value).join();
  assert.ok(!stored.includes('secret-1') && !stored.includes('4821'));
});

test('a person disabled in the synced staff list cannot unlock, by password or PIN', async () => {
  const db = device();
  await rememberOnlineSignIn(db, T, 'ann', 'secret-1', NOW);
  await setPin(db, T, 'ann', '4821', NOW);
  putRecord(db, { txn: 'x', at: '2026-12-02T10:00:00Z', uid: crypto.randomUUID.bind(crypto) }, 'users', { id: 'ann', name: 'Ann', role: 'cashier', disabled: true });
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW)), 'disabled');
  assert.equal(await reason(unlockWithPin(db, T, 'ann', '4821', NOW)), 'disabled');
});

test('two-step accounts unlock offline only on a device that passed two-step online', async () => {
  const db = device();
  await rememberOnlineSignIn(db, T, 'ben', 'pw-ben', NOW);
  assert.equal(await reason(unlockWithPassword(db, T, 'ben', 'pw-ben', NOW)), 'two-step-needed');
  await rememberOnlineSignIn(db, T, 'ben', 'pw-ben', NOW, { twoStepPassed: true });
  assert.equal(await reason(unlockWithPassword(db, T, 'ben', 'pw-ben', NOW)), 'ok');
});

test('the PIN unlocks only its own person, inside the window, and is removed after 5 wrong tries', async () => {
  const db = device();
  await rememberOnlineSignIn(db, T, 'ann', 'secret-1', NOW);
  await assert.rejects(setPin(db, T, 'ann', '12', NOW), /4 to 8 digits/);
  await setPin(db, T, 'ann', '4821', NOW);
  assert.equal(await reason(unlockWithPin(db, T, 'ann', '4821', NOW)), 'ok');
  assert.equal(await reason(unlockWithPin(db, T, 'ben', '4821', NOW)), 'not-on-this-device'); // no shared identity
  assert.equal(await reason(unlockWithPin(db, T, 'ann', '4821', NOW + OFFLINE_DAYS * DAY)), 'expired');
  for (let i = 1; i < PIN_MAX_TRIES; i++) {
    const e = await unlockWithPin(db, T, 'ann', '0000', NOW).catch((x: UnlockError) => x);
    assert.ok(e instanceof UnlockError && e.reason === 'wrong' && e.triesLeft === PIN_MAX_TRIES - i);
  }
  assert.equal(await reason(unlockWithPin(db, T, 'ann', '0000', NOW)), 'pin-forgotten');
  assert.equal(hasPin(db, T, 'ann'), false);
  assert.equal(await reason(unlockWithPin(db, T, 'ann', '4821', NOW)), 'no-pin');
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW)), 'ok'); // the password still works
});

test('forgetting a person removes their unlock data only', async () => {
  const db = device();
  await rememberOnlineSignIn(db, T, 'ann', 'secret-1', NOW);
  forgetPerson(db, T, 'ann');
  assert.equal(await reason(unlockWithPassword(db, T, 'ann', 'secret-1', NOW)), 'not-on-this-device');
});
