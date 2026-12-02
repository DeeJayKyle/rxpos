# RxPOS rebuild

A fresh rebuild of RxPOS for Windows and Android, kept apart from the live app. Nothing in this folder is built,
released or connected to any pharmacy. The live app (`src/`, `worker/`, `electron/`) is not changed by this work.

## Safety rules (from the owner's brief and CLAUDE.md, the stricter of the two)

- Separate folder (`rebuild/`) and branch. No change to the live app, its history, releases or the cloud.
- No live data: development and tests use the throw-away local cloud and fictional pharmacies only.
- No merge, deploy, tag, release, migration or data change without the owner's specific yes.
- No secrets, personal data or private addresses in code, logs, reports or screenshots.

## Documents

| | |
|---|---|
| [docs/01-current-system.md](docs/01-current-system.md) | Phase 1: the existing app as the code shows it |
| [docs/02-parity-matrix.md](docs/02-parity-matrix.md) | Every existing feature and what the rebuild owes it |
| [docs/03-ADR-0001-architecture.md](docs/03-ADR-0001-architecture.md) | Phase 2: architecture, with the scope decision for the owner |
| [docs/04-risks-and-decisions.md](docs/04-risks-and-decisions.md) | Risk register and open decisions |
| [docs/05-test-results.md](docs/05-test-results.md) | Every test run and its result |

## Phases

| Phase | Deliverable | Status |
|---|---|---|
| 1 | Inspection, inventory, parity matrix | **Done** (documents; no suite re-run) |
| 2 | Architecture, invariants, sync contract, migration strategy | **Accepted** (owner chose "new app, same cloud", 2 Dec 2026) |
| 3 | Project, shells, design system, database, migrations, tests | **In progress**: typed domain core, versioned SQLite schema, atomic sale with outbox; next the app shell |
| 4 | Users, branches, staff access, app shell | Not started |
| 5 | Catalogue, units, batches, stock ledger, adjustments, purchasing | Not started |
| 6 | Checkout, atomic stock, payments, receipts, refunds, returns | Not started |
| 7 | Outbox, sync against the existing cloud, conflicts, recovery | Not started |
| 8 | Reports, finance, insurance, exports and sheets | Not started |
| 9 | Remaining modules, training isolation | Not started |
| 10 | Backup/restore, migration rehearsal | Not started |
| 11 | Full tests, security, performance, UI refinement | Not started |
| 12 | Windows and Android builds, docs, pilot and rollback plan | Not started |

## Running it

```bash
cd rebuild && npm ci && npm test && npm run typecheck
```

Needs Node 22.6+. The tests import the live app's own modules read-only (`../src`, `../worker`) to compare results;
they never start a cloud or touch data. The root `npm run lint` does not know about `rebuild/`: run it without
`rebuild/node_modules` present (CI never has it), so the live app's lint config stays unchanged.

## Test results

[docs/05-test-results.md](docs/05-test-results.md).
