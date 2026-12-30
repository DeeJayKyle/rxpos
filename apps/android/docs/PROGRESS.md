# Progress

**Now:** Stage 1. Stage 0's gate waits for the GitHub run of Build 4 (runs 1 and 3 stopped at a generated file that was out of date, run 2 at a package that needed a newer Android SDK; every test passed in run 3). **Next slice:** the first open one below.

## Tools in a cloud session (30 Dec 2026)
Node 22.24.0, Java 21, Flutter 3.50.4 and the Android SDK (`tool/setup.sh`) work. No emulator or phone here. Maven Central
answers 429 through this session's proxy when Gradle asks for many files at once: run the build again, it keeps what it has.
No APK can be built here: `jitpack.io` (a library of the calls package) is refused, so builds run on GitHub only.
`dl.google.com` was allowed by the owner on 30 Dec 2026.

## Checks of the last slice
| Command | Result |
|---|---|
| `node apps/android/tool/check-paths.mjs` | passed |
| `npx eslint apps/android/tool --max-warnings 0` | passed |
| `flutter analyze` | no issues |
| `test/widgets`, in 3 parts | passed; 9 skipped by the archived app itself |
| all other tests | 525 passed, 1 skipped |
| `node apps/android/tool/make-cases.mjs`, `flutter test test/cases` | all cases match |
| `node apps/android/tool/cloud-tests.mjs` | 9 passed against today's cloud code, on this machine |

## Slices
- [x] Stage 0: tools, copy, rename, guard (live cloud refused), TEST marks, made-up pharmacy, feature list, workflow
- [ ] Stage 0 gate: Build 2 on GitHub's emulator
- [x] Stage 1.1: shared cases (`tool/make-cases.mjs`) and the money rules: rounding, VAT, discounts, split payments, part returns, loyalty and vouchers: 2,898 cases match
- [x] Stage 1.2: stock and cash rules: FEFO, packs, selling units, unit change, kits, stock and every balance from its entries, insurance, drawer cash, mobile money cash-up, day close, month lock, numbers: 5,792 cases match. Not used by the screens yet: `allocateBooked` (till), `shiftCash` and `momo_cashup` (shifts), `startPack` and `unitChange` (till, medicines)
- [x] Stage 1.3: receipt bytes (6,084 cases in all), VAT per item and batch costs at the till, shifts counted by the drawer rules
- [x] Stage 1.4: all 55 record types (`lib/core/data/tables.dart`, checked against store.tsx), all 42 permissions with the upgrade of older roles, page rights as today, own receipts from today without "See all sales", home delivery rules: 7,373 cases match. Still by page, in stages 2 to 6: hiding costs (`seesCosts`), role editing by administrators only
- [x] Stage 1.5: the data on the phone is encrypted (`lib/core/database/vault.dart`, `vault_key.dart`, `vault_gate.dart`), seven daily copies, a page in place of an empty pharmacy when it can't be opened: `flutter test test/database`, 18 passed. The real Keystore: the emulator run, then NEEDS DEVICE. Still to show on This Device: the copies and `copy-problem` (slice 1.7)
- [x] Stage 1.6: 15-minute passes renewed with a key that works once (`lib/core/network/pass.dart`), compressed uploads, stock lines the cloud asks for, six chunks at once, brought-forward figures from the start, 12 months of history (6 under 3 GB), today's timings (`sync_controller.dart`), the live line kept through a renewal, never two pharmacies mixed: 7,980 cases, `test/sync` 77 passed, `node tool/cloud-tests.mjs` 12 passed. Still open: background sending with the app closed (WorkManager), in slice 1.7
- [ ] Stage 1.7: the list guard, the request counter, one simulated day, LIVE_TEST.md

## Merges of main
- 30 Dec 2026: 1.57.1 (cash in/out of 0 or less refused; Light after Dark; card heights at the till; names for screen readers)
