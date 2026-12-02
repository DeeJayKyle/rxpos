// Records sealed on the device (brief §9: patients' and pharmacy data encrypted at rest; ADR-0002 "open" item).
//
// Every record's contents (the `data` column) are sealed with AES-256-GCM under one random key per device, using
// @noble/ciphers (audited, no dependencies; approved by the owner, 2 Dec 2026). It is synchronous, so sealing happens
// inside the same transaction as the business action, with nothing between BEGIN and COMMIT.
//
// What stays readable in the file: table names, record ids (random), the stock ledger's product ids and quantities,
// and the outbox (which records wait to be sent). No names, phone numbers, prescriptions, prices or sale contents.
//
// The key itself is never stored in the clear: devicekey.ts keeps it wrapped by the platform (Windows DPAPI,
// Android Keystore, or a non-extractable browser key). Sealed values are a JSON string "e1:<base64 nonce|ciphertext>" (so the schema's json_valid check holds); a
// value without that prefix is read as it is, so a database from before sealing still opens and is sealed as it is
// written again.
import { gcm } from '@noble/ciphers/aes';
import { randomBytes } from '@noble/ciphers/webcrypto';
import type { Sql } from './sql.ts';

export interface Codec { seal(text: string): string; open(text: string): string }

const PREFIX = '"e1:';
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class SealError extends Error { override name = 'SealError'; }

export function makeCodec(key: Uint8Array): Codec {
  if (key.length !== 32) throw new SealError('The device key must be 256 bits.');
  const k = Uint8Array.from(key);
  return {
    seal(text) {
      const nonce = randomBytes(12);
      const ct = gcm(k, nonce).encrypt(enc.encode(text));
      const out = new Uint8Array(12 + ct.length);
      out.set(nonce); out.set(ct, 12);
      return `${PREFIX}${b64(out)}"`;
    },
    open(text) {
      if (!text.startsWith(PREFIX)) return text;
      const raw = unb64(text.slice(PREFIX.length, -1));
      try { return dec.decode(gcm(k, raw.subarray(0, 12)).decrypt(raw.subarray(12))); } catch { throw new SealError('A record could not be opened with this device\'s key: the data was changed, or the key is not this database\'s.'); }
    },
  };
}

const codecs = new WeakMap<Sql, Codec>();
/** Seal this database's records from now on (set once, when the database is opened) */
export const useCodec = (db: Sql, c: Codec) => { codecs.set(db, c); };
export const sealText = (db: Sql, text: string) => codecs.get(db)?.seal(text) ?? text;
// Opened records, keyed by their sealed text, one cache per key: a page reads the same records many times, and the same
// sealed text always opens to the same contents under the same key (a change makes new sealed text), so this never
// returns stale data, and a database with another key never reads from it. Bounded.
const caches = new WeakMap<Codec, Map<string, string>>();
const OPENED_MAX = 30_000;
export const openText = (db: Sql, text: string) => {
  const c = codecs.get(db);
  if (c) {
    if (!isSealedText(text)) return text;
    let opened = caches.get(c);
    if (!opened) { opened = new Map(); caches.set(c, opened); }
    const hit = opened.get(text);
    if (hit !== undefined) return hit;
    const plain = c.open(text);
    if (opened.size >= OPENED_MAX) opened.clear();
    opened.set(text, plain);
    return plain;
  }
  if (text.startsWith(PREFIX)) throw new SealError('This database is sealed and its key has not been given.');
  return text;
};
export const isSealedText = (text: string) => text.startsWith(PREFIX);
