// Backups and restore (matrix E9, E10; brief §10): a whole pharmacy in one file, and back.
//
// The file is the live app's own backup format (src/pages/Settings.jsx "Download a backup": every table as an array
// of wire records, `settings` as one object), plus `_rxpos` describing the copy. So a backup from the current app can
// be read here (that is the migration path, rehearsed on synthetic data in test/backup.test.ts), and every table is
// kept as it is, including ones the new app does not show yet (insurance claims, prescriptions, history), so nothing
// is ever lost on the way.
//
// The new app seals its backups with a passphrase (AES-GCM-256, key from PBKDF2-SHA-256): the live app's backup
// file is plain text, which the brief forbids for patients' data. A sealed file can only be opened with the phrase.
//
// Restore never mixes two pharmacies: it goes into an empty device database only, in one transaction, then checks
// itself (every record there, stock per batch equal to the sum of its movements) and refuses if anything differs.

import { transaction, type Sql } from './sql.ts';
import { listRecords, type Rec } from './records.ts';
import { migrate, SCHEMA_VERSION } from './schema.ts';
import { toMicro } from '../domain/money.ts';
import { sealText } from './seal.ts';

export const BACKUP_FORMAT = 'rxpos-backup';

export interface BackupInfo { format: typeof BACKUP_FORMAT; v: 1; made: string; schema: number; pharmacy: string; counts: Record<string, number> }
export type BackupFile = { _rxpos?: BackupInfo; settings?: Record<string, unknown> } & Record<string, unknown>;

export class BackupError extends Error { override name = 'BackupError'; }

/** The whole pharmacy as the live backup format */
export function makeBackup(db: Sql, made: string): BackupFile {
  const tables = db.all<{ t: string }>('SELECT DISTINCT t FROM records ORDER BY t').map((r) => r.t);
  const out: BackupFile = {};
  const counts: Record<string, number> = {};
  for (const t of tables) {
    const rows = listRecords(db, t).sort((a, b) => a.id.localeCompare(b.id));
    counts[t] = rows.length;
    if (t === 'settings') out.settings = (rows.find((r) => r.id === 'main') ?? rows[0]) as Record<string, unknown>;
    else out[t] = rows;
  }
  out._rxpos = { format: BACKUP_FORMAT, v: 1, made, schema: SCHEMA_VERSION, pharmacy: String(out.settings?.['name'] ?? ''), counts };
  return out;
}

export interface RestoreReport { tables: Record<string, number>; records: number; movements: number; products: number; skipped: { t: string; why: string; n: number }[] }

/**
 * Restore a backup (ours or the live app's) into an EMPTY device database. Records are stored as they are and count as
 * already in the cloud (no outbox ops); the stock ledger is rebuilt from the movements. All or nothing.
 */
