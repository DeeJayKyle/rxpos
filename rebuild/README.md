# RxPOS rebuild

The live RxPOS React app, exactly, with a new storage engine underneath: SQLite in WebAssembly instead of
IndexedDB on the Windows and Android apps (ADR-0003). Nothing in this folder is released or connected to any pharmacy.
The live app (`src/`, `worker/`, `electron/`) is not changed by this work.

## What it is

- Every screen, rule, the store and the sync are the live app's own files (`../src`), built unchanged.
- Two live files are swapped at build time (`engine/vite.config.mjs`):
  - `src/storage.ts` → `engine/storage.js`: on the apps, the pharmacy is kept in SQLite in a data worker
    (`engine/db.worker.ts`, `engine/core.ts`), every value sealed with the device key (`src/data/seal.ts`,
    `src/data/devicekey.ts`). The web version keeps nothing, as live.
  - `src/snapshot.worker.ts` → `engine/snapshot.worker.js`: the daily undo copy, made by that data worker
    (`engine/dailycopy.ts`) in the live format.
- The Windows app is the live Electron shell around this build (`engine/stage-shell.mjs`), the Android app the live
  Capacitor steps (`engine/stage-android.mjs`), each with only its identity changed (`io.github.rxpos.next`).

## Safety rules (from the owner's brief and CLAUDE.md, the stricter of the two)

- Separate folder (`rebuild/`) and branch. No change to the live app, its history, releases or the cloud.
- No live data: development and tests use the throw-away local cloud and fictional pharmacies only.
- No merge, deploy, tag, release, migration or data change without the owner's specific yes.
- No secrets, personal data or private addresses in code, logs, reports or screenshots.

## How it is checked

- `cd rebuild && npm ci && npm test && npm run typecheck`: the engine against the live storage (the same commits
  give the same pharmacy, outbox and refusals), sealing and the device key, and the WebAssembly SQLite against Node's.
- Every live suite against the engine build: `RXPOS_ENGINE=1 npm test` at the repository root (needs `npm ci` in
  `rebuild/`). CI runs it in 8 groups, with the Windows and Android test builds (`.github/workflows/rebuild.yml`).
- Build it: `npm run build` here (→ `rebuild/dist-app`).

Needs Node 22.6+. The root `npm run lint` does not know about `rebuild/`: run it without `rebuild/node_modules`
present (CI never has it), so the live app's lint config stays unchanged.

## Documents

| | |
|---|---|
| [docs/08-ADR-0003-live-screens-new-engine.md](docs/08-ADR-0003-live-screens-new-engine.md) | **The decision now in force**: the live app exactly, new engine underneath |
| [docs/06-ADR-0002-sqlite-wasm.md](docs/06-ADR-0002-sqlite-wasm.md) | One database engine on every platform (SQLite in WebAssembly) |
| [docs/03-ADR-0001-architecture.md](docs/03-ADR-0001-architecture.md) | "New app, same cloud" (its own-screens rows replaced by ADR-0003) |
| [docs/01-current-system.md](docs/01-current-system.md), [02](docs/02-parity-matrix.md), [04](docs/04-risks-and-decisions.md), [05](docs/05-test-results.md), [07](docs/07-release-plan.md) | Earlier phases: the existing app, parity matrix, risks, test results, release plan |
