# ADR-0003: The rebuild is the live app exactly, with the new engine underneath

Status: **Accepted** (owner, 2 Dec 2026). Replaces the "own design system, new screens" rows of ADR-0001 §3.

## Decision

The owner's brief for the rebuild, restated on 2 Dec 2026: "the exact thing, deep down to the smallest detail of
everything in the React app". Asked how, the owner chose **live screens, new engine**:

- Every screen, rule, the store and the sync are the live React app's own files (`../src`), built unchanged. Nothing
  is copied, so nothing can drift: a change to the live app is in the rebuild at its next build.
- One file is swapped at build time: `src/storage.js` → `engine/storage.js`. It keeps the live module's own `diff`,
  `uuid`, `storageError`, `openBuckets`, `STORAGE_VERSION` and its memory storage (the web version), and replaces only
  where the Windows and Android apps keep the pharmacy: SQLite in WebAssembly in a data worker (`engine/db.worker.ts`,
  ADR-0002), every value sealed with the device key, one SQL transaction per commit (`engine/core.ts`).
- Build: `npx vite build --config rebuild/engine/vite.config.mjs` (the live `vite.config.js` plus the swap) →
  `rebuild/dist-app`.

## How exactness is checked

- `rebuild/test/engine.test.ts`: the same commits against the live storage and the engine give the same loaded
  pharmacy, outbox (order and keys), counts and refusals.
- The live app's own suites run against the engine build: `RXPOS_ENGINE=1 npm test` (tests/run-all.mjs). The 15
  suites that drive the app as the Windows app (tests/appmode.mjs) exercise the engine; the rest check that nothing
  else changed.

## What this retires

The rebuild's own screens and TypeScript domain (`rebuild/src/ui`, `src/app`, `src/domain`, the copied rules) are no
longer the product. They stay in the folder until the engine build has passed the full live suite, then go.
The brief's "TypeScript throughout" and "UI separated from rules" are dropped for the screens: they would make it a
different app.

## Open

- Daily undo copies: the live worker reads IndexedDB, finds no records under the engine, and the live fallback writes
  the copy from memory (sealed, on the main thread). To do: the engine makes the copy in its data worker.
- Windows: the device key is guarded by the browser key store, not yet DPAPI through the Electron shell.
- Moving an existing device from IndexedDB to the engine (the pharmacy is downloaded again from the cloud; only the
  unsent outbox must be carried over or sent first).
