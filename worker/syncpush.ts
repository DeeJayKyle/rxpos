// POST /api/sync: a device's changes in, the pharmacy's changes out (moved out of worker/index.ts in 1.42, review
// item 20: the cloud's main file split by job). The checks it runs are described where they happen.
import { pushChat } from './callpush.ts';
import { cashupStatements } from './cashups.ts';
import CATALOG from '../src/data/catalog.json' with { type: 'json' };
import { EPOCH_SQL, epochKey } from './backup.ts';
import { storedAt, closedDayVerdict } from './syncrules.ts';
import { pharmacyChanged } from '../src/pharmacy-settings.ts';
import { decide, shaped, NEEDS_OLD, moneyView, readView, priceChangeNeed, explainedBy } from './policy.ts';
import { saleFindings, fingerprint, stockFindings, stockLossFindings } from './anomalies.ts';
import { loyaltyOf } from '../src/loyalty.ts';
import { maxDiscountOf, roleIds, roleKey } from '../src/access.ts';
import { deskSince, deskFindings, matchesToken, tokenChangeOk } from '../src/cashierdesk.ts';
import { clientAliases } from '../src/custmerge.ts';
import { CORRECTION_TYPES } from '../src/stockcontrol.ts';
import { FIELD_TABLES, mergeFields, clampFields, sameRecord } from '../src/fieldmerge.ts';
import { LOCKED_TABLES, closedSet, recordDay } from '../src/dayclose.ts';
import { localDay, catalogCost } from './dailystock.ts';
import { missingStock, missingValue } from '../src/deliverystock.ts';
import { deliveryMoves as storedDeliveryMoves } from './summary.ts';
import { dmHidden, prefsRefused } from './policy.ts';
import { BRANCH_TABLES } from '../src/branchrights.ts';
import { branchVerdicts, groupOf, saleGroups, type Person } from './branchcheck.ts';
import { costKeys, fillCosts, keepBasket } from './costs.ts';
import { PAGE, json, deviceView, GUARDED, HISTORY_SQL, INSERT_ONLY, MAX_PAGE, MAX_PUSH, MAX_REC_BYTES, MAX_TENANT_RECORDS, SERVER_ONLY, USER_SECRETS, adminChangeRefused, catalogProduct, closeLive, endSessions, existingRec, itemJson, keepOf, keepsRow, ownProfileEdit, permsOf, recordCount, windowOf } from './index.ts';

