# Risk register and open decisions

## Open decisions for the owner

| # | Decision | Recommended | Status |
|---|---|---|---|
| D1 | How much to rebuild: new app on the same cloud, new app and new backend, or upgrade the current app (ADR-0001 §2) | New app, same cloud | **Decided 2 Dec 2026: new app, same cloud** |
| D2 | Web version: may it keep an encrypted browser copy, wiped on sign-out? (open since 1.34.0) | Not assumed; the rebuild's web build stays online-only until answered | Waiting |
| D3 | Training mode: keep "nothing is saved", or a separate training database as the brief describes | Separate database (testable, practises the real save path) | Proposed in ADR |
| D4 | Access to the Daily/Weekly/Monthly workbooks (read-only) to confirm the JBM monthly cash reset | Read-only link or a copy with fictional figures | Needed before Phase 8 |
| D5 | Close the obsolete Flutter PRs #16 and #20 | Close them (Flutter retired 25 Nov) | Not done: closing is the owner's call |

## Risks

| # | Risk | Effect | Mitigation | Owner of the next step |
|---|---|---|---|---|
| R1 | Scale: 95 features, 45 pages, ~37,000 lines, ~200 suites to reach parity | Months of work; a half-done rebuild is worse than none | Phases with a buildable app after each; parity matrix tracked per row; pilot only at full parity of the till's daily work | Claude |
| R2 | The new client writes a record the cloud reads differently | Wrong totals on the old app's screens or reports | Same tables and fields; new client run against the existing protocol and policy suites before any pilot | Claude |
| R3 | SQLite adapters differ between Windows, Android and tests | A bug only on one platform | One repository layer; same test suite on sql.js, better-sqlite3 (Node) and Android emulator in CI | Claude |
| R4 | Unsynced sales on a device lost when switching apps | Lost sales and stock | Switching refused while the old app's outbox is not empty; written cutover steps; pilot first | Owner and Claude |
| R5 | Refund twice for the same sale from two offline devices | Money out twice | Rebuild test for it; cloud flags the second refund (to be added to the new client's checks) | Claude |
| R6 | Device-only unsynced work is not in the nightly backup | A lost device loses its unsynced sales | Device backup of the outbox in the rebuild; status of unsynced work on the dashboard | Claude |
| R7 | Floating-point money: measured 23 of 20,000 part-unit lines rounded 1 UGX low in the live app (05-test-results.md) | 1 UGX on some part-unit lines | Integer minor units in the rebuild. The owner decided on 2 Dec 2026 not to change the live app's rounding | Closed for the live app; Claude (rebuild) |
| R8 | 17 Nov P2-8: one pharmacy's restore makes all devices re-download | Load and delay after a restore | Existing app's issue; noted, not changed by the rebuild | Owner |
| R9 | No Windows/Android hardware here | Printer, scanner, drawer, biometrics unverified | CI builds; a device test checklist for the owner; never reported as verified without it | Owner |
| R10 | Major dependency upgrades pending (Capacitor 8, electron-builder 26) | The rebuild could start on outdated shells | Rebuild starts on current major versions, pinned | Claude |
