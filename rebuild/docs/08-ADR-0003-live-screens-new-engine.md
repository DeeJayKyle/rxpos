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

## The Windows app

`engine/stage-shell.mjs` stages the LIVE Electron shell (`../electron`: window, tray, badges, printer and cash drawer,
Windows key protection, menus, CSP) around the engine build, changing only its identity, each line checked to apply
exactly once: its own data folder (`RxPOS-Next-preview`, so it can never open or move the pharmacy of an RxPOS
installed on the same PC), its own Windows app id (`io.github.rxpos.next`), and no updates from rxposug.com (they would
replace the preview with the live app). The engine's device key is kept with Windows' protection through the live
preload's `rxposShell.protect`, as the live app keeps its key (src/vault.js).

## No live updates, on every platform

The preview is built as build 0, the live app's own "no updates" (src/update.js returns at once when BUILD is 0), and
its version label says "rebuild preview". Without this, the Android preview would download the live app from
rxposug.com and switch to it: a build that reads the IndexedDB the engine has emptied. The cloud records the number
only for the owner console's device list, where a preview shows as build 0.

## The Android app

`engine/stage-android.mjs` (CI's throw-away checkout only) writes the live capacitor.config.json with only its identity
changed (app id `io.github.rxpos.next`, name, the engine build as its web folder); rebuild.yml then runs the live
Android steps, taking MainActivity and RxPOSNative from build.yml itself so they cannot drift. No Firebase (a closed
preview cannot ring for calls) and debug-signed: never published.

## A device updated from today's RxPOS

On first start, when the engine is empty and IndexedDB holds a pharmacy, everything moves into the engine in one
transaction: records, settings, deletions, the unsent outbox in its order, refusals kept for review. Only then is
IndexedDB emptied. A failed move fails the load, so the live store opens without saving or syncing (store.jsx) and an
empty engine can never be saved over the pharmacy; the move is tried again at the next start. Checked by the live
suite v90 (an old version's plain records, an unsent client reaching the cloud after the update).

## Test helpers

The live suites that look inside the device (tests/devicedata.mjs, v37's outbox count and its full-disk check) read the
engine when the app runs on it: tests/appmode.mjs notes the engine's data worker when the app starts it. The app itself
has no test switch. The same suites still pass on the live build.

## What this retires

The rebuild's own screens and TypeScript domain (`rebuild/src/ui`, `src/app`, `src/domain`, the copied rules) are no
longer the product. They stay in the folder until the engine build has passed the full live suite, then go.
The brief's "TypeScript throughout" and "UI separated from rules" are dropped for the screens: they would make it a
different app.

## Open

- Daily undo copies: the live worker reads IndexedDB, finds no records under the engine, and the live fallback writes
  the copy from memory (sealed, on the main thread). To do: the engine makes the copy in its data worker.
- Run the Windows .exe and Android .apk on a real PC and phone (not possible in this environment).
- The full live suite on the engine build: CI job `live-suites` (8 groups) in rebuild.yml.
