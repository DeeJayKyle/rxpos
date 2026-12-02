# ADR-0001: Architecture of the RxPOS rebuild

Status: **Accepted.** The owner chose option 1, "New app, same cloud", on 2 Dec 2026. Nothing in the rebuild touches
the live app, cloud, data or releases.

## 1. Context

Phase 1 (01-current-system.md) found that RxPOS 1.35.0 already is most of what the brief asks for: React + Vite,
Electron for Windows, Capacitor for Android, a Cloudflare Worker cloud on SQLite (Turso/libSQL), a durable outbox
with operation ids and a server op ledger, append-only stock movements, server-side permissions, encrypted device
storage, nightly encrypted backups and a weekly restore drill, about 200 test suites.

What it does not have, measured against the brief:

1. TypeScript throughout (it is JavaScript; 17 modules are strictly type-checked via JSDoc).
2. SQLite on the device (IndexedDB was kept in 1.6 after measurement).
3. A UI layer separated from the rules: POS.jsx (1,701 lines), Purchases.jsx (1,197) and store.jsx (951) mix
   screens, rules and storage.
4. Integer minor-unit money when `decimals > 0`.
5. Training mode with its own store (it saves nothing today).
6. Device-level backup of unsynced work inside the backup set.
7. OS secure storage for the sync token on Android.

## 2. The decision the owner makes: how much to rebuild

| Option | What is new | What stays | Data migration | Risk |
|---|---|---|---|---|
| **1. New app, same cloud (recommended)** | A new TypeScript client in `rebuild/`: domain core, SQLite on device, new screens, Electron and Capacitor shells with **new app ids** | The cloud (`worker/`), its database, sync protocol 2, write policy, backups, owner console, website | **None in the cloud.** Pharmacies keep their data where it is. A device switching to the new app downloads from the cloud; only its unsynced outbox must be sent first | Medium: the new client must pass the existing protocol and policy tests |
| 2. New app and new backend | Everything in option 1, plus a new sync service and database schema | Nothing | Every pharmacy's cloud data copied into a new schema, with a write freeze, reconciliation and rollback | High: two clouds, cutover of every pharmacy |
| 3. No new app: upgrade the current one | TypeScript, SQLite adapter, rule extraction done inside `src/` step by step | Everything | None | Lowest, but it is not the separate rebuild the brief asks for |

**Recommendation: option 1.** The cloud already does what the brief asks of a backend (idempotent ops, server
authority, per-table and per-movement permissions, refusals kept for review, cursors, append-only stock), and it holds
every pharmacy's live data. Replacing it adds the riskiest step of the whole project (moving live cloud data) for no
gain the brief names. Keeping it means the rebuild never needs approval to touch live data during development: it runs
against the throw-away local cloud (`worker/test-harness.mjs`) that the existing tests already use.

## 3. Decisions under option 1

| Area | Decision | Why |
|---|---|---|
| Language | TypeScript, `strict`, no `any` in `domain/` | Brief; the existing strict list shows it works here |
| UI | React 18 + Vite, own design system with the 32 existing themes carried over as tokens | Keeps the look staff know; brief asks to preserve themes |
| Layers | `domain/` (pure rules, no I/O) → `data/` (repositories, transactions) → `sync/` → `ui/`. UI never computes money or stock | Brief section 3; makes the rules testable alone |
| Money | Integer minor units (`bigint`-safe `number` of minor units, checked to `Number.MAX_SAFE_INTEGER`), currency precision from settings, half-away-from-zero once per line and once per tax, same as `src/money.js` | Exact, and reproduces today's results on the same fixtures |
| Device storage | SQLite. Windows: `better-sqlite3` in the Electron **main** process behind a narrow IPC API. Android: `@capacitor-community/sqlite`. Tests and tools: Node's built-in `node:sqlite` (no extra dependency); browser dev: `sql.js` (wasm). Same schema and repository code, behind one contract (`src/data/sql.ts`) | One schema, one SQL, three adapters, each tested |
| Transactions | One `BEGIN IMMEDIATE … COMMIT` per business action: the sale, its lines, movements, payments and outbox rows together | Brief section 4; same guarantee as today's IndexedDB commit |
| Encryption at rest | SQLCipher where the adapter supports it (Android plugin does), else per-field AES-GCM for sensitive columns; key in Windows DPAPI (`safeStorage`) or Android Keystore | Brief section 9 |
| Sync | **Protocol 2 unchanged**: outbox `{op, txn, t, id, at}`, ≤ 400 ops per request, txn never split, server cursors, refused keys kept | Wire-compatible with the live cloud and hub |
| Record format | Records keep today's table names, ids and fields, so the cloud stores them as it does now | No cloud migration; old and new apps can sync the same pharmacy during a pilot |
| Conflicts | As today: append-only movements/audit/controlled, field merge for `FIELD_TABLES`, last writer by clamped time otherwise, oversell allowed and flagged | Proven; matches the brief's rule on offline oversell |
| Auth | Cloud sign-in as today; device PIN/biometric unlock only for a person who signed in online on that device in the last 30 days; revocation learned at the next online check | Brief section 9; states the offline trade-off |
| Training | A separate SQLite file with no sync configured; switching to training swaps the database handle, so a training sale can never reach the real outbox | Brief section 12; testable proof of no leak |
| Electron | `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, a preload exposing only named calls, CSP, no remote content | Brief section 9 |
| App identity | New ids (`ug.rxpos.next` style, final name to be agreed), new update channel; never `io.github.rxpos` or its signing key without approval | Coexists with the installed app |
| Owner console, website | Stay in the existing app | Not part of a pharmacy's till; deferred in the matrix |
| AI | Optional, behind a feature flag, suggestion-only; selling and stock never depend on it | Owner's law 5 and brief section 3 |
| Dependencies | Exact versions pinned, `npm audit` and a licence list in CI | Brief section 3 |

## 4. What cannot be verified in this environment

This session runs on Linux without Windows, an Android emulator, printers or scanners. Windows and Android builds
can be produced in the existing GitHub Actions runners; real-device checks need the owner's devices. Every result
will say which kind of test it was.

## 5. Consequences

- The rebuild must pass the existing cloud's protocol and policy suites (v37, v38, v55, v56, v63, v90…) as a client.
- A pharmacy can pilot the new app on one till while the others keep the old one, both syncing the same cloud.
- Moving a pharmacy is per device: sync the old app to "Synced", install the new one, sign in, download.
  No cloud data moves.