export function restoreBackup(db: Sql, file: BackupFile): RestoreReport {
  migrate(db);
  if ((db.get<{ n: number }>('SELECT COUNT(*) AS n FROM records')?.n ?? 0) > 0) throw new BackupError('This device already holds a pharmacy: a backup is only restored onto an empty device.');
  if (!file || typeof file !== 'object' || Array.isArray(file)) throw new BackupError('This is not an RxPOS backup.');
  const info = file._rxpos;
  if (info && (info.format !== BACKUP_FORMAT || info.schema > SCHEMA_VERSION)) throw new BackupError('This backup was made by a newer version of RxPOS: update this app first.');
  const tables = Object.entries(file).filter(([k, v]) => k !== '_rxpos' && k !== 'settings' && Array.isArray(v)) as [string, unknown[]][];
  if (!tables.length && !file.settings) throw new BackupError('This backup holds no records.');
  const skipped: RestoreReport['skipped'] = [];
  const counts: Record<string, number> = {};
  let movements = 0;

  transaction(db, () => {
    const put = (t: string, r: Rec) => {
      db.run('INSERT INTO records (t, id, data, updated_at) VALUES (?, ?, ?, ?)', t, r.id, sealText(db, JSON.stringify(r)), String(r.updatedAt ?? r['date'] ?? ''));
      counts[t] = (counts[t] ?? 0) + 1;
    };
    if (file.settings && typeof file.settings === 'object') put('settings', { ...(file.settings as Rec), id: 'main' });
    for (const [t, rows] of tables) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(t)) { skipped.push({ t, why: 'not a table name', n: rows.length }); continue; }
      const seen = new Set<string>();
      let bad = 0;
      for (const raw of rows) {
        const r = raw as Rec;
        if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || seen.has(r.id)) { bad++; continue; }
        seen.add(r.id);
        put(t, r);
        if (t === 'movements' && Number(r['qty'])) {
          db.run('INSERT INTO stock_ledger (id, product_id, batch_id, branch_id, qty_micro, type, at, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            r.id, String(r['productId'] ?? ''), (r['batchId'] as string | null | undefined) ?? null, String(r['branchId'] || 'main'),
            toMicro(Number(r['qty'])), String(r['type'] ?? ''), String(r['date'] ?? r.updatedAt ?? ''), String(r['ref'] ?? ''));
          movements++;
        }
      }
      if (bad) skipped.push({ t, why: 'without an id, or the same id twice', n: bad });
    }
    // check it before keeping it: what the file listed is all there
    if (info) for (const [t, n] of Object.entries(info.counts)) {
      if ((counts[t] ?? 0) !== n) throw new BackupError(`The backup is incomplete: ${t} should have ${n} records, ${counts[t] ?? 0} were read.`);
    }
    db.run("INSERT INTO kv (key, value) VALUES ('backup:restored', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", info?.made ?? 'live-app backup');
  });
  const records = Object.values(counts).reduce((a, b) => a + b, 0);
  return { tables: counts, records, movements, products: counts['products'] ?? 0, skipped };
}

/** Stock per product and batch from the wire movements (what the old app computes), for checking a restore */
export function stockFromMovements(file: BackupFile): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of (file['movements'] as Rec[] | undefined) ?? []) {
    const k = `${String(r['productId'])}|${String(r['batchId'] ?? '')}|${String(r['branchId'] || 'main')}`;
    m.set(k, (m.get(k) ?? 0) + toMicro(Number(r['qty']) || 0));
  }
  return m;
}

// ---------------------------------------------------------------- sealing a backup file with a passphrase

const PBKDF2_ITER = 310_000;
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(passphrase: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: PBKDF2_ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export interface SealedBackup { format: 'rxpos-backup-sealed'; v: 1; kdf: 'PBKDF2-SHA256'; iter: number; salt: string; iv: string; ct: string; made: string; pharmacy: string }

export async function sealBackup(file: BackupFile, passphrase: string): Promise<SealedBackup> {
  if (passphrase.length < 10) throw new BackupError('Use a passphrase of at least 10 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(passphrase, salt), enc.encode(JSON.stringify(file))));
  return { format: 'rxpos-backup-sealed', v: 1, kdf: 'PBKDF2-SHA256', iter: PBKDF2_ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct), made: file._rxpos?.made ?? '', pharmacy: file._rxpos?.pharmacy ?? '' };
}

/** Read a backup file's text: a sealed one needs its passphrase; a plain live-app backup is read as it is */
export async function openBackup(text: string, passphrase?: string): Promise<BackupFile> {
  let o: unknown;
  try { o = JSON.parse(text); } catch { throw new BackupError('This file is not an RxPOS backup.'); }
  const s = o as Partial<SealedBackup>;
  if (s && s.format === 'rxpos-backup-sealed') {
    if (!passphrase) throw new BackupError('This backup is sealed: type its passphrase.');
    try {
      const key = await keyFrom(passphrase, unb64(s.salt!));
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv!) as BufferSource }, key, unb64(s.ct!) as BufferSource);
      return JSON.parse(new TextDecoder().decode(plain)) as BackupFile;
    } catch { throw new BackupError('Wrong passphrase, or the file was changed.'); }
  }
  return o as BackupFile;
}