export async function sync(env: any, body: any, who: any, ctx: any) {
  const db = env.DB;
  const tenant = who.tenant;
  const { deviceId, since = 0, changes = [], all = false } = body;
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(body.limit)) || PAGE)); // stage 1: an app may ask for bigger pages
  const phase = all === true && (body.phase === 'core' || body.phase === 'history') ? body.phase : null; // stage 2 (full downloads only)
  const cutoff = typeof body.cutoff === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.cutoff) ? body.cutoff : new Date(Date.now() - 3 * 864e5).toISOString();
  if (!deviceId) return json({ error: 'Missing deviceId' }, 400);
  if (!Array.isArray(changes)) return json({ error: 'changes must be a list' }, 400);
  if (changes.length > MAX_PUSH) return json({ error: `Send at most ${MAX_PUSH} changes per request` }, 413);
  // stock review (27 Nov 2026): which version this device runs (older builds send nothing), shown in the owner console
  const client = body.client && typeof body.client === 'object' ? body.client : null;
  if (client) {
    const clip = (v: any, n: number | undefined) => String(v ?? '').slice(0, n);
    await db.prepare('INSERT INTO device_builds (tenant, device, build, version, platform, who, last_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(tenant, device) DO UPDATE SET build = ?3, version = ?4, platform = ?5, who = ?6, last_at = ?7 WHERE device_builds.build IS NOT ?3 OR device_builds.who IS NOT ?6 OR device_builds.last_at < ?8')
      .bind(tenant, clip(deviceId, 80), Math.floor(Number(client.build)) || 0, clip(client.version, 20), clip(client.platform, 30), clip(who.name, 80), new Date().toISOString(), new Date(Date.now() - 3600e3).toISOString()) // at most once an hour per device
      .run().catch((e: any) => console.warn('device version not kept', e.message));
  }

  // Last writer wins per record; every accepted write gets the next sequence number.
  const upsert = db.prepare(
    `INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = excluded.deleted, at = excluded.at, origin = excluded.origin, seq = excluded.seq
     WHERE excluded.at > records.at`
  );
  // Append-only insert (1.1): a new row only — an existing key is left untouched, so an audit/movement/controlled
  // row can never be overwritten, and a delete of one is refused before we get here.
  const insertOnly = db.prepare(
    `INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq)
     VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT(tenant, k) DO NOTHING`
  );
  const allowed: Record<string, any> = {};
  const stmts = [];
  let refused = 0, dupes = 0;
  const refusedKeys: string[] = [];
  // protocol 2: changes carry op ids; ops this pharmacy already applied are skipped (a repeat after a lost reply).
  // The ids are recorded in the same transaction as the records, so "applied" and "remembered" can't come apart.
  const ops = changes.map((c) => (c && typeof c.op === 'string' && c.op.length <= 64 ? c.op : null)).filter(Boolean);
  const seen = new Set<any>();
  const remember = db.prepare('INSERT OR IGNORE INTO sync_ops (tenant, op, at) VALUES (?1, ?2, ?3)');
  const nowIso = new Date().toISOString();
  const refuse = (ch: any) => { refused++; refusedKeys.push(ch.t + '|' + ch.id); };
  let explained = null; // roles review (30 Nov 2026): what this push's deliveries and unit changes allow (worker/policy.ts)
  const ledger = new Set<any>(); // positions of the op-ledger inserts in the batch (not counted as applied records)
  let tenantCount = null; // counted once, only if we actually insert new rows (quota guard)
  let tenantAdded = 0, countExact = false; // step 15: rows this push may add, and whether the count was taken exactly
  // step 2 write policy (worker/policy.ts): the stored sales, purchases and payments this push touches, read in one
  // query; `current` then follows this request's own accepted changes, so a create and a refund of the same sale in
  // one push are judged in order
  // the role's permissions, read once for the whole request (each check used to read the role record again)
  let permSet: any = who.viaKey ? 'all' : null;
  const can = async (perm: string) => { permSet ??= await permsOf(env, tenant, who.role); return permSet === 'all' || permSet.has(perm); };
  const current = new Map<any, any>();
  const newSales = new Set<any>(); // sale keys the cloud had no copy of (the cashier desk's checks)
  const toCheck = new Map<any, any>(); // sale key → the accepted record, for the step 3 checks
  // step 14 (src/fieldmerge.ts): medicines, clients, suppliers and batches merge field by field with what is stored
  const stored = new Map<any, any>();
  // step 18 (src/dayclose.ts): this pharmacy's closed days, and the stored copies of the records a push changes in them
  let closed = null;
  const lockedOld = new Map<any, any>();
  const dayFlags = []; // records kept but flagged: new in a closed day, or a refund of a closed day's sale
  // 1.42 item 24: the checks above need the applied op ids, the stored copies of three overlapping sets of records and
  // the closed days. They used to be four or five reads one after another; now the stored copies come in one read and
  // all of them go to the database at the same time, so a push waits for one round trip instead of several.
  const keysOf = (pick: (c: any) => boolean) => new Set<string>(changes.filter((c) => c && c.id != null && pick(c)).map((c) => c.t + '|' + c.id));
  const currentKeys = who.viaKey ? new Set<string>() : keysOf((c) => NEEDS_OLD.has(c.t));
  const storedKeys = keysOf((c) => FIELD_TABLES.has(c.t) && !c.deleted);
  const needClosed = !who.viaKey && changes.some((c) => c && LOCKED_TABLES.has(c.t));
  const lockedKeys = needClosed ? keysOf((c) => LOCKED_TABLES.has(c.t) && c.t !== 'movements') : new Set<string>();
  if (needClosed) for (const c of changes) if (c?.t === 'sales' && c.rec?.returnOf) lockedKeys.add('sales|' + c.rec.returnOf); // a credit note: the day of the sale it returns
  const branchKeys = who.viaKey ? new Set<string>() : keysOf((c) => BRANCH_TABLES.has(c.t)); // 1.60: whose branch is it?
  const allKeys = [...new Set<string>([...currentKeys, ...storedKeys, ...lockedKeys, ...branchKeys])];
  const forCosts = who.viaKey ? [] : costKeys(changes); // 2026-12 audit: a till that isn't told costs (worker/costs.ts)
  const makers = [...new Set<string>(branchKeys.size ? [String(who.uid || ''), ...changes.map((c) => (typeof c?.by === 'string' ? c.by.slice(0, 80) : ''))] : [])].filter(Boolean);
  const [opRows, recRows, closeRows, costRows, peopleRows] = await Promise.all([
    ops.length ? db.prepare('SELECT op FROM sync_ops WHERE tenant = ?1 AND op IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(ops)).all() : null,
    allKeys.length ? db.prepare('SELECT k, rec, at FROM records WHERE tenant = ?1 AND deleted = 0 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(allKeys)).all() : null,
    needClosed ? db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'dayCloses' AND deleted = 0").bind(tenant).all() : null,
    forCosts.length ? db.prepare('SELECT k, rec FROM records WHERE tenant = ?1 AND deleted = 0 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(forCosts)).all() : null,
    makers.length ? db.prepare("SELECT t, id, rec, at FROM records WHERE tenant = ?1 AND deleted = 0 AND ((t = 'branches') OR (t = 'users' AND id IN (SELECT value FROM json_each(?2))))").bind(tenant, JSON.stringify(makers)).all() : null,
  ]);
  const branchOld = new Map<string, any>();
  const costRecs = new Map<string, any>();
  for (const r of costRows?.results || []) { try { costRecs.set(r.k, JSON.parse(r.rec)); } catch { /* unreadable: no cost known */ } }
  const costless = forCosts.length > 0 && readView((permSet ??= await permsOf(env, tenant, who.role))).key.includes('k');
  for (const r of opRows?.results || []) seen.add(r.op);
  if (closeRows) {
    const set = closedSet((closeRows.results || []).map((r: any) => { try { return JSON.parse(r.rec); } catch { return null; } }));
    if (set.size) closed = set;
  }
  for (const r of recRows?.results || []) {
    // each map gets its own copy: `current` follows this push's accepted changes, the others stay as stored
    if (currentKeys.has(r.k)) { try { current.set(r.k, JSON.parse(r.rec)); } catch { /* unreadable: treated as new */ } }
    if (storedKeys.has(r.k)) { try { stored.set(r.k, { rec: JSON.parse(r.rec), at: r.at }); } catch { /* unreadable: replaced */ } }
    if (branchKeys.has(r.k)) { try { branchOld.set(r.k, JSON.parse(r.rec)); } catch { /* unreadable: treated as new */ } }
    if (closed && lockedKeys.has(r.k)) { try { lockedOld.set(r.k, JSON.parse(r.rec)); } catch { /* unreadable */ } }
  }
  // 1.60 (worker/branchcheck.ts): a change belongs to the person who made it, and an action is taken or refused whole. An
  // edit of a closed day's record takes the rest of its action with it too (its stock lines, its audit line)
  const todo = changes.filter((c) => c && typeof c.t === 'string' && c.id != null && typeof c.at === 'string' && !(typeof c.op === 'string' && seen.has(c.op)));
  const oldOf = (c: any) => branchOld.get(c.t + '|' + c.id) || null;
  const people = new Map<string, Person>(), shops = new Map<string, string>();
  for (const r of peopleRows?.results || []) { try { const x = JSON.parse(r.rec); if (r.t === 'branches') shops.set(String(r.id), x?.name || String(r.id)); else people.set(String(r.id), { id: String(r.id), name: x?.name || '', role: x?.role || '', branchIds: x?.branchIds, updatedAt: r.at }); } catch { /* unreadable */ } }
  const { refuse: wrongBranch, marks: branchMarks } = who.viaKey ? { refuse: new Map<string, string>(), marks: [] } : branchVerdicts(todo, { old: oldOf, people, sender: String(who.uid || ''), branches: new Set(shops.keys()) });
  const closedGroups = new Set<string>();
  if (closed) {
    const keep = saleGroups(todo, oldOf);
    for (const c of todo) if (typeof c.g === 'string' && c.g && !keep.has(groupOf(c)) && closedDayVerdict(c, lockedOld.get(c.t + '|' + c.id), closed, localDay, lockedOld.get('sales|' + c.rec?.returnOf)) === 'refuse') closedGroups.add(groupOf(c));
  }
  const refusedWhy: Record<string, string> = {}; // why, for the changes the device takes back (the cloud's copy comes with the reply)
  // 2026-11 audit: visible conflicts. An edit older than the cloud's copy (a device whose clock is behind) used to be
  // dropped without a word and the device kept showing its own version for good. Each plain write is remembered here
  // so that, after the batch, the ones the cloud did not take are answered with the cloud's copy (the device then
  // matches everyone else) and reported in `staleKeys`, with the version that lost kept for the owner.
  const upserts = []; // { i: position in stmts, k, t, id, at, rec, deleted }
  const stale: any[] = []; // { k, t, id, rec, deleted, stored? }
  // 2026-11 audit: the stock a sale or refund moves, and quotations made at the till, checked after the loop
  const moves = new Map<any, any>(); // receipt number → [movement]
  const liveEnd = []; // 2026-11-17 audit: people whose open live connections end (disabled, removed, new password)
  const saleByNumber = new Map<any, any>(); // receipt number → sale pushed in this request
  const lossMoves = []; // stock review (27 Nov 2026): hand changes that took stock off, checked after the loop
  // a delivery whose stock lines did not come with it (Pharmcare, 11 Dec 2026, src/deliverystock.ts): new deliveries of
  // this push and the delivery stock lines that came with them, checked after the loop
  const newDeliveries: any[] = [], deliveryMoves: any[] = [];
  let wanted: string[] = [];
  const pfCheck = new Map<any, any>(); // proforma key → a new quotation pushed by someone without the Proformas permission
  const upsertMerged = db.prepare(
    `INSERT INTO records (tenant, k, t, id, rec, deleted, at, origin, seq) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records))
     ON CONFLICT(tenant, k) DO UPDATE SET rec = excluded.rec, deleted = 0, at = excluded.at, origin = excluded.origin, seq = excluded.seq`);
  for (const ch of changes) {
    if (!ch || typeof ch.t !== 'string' || ch.id == null || typeof ch.at !== 'string') continue;
    if (typeof ch.op === 'string' && seen.has(ch.op)) { dupes++; continue; } // already applied: a repeat
    if (SERVER_ONLY.has(ch.t) && !who.viaKey) { refuse(ch); continue; }
    if (wrongBranch.has(groupOf(ch))) { refusedWhy[ch.t + '|' + ch.id] = `branch:${shops.get(wrongBranch.get(groupOf(ch))!) || 'another branch'}`; refuse(ch); continue; }
    if (closedGroups.has(groupOf(ch))) { refusedWhy[ch.t + '|' + ch.id] = 'closed'; refuse(ch); continue; }
    if (!ch.deleted && ch.t !== 'settings') { const rec = shaped(ch.t, ch.rec); if (!rec) { refuse(ch); continue; } ch.rec = rec; }
    // 2026-12 audit: a record sent without its id (or with another) gets the one it is stored under, so what the cloud
    // finds about it is kept per record: two below-price sales without ids used to leave one flag
    if (ch.t !== 'settings' && ch.rec && typeof ch.rec === 'object' && !Array.isArray(ch.rec) && String(ch.rec.id ?? '') !== String(ch.id)) ch.rec = { ...ch.rec, id: String(ch.id) };
    if (!who.viaKey) {
      if (prefsRefused(ch, who.uid)) { refuse(ch); continue; }
      const key = ch.t + '|' + ch.id;
      if (ch.t === 'drafts' && !ch.deleted) ch.rec = keepBasket(current.get(key), ch.rec);
      if (ch.t === 'sales' && !ch.deleted) ch.rec = fillCosts(ch.rec, { always: costless, before: current.get(key) || costRecs.get('sales|' + ch.rec?.returnOf), recs: costRecs });
      // a cashier desk token: made only in the person's own name, its sale never changed by someone else (src/cashierdesk.ts)
      if (ch.t === 'drafts' && !ch.deleted && !tokenChangeOk(current.get(key), ch.rec, who.uid)) { refuse(ch); continue; }
      const verdict = await decide(ch, current.get(key) || null, who.role, can);
      if (!verdict.ok) { refuse(ch); continue; }
    }
    const perm = GUARDED[ch.t];
    if (perm && !who.viaKey) {
      allowed[perm] ??= await can(perm);
      if (!allowed[perm] && !(ch.t === 'users' && (await ownProfileEdit(db, tenant, who, ch)))) { refuse(ch); continue; }
      if (ch.t === 'users' && (await adminChangeRefused(db, tenant, ch, who))) { refuse(ch); continue; }
      // roles review (30 Nov 2026, the owner's rule): only an administrator turns a role's switches on or off
      if (ch.t === 'roles' && who.role !== 'admin') { refuse(ch); continue; }
    }
    const id = String(ch.id);
    // Owner-only shared defaults, including protection against older installed clients.
    if (ch.t === 'settings') {
      const shared = (await existingRec(db, tenant, 'settings', 'settings')) || {};
      if (ch.deleted || id !== 'settings' || pharmacyChanged(shared, ch.rec || {})) { refuse(ch); continue; }
    }
    let rec = ch.rec;
    // Devices no longer hold password secrets, so a user edit (a rename, a role change) arrives without them: keep
    // whatever the server already stores. A real password set/change/reset still carries a fresh hash and wins. (0.2)
    if (ch.t === 'users' && (ch.deleted || rec?.disabled)) liveEnd.push(id); // 2026-11-17 audit: removed or disabled
    if (ch.t === 'users' && !ch.deleted && rec) {
      const old = await existingRec(db, tenant, 'users', id);
      rec = { ...rec };
      for (const f of ['sessionsFrom', 'sessionKeep', 'revoked']) delete rec[f]; // never from a device
      if (!rec.hash) { if (old) for (const f of USER_SECRETS) if (old[f] !== undefined) rec[f] = old[f]; }
      else {
        // a new password from a device (the person's own change, or an administrator's reset): every other pass of
        // theirs ends; the device of a person changing their own password stays signed in
        const fresh = !old || old.hash !== rec.hash;
        if (fresh && old) { Object.assign(rec, endSessions(String(who.uid) === id ? keepOf(who) : '')); liveEnd.push(id); }
        else if (old) for (const f of ['sessionsFrom', 'sessionKeep', 'revoked']) if (old[f] !== undefined) rec[f] = old[f];
      }
    }
    // 1.1 append-only tables: refuse any delete or overwrite, and stamp the actor + server time on audit rows so the
    // trail cannot be back-dated or attributed to someone else from a device.
    if (INSERT_ONLY.has(ch.t)) {
      if (ch.deleted) { refuse(ch); continue; }
      // stamp the real actor + server time on a staff device's audit row; the trusted pharmacy key (owner/enrolment)
      // keeps the record it sends
      if (ch.t === 'audit' && rec && !who.viaKey) rec = { ...rec, user: who.name || rec.user || '', date: new Date().toISOString() };
    }
    const body = ch.deleted ? null : JSON.stringify(rec ?? null);
    if (body && body.length > MAX_REC_BYTES) { refuse(ch); continue; } // 1.1 reject an oversized record
    if (!ch.deleted) { // 1.1 per-tenant record ceiling, counted at most once per request
      if (tenantCount === null) tenantCount = await recordCount(db, tenant);
      if (tenantCount >= MAX_TENANT_RECORDS && !countExact) { tenantCount = await recordCount(db, tenant, { exact: true }) + tenantAdded; countExact = true; }
      if (tenantCount >= MAX_TENANT_RECORDS) { refuse(ch); continue; }
      tenantCount++; tenantAdded++;
    }
    // step 18: closed days (worker/syncrules.ts closedDayVerdict)
    const dayVerdict = closedDayVerdict(ch, closed ? lockedOld.get(ch.t + '|' + id) : null, closed, localDay, closed ? lockedOld.get('sales|' + ch.rec?.returnOf) : null);
    if (dayVerdict === 'refuse') { refuse(ch); continue; }
    if (dayVerdict) dayFlags.push({ t: ch.t, id, rec, kind: dayVerdict });
    const k = ch.t + '|' + id;
    const at = storedAt(ch.at); // 1.3 the device's clock, clamped (worker/syncrules.ts)
    // roles review (30 Nov 2026, worker/policy.ts priceChangeNeed): a medicine's or batch's cost and selling prices
    // change only with their switches, or with a delivery or unit change in the same push. Checked on what the change
    // would actually store (after the field merge), against the stored copy, or the catalog's for a catalog medicine.
    if (!who.viaKey && (ch.t === 'products' || ch.t === 'batches') && !ch.deleted && rec) {
      const st = stored.get(k);
      const before = st ? st.rec : ch.t === 'products' ? catalogProduct(id) : null;
      const after = st ? mergeFields(st.rec, st.at, clampFields({ ...rec, id }, at), at) : rec;
      explained ??= explainedBy(changes);
      if (before && (await priceChangeNeed(ch.t, before, after, can, explained))) { refuse(ch); continue; }
    }
    const old = FIELD_TABLES.has(ch.t) && !ch.deleted && rec ? stored.get(k) : null;
    if (old) {
      // step 14: newer value of each field wins; the record's time becomes the newest field time. If the result is not
      // what the device sent, it is marked as the cloud's, so that device downloads the merged copy too.
      const incoming = clampFields({ ...rec, id }, at);
      const merged = mergeFields(old.rec, old.at, incoming, at);
      const unchanged = sameRecord(merged, old.rec);
      const asSent = sameRecord(merged, { ...incoming, updatedAt: merged.updatedAt });
      if (!unchanged) stmts.push(upsertMerged.bind(tenant, k, ch.t, id, JSON.stringify(merged), merged.updatedAt, asSent ? deviceId : 'server'));
      // every field the device sent was older than the cloud's: nothing changes here, so the device gets the cloud's copy
      else if (!asSent) stale.push({ k, t: ch.t, id, rec, deleted: false });
      stored.set(k, { rec: merged, at: merged.updatedAt });
    } else if (INSERT_ONLY.has(ch.t)) stmts.push(insertOnly.bind(tenant, k, ch.t, id, body, at, deviceId));
    else {
      stmts.push(upsert.bind(tenant, k, ch.t, id, body, ch.deleted ? 1 : 0, at, deviceId));
      upserts.push({ i: stmts.length - 1, k, t: ch.t, id, at, rec, deleted: !!ch.deleted });
      if (FIELD_TABLES.has(ch.t) && !ch.deleted && rec) stored.set(k, { rec: { ...rec, id }, at });
    }
    // a closed shift's cash-up, for the owner's evening summary (worker/cashups.ts): in the same transaction, not counted
    if (ch.t === 'shifts') for (const st of cashupStatements(db, tenant, id)) { stmts.push(st); ledger.add(stmts.length - 1); }
    const prior = current.get(k);
    if (NEEDS_OLD.has(ch.t)) { if (ch.deleted) current.delete(k); else current.set(k, rec); } // accepted: later changes see it
    if (ch.t === 'sales' && !ch.deleted && rec && !who.viaKey && !prior) newSales.add(k);
    if (ch.t === 'sales' && !ch.deleted && rec && !who.viaKey) toCheck.set(k, rec); // step 3: re-checked below
    if (!who.viaKey && !ch.deleted && rec) {
      if (ch.t === 'sales' && rec.number) saleByNumber.set(String(rec.number), rec);
      if (ch.t === 'movements' && (rec.type === 'Sale' || rec.type === 'Refund') && rec.ref) { const r = String(rec.ref); if (!moves.has(r)) moves.set(r, []); moves.get(r).push(rec); }
      if (ch.t === 'movements' && CORRECTION_TYPES.has(rec.type) && Number(rec.qty) < 0) lossMoves.push({ ...rec, id });
      if (ch.t === 'purchases' && !prior && !rec.imported) newDeliveries.push({ ...rec, id });
      if (ch.t === 'movements' && (rec.type === 'Purchase' || rec.type === 'Purchase edit')) deliveryMoves.push(rec);
      if (ch.t === 'proformas' && !prior && !(await can('proformas'))) pfCheck.set(k, rec);
    }
    if (typeof ch.op === 'string' && ch.op.length <= 64) { stmts.push(remember.bind(tenant, ch.op, nowIso)); ledger.add(stmts.length - 1); seen.add(ch.op); }
  }
  // step 3 (worker/anomalies.ts): re-check each accepted sale's money. Findings are stored next to the sale, in the
  // same transaction, for whoever may read the audit log; the sale itself is never refused for them.
  // 2026-11 audit: a seller's new quotations are checked like sales (their prices are trusted when they are sold)
  const toCheckAll = [...toCheck.values(), ...pfCheck.values()];
  const finding = (rec: any) => { stmts.push(insertOnly.bind(tenant, 'anomalies|' + rec.id, 'anomalies', rec.id, JSON.stringify(rec), nowIso, 'server')); ledger.add(stmts.length - 1); }; // not one of the device's own changes
  if (toCheckAll.length) {
    // a kit line also needs its components (their prices make the kit's price, src/kits.ts); a kit's own record lists
    // them, so they are fetched in a second step below
    const ids = [...new Set<any>(toCheckAll.flatMap((r) => (Array.isArray(r.items) ? r.items : []).flatMap((i: any) => [String(i?.id ?? ''), ...(Array.isArray(i?.kit?.components) ? i.kit.components.map((c: any) => String(c?.id ?? '')) : [])])))].filter(Boolean);
    const products = new Map<any, any>();
    if (ids.length) {
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(ids)).all();
      for (const r of results || []) { try { products.set(r.id, JSON.parse(r.rec)); } catch { /* skip */ } }
      const more = [...new Set<any>([...products.values()].flatMap((p) => (Array.isArray(p?.kit?.items) ? p.kit.items.map((x: any) => String(x?.productId ?? '')) : [])))].filter((x) => x && !products.has(x));
      if (more.length) {
        const { results: r2 } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(more)).all();
        for (const r of r2 || []) { try { products.set(r.id, JSON.parse(r.rec)); } catch { /* skip */ } }
      }
    }
    // a built-in catalog medicine this pharmacy never edited is not stored: its price is the catalog's
    const col = Object.fromEntries(CATALOG.columns.map((c, i) => [c, i]));
    for (const id of ids) if (!products.has(id) && /^cat-\d+$/.test(id)) {
      const row = CATALOG.rows[Number(id.slice(4)) - 1];
      if (row) products.set(id, { price: row[col.price], wholesale: row[col.wholesale] });
    }
    // step 20: the pushing role's discount ceiling (null = no limit; administrators never have one)
    const ceilingOf = async (role: string) => maxDiscountOf({ roles: (await Promise.all(roleIds(role).map((id) => existingRec(db, tenant, 'roles', id).then((r: any) => r && { ...r, id }).catch(() => null)))).filter(Boolean) }, role);
    let maxDiscount: any = null;
    if (who.role !== 'admin') {
      maxDiscount = await ceilingOf(who.role);
    }
    // the quotations these sales say they are: from this push, else the cloud (null when it has none)
    const pfIds = [...new Set<any>([...toCheck.values()].map((x) => x.proformaId).filter(Boolean).map(String))];
    const pfs = new Map<any, any>(pfIds.filter((x) => current.has('proformas|' + x)).map((x) => [x, current.get('proformas|' + x)]));
    const missing = pfIds.filter((x) => !pfs.has(x));
    if (missing.length) {
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'proformas' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(missing)).all();
      for (const r of results || []) { try { pfs.set(r.id, JSON.parse(r.rec)); } catch { /* unreadable */ } }
    }
    // Nov 2026 (src/returns.ts): each return of part of a sale, with that sale and its other returns (cloud + this push)
    const retOf = [...new Set<any>([...toCheck.values()].filter((x) => x.returnOf).map((x) => String(x.returnOf)))];
    const returned = new Map<any, any>(retOf.map((id) => [id, { sale: current.get('sales|' + id) ?? null, others: [] }]));
    if (retOf.length) {
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND (id IN (SELECT value FROM json_each(?2)) OR json_extract(rec, '$.returnOf') IN (SELECT value FROM json_each(?2)))").bind(tenant, JSON.stringify(retOf)).all();
      for (const r of results || []) {
        let x; try { x = JSON.parse(r.rec); } catch { continue; }
        if (returned.has(String(r.id)) && !x.returnOf) { if (!returned.get(String(r.id)).sale) returned.get(String(r.id)).sale = x; }
        else if (x.returnOf && returned.has(String(x.returnOf)) && !toCheck.has('sales|' + r.id)) returned.get(String(x.returnOf)).others.push({ ...x, id: r.id });
      }
      for (const x of toCheck.values()) if (x.returnOf && returned.has(String(x.returnOf))) returned.get(String(x.returnOf)).others.push(x);
    }
    // 2026-11-29 (src/loyalty.ts): the vouchers these sales took (this push, else the cloud) and the loyalty rates
    const vIds = [...new Set<any>([...toCheck.values()].map((x) => x.rewards?.voucherId).filter(Boolean).map(String))];
    const vouchers = new Map<any, any>(vIds.filter((x) => current.has('vouchers|' + x)).map((x) => [x, current.get('vouchers|' + x)]));
    for (const x of vIds.filter((v) => !vouchers.has(v))) vouchers.set(x, (await existingRec(db, tenant, 'vouchers', x).catch(() => null)) ?? null);
    const shared = toCheck.size ? await existingRec(db, tenant, 'settings', 'settings').catch(() => null) : null;
    const loyaltyCfg = [...toCheck.values()].some((x) => x.rewards) ? loyaltyOf(shared) : null;
    // branch prices (1.46): a sale at a branch with its own price is checked against that price, only while it is on
    const branchCfg = shared?.branchPrices ? shared : undefined;
    let deskFeature = false;
    try { deskFeature = JSON.parse(who.tenantRow?.features || '{}').cashierDesk === true; } catch { /* unreadable: off */ }
    const roleHas = async (role: string, perm: string) => { const s: any = await permsOf(env, tenant, role); return s === 'all' || s.has(perm); };
    for (const [saleKey, sale] of toCheck) {
      // step 8: a sale left partly unpaid, to a client with a credit limit: what they owed before it, from the cloud's
      // own records (the Debtors figure: unpaid credit sales not refunded, less their payments; an insurer's share is
      // the insurer's debt, not the client's, step 22)
      let credit = null;
      const cid = String(sale.customerId || '');
      if (cid && cid !== 'walk-in' && Number(sale.total) - Number(sale.paid ?? sale.total) - (Number(sale.insurance?.share) || 0) > 0.5) {
        const limit = Number((await existingRec(db, tenant, 'customers', cid))?.creditLimit) || 0;
        if (limit > 0) {
          // 1.56: what clients merged into this one still owe counts too (src/custmerge.ts)
          const linked = (await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = 'customers' AND deleted = 0 AND (id = ?2 OR COALESCE(json_extract(rec, '$.mergedInto'), '') != '')").bind(tenant, cid).all()).results || [];
          const same = JSON.stringify([cid, ...[...clientAliases(linked.map((r: any) => ({ ...JSON.parse(r.rec || '{}'), id: String(r.id) })))].filter(([, to]) => to === cid).map(([from]) => from)]);
          const [unpaid, paidIn] = await db.batch([
            db.prepare("SELECT COALESCE(SUM(json_extract(rec, '$.total') - COALESCE(json_extract(rec, '$.paid'), json_extract(rec, '$.total')) - COALESCE(json_extract(rec, '$.insurance.share'), 0)), 0) v FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND id != ?3 AND json_extract(rec, '$.customerId') IN (SELECT value FROM json_each(?2)) AND COALESCE(json_extract(rec, '$.status'), '') != 'refunded'").bind(tenant, same, String(sale.id)),
            db.prepare("SELECT COALESCE(SUM(json_extract(rec, '$.amount')), 0) v FROM records WHERE tenant = ?1 AND t = 'payments' AND deleted = 0 AND json_extract(rec, '$.kind') = 'customer' AND json_extract(rec, '$.partyId') IN (SELECT value FROM json_each(?2))").bind(tenant, same),
          ], 'read');
          credit = { limit, owed: Number(unpaid.results?.[0]?.v || 0) - Number(paidIn.results?.[0]?.v || 0) };
        }
      }
      const proforma = sale.proformaId ? pfs.get(String(sale.proformaId)) ?? null : undefined;
      // cashier desk (src/cashierdesk.ts): who took the money, and is it what the dispenser sent? Its prices and discount
      // are the dispenser's, so they are judged by the dispenser's role; only when the token the cloud already held says so
      const since = deskFeature ? deskSince(shared, sale.branchId) : '';
      let judge = can, ceiling = maxDiscount, deskFound: any[] = [];
      if (since && newSales.has(saleKey)) {
        const token = sale.desk?.id ? await existingRec(db, tenant, 'drafts', String(sale.desk.id)).catch(() => null) : null;
        const by = sale.payApproval?.byId ? await existingRec(db, tenant, 'users', String(sale.payApproval.byId)).catch(() => null) : null;
        const approved = !!by && by.active !== false && (by.role === 'admin' || await roleHas(roleKey(by), 'approve'));
        deskFound = deskFindings(sale, { since, mayPay: await can('pos.pay'), approved, token });
        const sender = token?.kind === 'desk' && matchesToken(sale, token) ? await existingRec(db, tenant, 'users', String(token.userId)).catch(() => null) : null;
        if (sender) {
          judge = (perm: string) => (perm === 'pos.discount' || perm === 'pos.price_edit' ? roleHas(roleKey(sender), perm) : can(perm));
          ceiling = await ceilingOf(roleKey(sender));
        }
      }
      const found = await saleFindings(sale, products, judge, { credit, maxDiscount: ceiling, proforma, settings: branchCfg, offers: shared, returned: sale.returnOf ? returned.get(String(sale.returnOf)) : undefined,
        rewards: { voucher: sale.rewards?.voucherId ? vouchers.get(String(sale.rewards.voucherId)) ?? null : undefined, cfg: loyaltyCfg } });
      found.push(...deskFound);
      const fp = fingerprint(moneyView(sale));
      found.forEach((f, n) => finding({ id: `${sale.id}~${f.kind}${n}~${fp}`, saleId: sale.id, saleNumber: sale.number || '', saleDate: sale.date || '', branchId: sale.branchId || '', cashier: sale.cashier || '',
        pushedBy: who.name || '', kind: f.kind, detail: f.detail, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso }));
    }
    for (const pf of pfCheck.values()) {
      const found = await saleFindings({ ...pf, proformaId: undefined }, products, can, { maxDiscount });
      const fp = fingerprint(moneyView(pf));
      found.forEach((f, n) => finding({ id: `pf:${pf.id}~${f.kind}${n}~${fp}`, saleId: pf.id, saleNumber: pf.number || 'Proforma', saleDate: pf.date || '', branchId: pf.branchId || '', table: 'proformas',
        cashier: pf.createdBy || '', pushedBy: who.name || '', kind: f.kind, detail: `Proforma ${pf.number || ''}: ${f.detail}`, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso }));
    }
  }
  // 2026-11 audit: the stock each sale and refund in this push moved, against that sale (worker/anomalies.ts)
  if (moves.size) {
    const want = [...moves.keys()].filter((ref) => !saleByNumber.has(ref));
    const found = new Map<any, any>(saleByNumber);
    if (want.length) {
      const { results } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND json_extract(rec, '$.number') IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify(want)).all();
      for (const r of results || []) { try { const x = JSON.parse(r.rec); found.set(String(x.number), x); } catch { /* unreadable */ } }
    }
    // 2026-11-17 audit: count the movements already stored for each receipt too, so extra stock taken against a real
    // sale in a later push is caught (the check used to see one push at a time)
    const pushed = new Set<any>([...moves.values()].flat().map((m) => String(m.id)));
    const { results: before } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.type') IN ('Sale', 'Refund') AND json_extract(rec, '$.ref') IN (SELECT value FROM json_each(?2))").bind(tenant, JSON.stringify([...moves.keys()])).all();
    for (const r of before || []) { try { const x = JSON.parse(r.rec); if (!pushed.has(String(x.id)) && moves.has(String(x.ref))) moves.get(String(x.ref)).unshift(x); } catch { /* unreadable */ } }
    for (const [ref, list] of moves) {
      const sale = found.get(ref) || null;
      const fp = fingerprint(list.map((m: any) => m.id).sort().join(','));
      stockFindings(ref, list, sale).forEach((f, n) => finding({ id: `stock:${ref}~${n}~${fp}`, saleId: sale?.id || ref, saleNumber: ref, saleDate: sale?.date || list[0]?.date || '', branchId: list[0]?.branchId || '', table: 'movements',
        cashier: sale?.cashier || list[0]?.user || '', pushedBy: who.name || '', kind: f.kind, detail: f.detail, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso }));
    }
  }
  // stock review (27 Nov 2026): stock taken off by hand over the pharmacy's limits (worker/anomalies.ts). The finding's
  // id follows the movement (or the day and how many limits its total has passed), so a re-sent push adds nothing.
  if (lossMoves.length) {
    const fetchRecs = async (table: string, ids: any) => {
      const m = new Map<any, any>();
      if (!ids.length) return m;
      const { results } = await db.prepare("SELECT id, rec FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0 AND id IN (SELECT value FROM json_each(?3))").bind(tenant, table, JSON.stringify(ids)).all();
      for (const r of results || []) { try { m.set(r.id, JSON.parse(r.rec)); } catch { /* unreadable */ } }
      return m;
    };
    const prods = await fetchRecs('products', [...new Set<any>(lossMoves.map((m) => String(m.productId)))]);
    const lots = await fetchRecs('batches', [...new Set<any>(lossMoves.map((m) => m.batchId).filter(Boolean).map(String))]);
    const settingsRec = await existingRec(db, tenant, 'settings', 'settings').catch(() => null);
    const costOf = (m: any) => Number(lots.get(String(m.batchId))?.cost) || Number(prods.get(String(m.productId))?.cost) || catalogCost(String(m.productId));
    const names = new Map<any, any>([...prods].map(([id, p]) => [id, p?.name || id]));
    for (const id of lossMoves.map((m) => String(m.productId))) if (!names.has(id) && /^cat-(\d+)$/.test(id)) names.set(id, CATALOG.rows[Number(id.slice(4)) - 1]?.[0] || id);
    const pushedIds = JSON.stringify(lossMoves.map((m) => String(m.id)));
    const dayBefore = async (branchId: any, day: string) => {
      // the day in Uganda (UTC+3), as an ISO range; movements of this push are left out (they are counted by the caller)
      const start = new Date(Date.parse(day + 'T00:00:00Z') - 3 * 3600e3).toISOString(), end = new Date(Date.parse(day + 'T00:00:00Z') + 21 * 3600e3).toISOString();
      const { results } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3 AND json_extract(rec, '$.qty') < 0 AND json_extract(rec, '$.type') IN ('Adjustment', 'Inventory edit', 'Stock count', 'Expired write-off') AND id NOT IN (SELECT value FROM json_each(?4))").bind(tenant, start, end, pushedIds).all();
      const before = [];
      for (const r of results || []) { try { const x = JSON.parse(r.rec); if ((x.branchId || 'main') === branchId) before.push(x); } catch { /* unreadable */ } }
      const more = await fetchRecs('batches', [...new Set<any>(before.map((x) => x.batchId).filter((b) => b && !lots.has(String(b))).map(String))]);
      const morep = await fetchRecs('products', [...new Set<any>(before.map((x) => String(x.productId)).filter((p) => !prods.has(p)))]);
      const cost = (x: any) => Number((lots.get(String(x.batchId)) || more.get(String(x.batchId)))?.cost) || Number((prods.get(String(x.productId)) || morep.get(String(x.productId)))?.cost) || catalogCost(String(x.productId));
      return before.reduce((a, x: any) => a - Number(x.qty) * cost(x), 0);
    };
    const found = await stockLossFindings(lossMoves, { costOf, settings: settingsRec || {}, dayBefore, dayOf: localDay, names });
    for (const f of found) {
      const m = f.move;
      finding({ id: m ? `loss:${m.id}` : `lossday:${f.branchId}:${f.day}~${f.step}`, saleId: m ? m.id : `${f.branchId}:${f.day}`, saleNumber: m ? m.ref || m.type : 'Stock losses', saleDate: m ? m.date || '' : f.day,
        branchId: f.branchId, table: 'movements', cashier: m ? m.user || '' : '', pushedBy: who.name || '', kind: f.kind, detail: f.detail, amount: f.amount, reviewed: false, createdAt: nowIso, updatedAt: nowIso });
    }
  }
  // a new delivery that arrived without (all of) its stock lines: the stock is not in, so the owner hears of it at once
  // (Findings, and the evening summary) instead of at the weekly stock audit. The delivery itself is kept: refusing it
  // would only park it on the till. The finding's id follows the delivery, so a re-sent push adds nothing.
  // A delivery is sent before its stock lines, so a very large one (or everything sent again after a restore) can have
  // them in a later request, and a person may put them back: its finding is marked checked once the stock is all in.
  if (newDeliveries.length || deliveryMoves.length) {
    const waiting: any[] = []; // open findings of deliveries this push may have completed: { f, p }
    if (deliveryMoves.length) {
      const { results } = await db.prepare("SELECT f.rec f, p.rec p FROM records f JOIN records p ON p.tenant = f.tenant AND p.k = 'purchases|' || substr(f.id, 9) WHERE f.tenant = ?1 AND f.t = 'anomalies' AND f.id LIKE 'nostock:%' AND f.deleted = 0 AND p.deleted = 0 AND json_extract(f.rec, '$.reviewed') IS NOT 1").bind(tenant).all();
      for (const r of results || []) { try { waiting.push({ f: JSON.parse(r.f), p: JSON.parse(r.p) }); } catch { /* unreadable */ } }
    }
    const pushedIds = new Set<string>(deliveryMoves.map((m) => String(m.id)));
    const deliveries = [...newDeliveries, ...waiting.map((x) => x.p)];
    const all = deliveries.length ? [...deliveryMoves, ...(await storedDeliveryMoves(db, tenant, deliveries, localDay(nowIso))).filter((m: any) => !pushedIds.has(String(m.id)))] : [];
    // 1.57: a new delivery names its stock lines (stockIds); the ones neither in this push nor stored are asked for, and
    // the device that sent it sends them again (src/sync.ts sendWanted)
    const named = [...new Set<string>(newDeliveries.flatMap((p) => (Array.isArray(p.stockIds) ? p.stockIds : []).slice(0, 500).map(String)))].filter((id) => !pushedIds.has(id));
    if (named.length) {
      const { results } = await db.prepare('SELECT k FROM records WHERE tenant = ?1 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(named.map((id) => 'movements|' + id))).all();
      const have = new Set((results || []).map((r: any) => r.k));
      wanted = named.map((id) => 'movements|' + id).filter((k) => !have.has(k));
    }
    for (const p of newDeliveries) {
      const lines = missingStock(p, all);
      if (!lines.length) continue;
      const names = lines.slice(0, 5).map((l: any) => l.name).join(', ') + (lines.length > 5 ? ` and ${lines.length - 5} more` : '');
      finding({ id: `nostock:${p.id}`, saleId: p.id, saleNumber: p.number || 'Delivery', saleDate: p.date || '', branchId: p.branchId || '', table: 'purchases', cashier: p.receivedBy || '', pushedBy: who.name || '',
        kind: 'delivery-no-stock', detail: `Delivery ${p.number || ''} from ${p.supplierName || 'a supplier'} arrived without the stock of ${lines.length} of its ${(p.items || []).length} lines (${names}). Open it in Purchase History to put the stock back.`,
        amount: missingValue(lines), reviewed: false, createdAt: nowIso, updatedAt: nowIso });
    }
    for (const { f, p } of waiting) {
      if (missingStock(p, all).length) continue;
      const done = { ...f, reviewed: true, reviewedBy: 'RxPOS', reviewedAt: nowIso, detail: `${f.detail} Its stock is in now.`, updatedAt: nowIso };
      stmts.push(upsert.bind(tenant, 'anomalies|' + f.id, 'anomalies', f.id, JSON.stringify(done), 0, nowIso, 'server')); ledger.add(stmts.length - 1);
    }
  }
  // step 18: the closed-day findings, next to the records, for whoever may read the audit log (as the sale checks)
  const LABEL: Record<string, any> = { sales: 'Sale', expenses: 'Expense', payments: 'Payment', bankTx: 'Bank transaction', purchases: 'Delivery', supplierReturns: 'Return to supplier', movements: 'Stock change' };
  for (const f of dayFlags) {
    const r = f.rec, day = recordDay(r, localDay);
    const what = `${LABEL[f.t] || f.t}${r.number ? ' ' + r.number : ''}${f.t === 'movements' && r.type ? ` (${r.type})` : ''}`;
    const detail = f.kind === 'late' ? `${what} dated ${day} was recorded after that day was closed` : `${what} from ${day}, a closed day, was refunded`;
    const aid = `${f.t}:${f.id}~${f.kind}`;
    const rec = { id: aid, saleId: f.id, saleNumber: r.number || LABEL[f.t] || f.t, saleDate: r.date || '', branchId: r.branchId || '', table: f.t,
      cashier: r.cashier || r.by || r.user || r.receivedBy || r.createdBy || '', pushedBy: who.name || '', kind: f.kind, detail,
      amount: Math.abs(Number(r.total ?? r.amount ?? 0)) || 0, reviewed: false, createdAt: nowIso, updatedAt: nowIso };
    stmts.push(insertOnly.bind(tenant, 'anomalies|' + aid, 'anomalies', aid, JSON.stringify(rec), nowIso, 'server'));
    ledger.add(stmts.length - 1);
  }
  // 1.60: kept, but for a branch the person doesn't work at (a new sale, or a change by an app that doesn't say who made it)
  for (const { ch, branch, person, newSale } of branchMarks) {
    if (refusedKeys.includes(ch.t + '|' + ch.id) || (ch.t === 'movements' && ['Sale', 'Refund'].includes(ch.rec?.type))) continue;
    const r = ch.rec || oldOf(ch) || {}, what = `${LABEL[ch.t] || { shifts: 'Shift', stockCounts: 'Stock count', countItems: 'Counted medicine', cashMoves: 'Cash in or out', purchaseOrders: 'Purchase order', dayCloses: 'Day close' }[ch.t as 'shifts'] || ch.t}${r.number ? ' ' + r.number : ''}`;
    finding({ id: `${ch.t}:${ch.id}~branch~${person.id}`, saleId: String(ch.id), saleNumber: r.number || what, saleDate: r.date || ch.at, branchId: branch, table: ch.t, cashier: r.cashier || person.name, pushedBy: who.name || '', kind: 'branch',
      detail: newSale ? `${what} was made at ${shops.get(branch) || branch} by ${person.name}, who doesn't work there. It was kept.` : `${what} of ${shops.get(branch) || branch} was changed while ${person.name}, who doesn't work there, was signed in. It was kept.`,
      amount: Math.abs(Number(r.total ?? r.amount ?? 0)) || 0, reviewed: false, createdAt: nowIso, updatedAt: nowIso });
  }
  // step 15: this push's new rows go into the cached count with the records (an update counted as new is corrected at
  // the next hourly count; it can only make the count high, and a high count is re-counted before refusing)
  if (tenantAdded) { stmts.push(db.prepare('UPDATE tenant_counts SET n = n + ?2 WHERE tenant = ?1').bind(tenant, tenantAdded)); ledger.add(stmts.length - 1); }
  // the whole request in one transaction (D1 and libSQL batches are atomic): a sale and its stock movements land together
  let applied = 0;
  if (stmts.length) {
    const res = await db.batch(stmts);
    res.forEach((r: any, i: unknown) => { if (!ledger.has(i)) applied += r.meta?.changes || 0; });
    for (const u of upserts) if (!(res[u.i]?.meta?.changes > 0)) stale.push(u); // the cloud kept its own copy
  }
  // the new Android app with its screen off: a message from this person wakes the phones of whoever it is for
  if (who.uid) {
    const fresh = upserts.filter((u: any) => u.t === 'messages' && !u.deleted && u.rec?.fromId === who.uid && !u.rec.call && !u.rec.deleted && !u.rec.editedAt && !stale.includes(u) && Date.now() - Date.parse(u.rec.date) < 10 * 60e3);
    if (fresh.length) ctx?.waitUntil?.(pushChat(env, db, { tenant, uid: who.uid, messages: fresh.map((u: any) => u.rec) }).catch((e: any) => console.warn('chat push failed', e.message)));
  }
  // 2026-11 audit: answer each change the cloud did not take with its own copy, and keep the version that lost
  const staleKeys = [];
  const staleRows = [];
  if (stale.length) {
    const { results } = await db.prepare('SELECT k, t, id, rec, deleted, at, seq FROM records WHERE tenant = ?1 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify([...new Set<any>(stale.map((x) => x.k))])).all();
    const byK = new Map<any, any>((results || []).map((r: any) => [r.k, r]));
    const bare = (r: any) => { if (!r || typeof r !== 'object') return r ?? null; const { updatedAt: _u, _f, ...x } = r; return x; };
    const lost = [];
    for (const x of stale as any[]) {
      const row: any = byK.get(x.k);
      // only when the cloud's copy is newer: the same time is a repeat of what it already has, not a conflict
      if (!row || (x.at && !(row.at > x.at))) continue;
      staleKeys.push(x.k);
      staleRows.push(row);
      let theirs;
      try { theirs = row.rec ? JSON.parse(row.rec) : null; } catch { theirs = null; }
      const same = !!row.deleted === !!x.deleted && sameRecord(bare(theirs), bare(x.rec ? { ...x.rec, id: x.id } : null));
      if (same || who.viaKey) continue;
      const fp = fingerprint(JSON.stringify(x.rec ?? null));
      const label = { sales: 'Sale', expenses: 'Expense', payments: 'Payment', bankTx: 'Bank transaction', purchases: 'Delivery', products: 'Medicine', customers: 'Client', suppliers: 'Supplier', batches: 'Batch' }[x.t as 'sales'] || x.t;
      const what = `${label}${x.rec?.number ? ' ' + x.rec.number : x.rec?.name ? ' ' + x.rec.name : ''}`;
      const aid = `${x.t}:${x.id}~stale~${fp}`;
      lost.push(insertOnly.bind(tenant, 'anomalies|' + aid, 'anomalies', aid, JSON.stringify({
        id: aid, saleId: x.id, saleNumber: x.rec?.number || what, saleDate: x.rec?.date || '', branchId: x.rec?.branchId || '', table: x.t, cashier: '', pushedBy: who.name || '', kind: 'stale',
        detail: `${x.deleted ? 'A removal of' : 'A change to'} ${what} from ${who.name || 'a device'} was older than the cloud's copy, so it was not applied (is that device's clock behind?). The version that was not applied is kept here.`,
        amount: 0, lost: JSON.stringify(x.deleted ? { deleted: true } : x.rec ?? null).slice(0, 20000), reviewed: false, createdAt: nowIso, updatedAt: nowIso,
      }), nowIso, 'server'));
    }
    if (lost.length) await db.batch(lost).catch((e: any) => console.warn('stale findings not saved', e.message));
  }
  // 1.60: the cloud's copy of everything refused whole, for the device to go back to; a key without one was never here
  const backKeys = Object.keys(refusedWhy);
  const backRows = backKeys.length ? (await db.prepare('SELECT t, id, rec, deleted, at, seq FROM records WHERE tenant = ?1 AND k IN (SELECT value FROM json_each(?2))').bind(tenant, JSON.stringify(backKeys)).all()).results || [] : [];
  // keep the op ledger small: ops older than 60 days can't be repeats any more (devices retry within minutes or days)
  if (ops.length && Math.random() < 0.01) await db.prepare('DELETE FROM sync_ops WHERE tenant = ?1 AND at < ?2').bind(tenant, new Date(Date.now() - 60 * 864e5).toISOString()).run().catch(() => {});
  // Tell the pharmacy's other devices to pull, while this reply is being prepared (not one after the other)
  if (applied && liveEnd.length) await closeLive(env, tenant, liveEnd);
  if (applied && env.HUB) {
    const notified = env.HUB.get(env.HUB.idFromName(tenant)).fetch('https://hub/notify', { method: 'POST', body: JSON.stringify({ from: deviceId }), signal: AbortSignal.timeout(5000) }).catch((e: any) => console.warn('sync notification failed', e.message));
    ctx?.waitUntil(notified);
  }

  // The page of changes and the latest sequence number are read in one transaction: one round trip to the database
  // instead of two, and both see the same moment (a record saved in between can't be skipped)
  const [pageRes, maxRes, epochRes] = await db.batch([
    // A device normally skips the records it sent itself. A full download (`all`, sync.js FULL_PULL) includes them: a
    // device that lost its own copy, or shares its device id with another one, gets everything back.
    // Faster sync, stage 2: a full download may ask for the core first (`phase: 'core'`: what selling, stock and debts
    // need) and the history after (`phase: 'history'`), both split by the same rule (HISTORY_SQL) at a cutoff date the
    // app chose when the download began, so every record is in exactly one of them.
    db.prepare(`SELECT t, id, rec, deleted, at, seq FROM records WHERE tenant = ?1 AND seq > ?2 AND (?5 = 1 OR origin IS NOT ?3)${phase === 'core' ? ` AND NOT (${HISTORY_SQL})` : phase === 'history' ? ` AND (${HISTORY_SQL})` : ''} ORDER BY seq LIMIT ?4`)
      .bind(tenant, Number(since) || 0, deviceId, limit + 1, all === true ? 1 : 0, ...(phase ? [cutoff] : [])),
    db.prepare('SELECT MAX(seq) m FROM records WHERE tenant = ?1').bind(tenant),
    db.prepare(EPOCH_SQL).bind(epochKey(tenant)), // 1.4 restore epoch (1.42: this pharmacy's own, changes only when it is restored)
  ], 'read');
  const results = pageRes.results || [];
  const maxSeq = maxRes.results?.[0]?.m;
  const epoch = epochRes.results?.[0]?.v || '0';
  const more = results.length > limit;
  const page = more ? results.slice(0, limit) : results;
  const cursor = more ? page[page.length - 1].seq : Math.max(maxSeq || 0, Number(since) || 0);
  // 2026-11 audit: each role receives only the tables its screens use (worker/policy.ts READ_GROUPS); `view` tells
  // the device which, so it downloads everything again when the person's role is given more (src/sync.ts)
  const view = await deviceView(env, who, deviceId, readView(who.viaKey ? 'all' : (permSet ??= await permsOf(env, tenant, who.role))));
  const W = all === true ? windowOf(body) : null; // stage 4: a full download for a device keeping recent history
  const hides = view.hidden.size > 0;
  const uid = who.viaKey ? '' : who.uid;
  const shown = page.filter((r: any) => !(hides && view.hidden.has(r.t)) && !(W && !keepsRow(r, W)) && !dmHidden(r.t, r.rec, uid));
  // the cloud's copies of the changes it did not take, after the page (a device applies the newer copy of a record)
  const back = staleRows.filter((r: any) => !view.hidden.has(r.t) && !dmHidden(r.t, r.rec, uid));
  // Build the response by hand so records stored as JSON text are not parsed and re-serialised (keeps CPU low)
  const items = [...shown, ...back].map((r: any) => itemJson(r, view.key, String(uid || '')));
  return json(`{"changes":[${items.join(',')}],"cursor":${cursor},"more":${more},"applied":${applied},"refused":${refused},"refusedKeys":${JSON.stringify(refusedKeys)},"staleKeys":${JSON.stringify(staleKeys)},${wanted.length ? `"wanted":${JSON.stringify(wanted)},` : ''}${backKeys.length ? `"refusedWhy":${JSON.stringify(refusedWhy)},"putBack":[${backRows.filter((r: any) => !view.hidden.has(r.t) && !dmHidden(r.t, r.rec, uid)).map((r: any) => itemJson(r, view.key, String(uid || ''))).join(',')}],` : ''}"dupes":${dupes},"protocol":2,"limit":${limit},"phase":${JSON.stringify(phase)},"window":${JSON.stringify(W)},"epoch":${JSON.stringify(epoch)},"tenant":${JSON.stringify(tenant)},"view":${JSON.stringify(view.key)},"serverTime":${Date.now()},"gzipUploads":true}`); // 1.47: this cloud (and Hub) reads compressed uploads (worker/body.ts)
}

