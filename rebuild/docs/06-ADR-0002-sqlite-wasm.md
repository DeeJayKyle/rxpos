# ADR-0002: one database engine on every platform, SQLite in WebAssembly

Status: Accepted (2 Dec 2026). Changes ADR-0001 §3 (native drivers per platform).

## Context
ADR-0001 named three drivers behind one synchronous `Sql` contract: node:sqlite for tests, better-sqlite3 in the
Electron main process, and the Capacitor SQLite plugin on Android. The plugin is asynchronous, so the same business
code could not run unchanged there, and every action would cross a process boundary in Electron.

## Decision
The app uses the official SQLite build for WebAssembly (`@sqlite.org/sqlite-wasm`, pinned 3.54.1-build1) on every
platform: the browser, Windows (Electron's Chromium) and Android (WebView). It runs in a Web Worker on the Origin
Private File System with the `opfs-sahpool` VFS: durable, private to the app, synchronous inside the worker, no
special HTTP headers. Tests and tools keep node:sqlite. Both sit behind the same `Sql` contract (src/data/sql.ts),
and `test/adapters.test.ts` runs the same sale on both.

## Consequences
- One code path for every business action on every platform; the screen never waits on storage.
- The CSP allows `'wasm-unsafe-eval'` and `worker-src 'self'`.
- Where OPFS is missing the app opens in memory and says "Not kept: memory only" in the header.
- **Encryption at rest (added 2 Dec 2026, owner approved the library):** every record's contents are sealed with
  AES-256-GCM (@noble/ciphers 1.3.0, synchronous, so inside the action's transaction) under a random per-device key
  (src/data/seal.ts). The key is stored only wrapped (src/data/devicekey.ts): today by a non-extractable browser key
  in IndexedDB, as the live app does. Readable in the file: table names, random ids, the stock ledger's product ids
  and quantities, the outbox. Tested: no name, medicine, price or patient detail is in the database file; another
  key or a changed record is refused; a lost key never starts a fresh pharmacy.
- **Still open, blocks a release:** wrapping the key with Windows DPAPI (Electron safeStorage) and the Android
  Keystore, which come with the Windows and Android builds.
