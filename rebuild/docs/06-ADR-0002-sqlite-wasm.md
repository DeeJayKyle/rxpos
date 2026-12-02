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
- **Open:** encryption at rest. OPFS files are private to the app but not encrypted. Before any real pharmacy's data
  is stored, sensitive fields need sealing with a key kept by the platform (Windows DPAPI, Android Keystore). This
  blocks a release; it does not block building on synthetic data.
