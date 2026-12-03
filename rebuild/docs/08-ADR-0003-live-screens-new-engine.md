# ADR-0003: The rebuild is the live app exactly, with the new engine underneath

Status: **Accepted** (owner, 2 Dec 2026). Replaces the "own design system, new screens" rows of ADR-0001 §3.

## Decision

The owner's brief for the rebuild, restated on 2 Dec 2026: "the exact thing, deep down to the smallest detail of
everything in the React app". Asked how, the owner chose **live screens, new engine**:

- Every screen, rule, the store and the sync are the live React app's own files (`../src`), built unchanged. Nothing
  is copied, so nothing can drift: a change to the live app is in the rebuild at its next build.
- Two files are swapped at build time. `src/storage.ts` → `engine/storage.js` keeps the live module's own `diff`,
  `uuid`, `storageError`, `openBuckets`, `STORAGE_VERSION` and its memory storage (the web version), and replaces only
  where the Windows and Android apps keep the pharmacy: SQLite in WebAssembly in a data worker (`engine/db.worker.ts`,
  ADR-0002), every value sealed with the device key, one SQL transaction per commit (`engine/core.ts`). `src/snapshot.worker.ts` → `engine/snapshot.worker.js`: the daily
  undo copy, made by that data worker (below).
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
installed on the same PC), its own Windows app id (`io.github.rxpos.next`), and updates read from its own version.json (below), never
from rxposug.com (they would replace the preview with the live app). Packaging is the live one: installer and
portable .exe, server/ for hub mode. The engine's device key is kept with Windows' protection through the live
preload's `rxposShell.protect`, as the live app keeps its key (src/vault.js).

## Updates: the same build, answered from its own version.json

The preview carries the live build's number, label and release files (version.json, the update archive, the hub's
cloud code: the live release step, run into the engine build's folder), so Settings, crash reports and the owner
console show exactly what the live build shows, and src/update.js runs every step as it does live. Only where it asks
for a newer build is different, so it can never download the live app (which keeps the pharmacy in IndexedDB, not
the engine): the Windows updater (electron/updater.cjs) reads the version.json shipped inside the app
(engine/stage-shell.mjs), the Android app's question to rxposug.com/api/version is answered from its own version.json
(engine/storage.js), and the web version already asks ./version.json. Each finds itself current.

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

## The daily undo copy

Live, store.jsx starts a worker (src/snapshot.worker.ts) that reads the records from IndexedDB and writes the day's
copy, off the main thread. In the engine build that worker (engine/snapshot.worker.js, the second swapped file) asks
the engine's data worker to make it (engine/dailycopy.ts): the same key (`snap:<day>` in IndexedDB), the same format
(record buckets as the live storage keeps them, each sealed with the live device key, src/vault.js), the newest seven
kept, the same answer to store.jsx. Restoring a copy is the live code, unchanged. Checked by the live suite v76.

## Test helpers

The live suites that look inside the device (tests/devicedata.mjs, v37's outbox count and its full-disk check) read the
engine when the app runs on it: tests/appmode.mjs notes the engine's data worker when the app starts it. The app itself
has no test switch. The same suites still pass on the live build.

## What this retired

The rebuild's own screens and TypeScript domain (`rebuild/src/ui`, `src/app`, `src/domain`, `src/rules`, `src/sync`,
the copied rules, its own Electron shell and Vite app) were removed on 2 Dec 2026, once the engine build had passed
every live suite (CI, all 8 groups) and the Windows and Android builds. What stays is the engine and the parts of the
data layer it uses (`src/data`: sql, seal, devicekey, the two SQLite adapters), with their tests. The brief's
"TypeScript throughout" and "UI separated from rules" were dropped for the screens then: they would make it a different
app. Both have since been done in the live app itself (next section), so the rebuild gets them by being the live app.

## Checked on real devices

The owner ran the CI test builds of run 46992290704 (Windows installer and portable .exe, Android debug .apk) on a real
PC and phone on 3 Dec 2026 and found nothing that behaves differently from the live app, including: a sale kept after
closing and reopening the app, an offline sale reaching the cloud once back online, receipt printing, the cash drawer,
barcode scanning (scanner and camera), the daily undo copy, and the data kept after a Windows restart.

## TypeScript and the rules, in the live app (3 Dec 2026)

The owner asked to keep the chosen stack (React + TypeScript, Electron, Capacitor, the web version, a sync service with
tested backups). The live app (`src/`) was converted from JavaScript to strict TypeScript file by file, with no change
in behaviour: each of the 198 converted files, with its types stripped, is the same JavaScript as before (compared
token by token against the last JavaScript version). Every unit suite and the full suite passed on both the live and
the engine builds. The pure pharmacy rules that still sat in big files moved into typed modules with their own tests
(`src/pharmacyrules.ts` from store.tsx, `src/purchaselines.ts` from Add Stock); the rest were already separate
(tax, tenders, FEFO, credit, loyalty, packs, money). The engine swap (`rebuild/engine/vite.config.mjs`) now replaces
`src/storage.ts` and `src/snapshot.worker.ts`. The cloud (`worker/`, 33 files) was then converted the same way
(each file strips to the same JavaScript as before), checked strict by `tsconfig.worker.json`; wrangler, the hub build
and the tests run the `.ts` files directly. The Windows shell (`electron/`, 4 files) followed: its TypeScript
(`electron/*.cts`) is stripped into the same `.cjs` files at build time (scripts/build-electron.mjs, also run by
`stage-shell.mjs`), with every character outside the types kept in place, so the stage-shell patches still apply.

Typing notes for whoever continues it: the sale money fields are `any` (they hold numbers or typed text, as before), a
few loose values are `any` where the old code relied on JavaScript's looseness, and Add Stock passes an extra argument
to `editLine` and `lineFor` that they never read (marked with a commented `@ts-expect-error`, kept as it was).

## Open

Nothing. Releasing the rebuild, or moving pharmacies onto it, is a separate decision for the owner.
