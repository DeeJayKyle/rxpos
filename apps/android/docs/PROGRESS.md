# Progress

**Now:** Stage 0, waiting for the GitHub run of Build 2 (the first with an app: run 1 stopped at a generated file that was out of date). **Next slice:** Stage 1, slice 1 (below).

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
- [ ] Stage 1.2: stock rules: FEFO, packs, kits, stock from movements, day close, month lock, numbers
- [ ] Stage 1.3: insurance, loyalty, balances, cash-up, receipt bytes
- [ ] Stage 1.4: the 9 missing record types and 9 permissions
- [ ] Stage 1.5: encrypted database, daily copies
- [ ] Stage 1.6: sessions (15-minute passes), compressed uploads, "wanted", timings, till number, history window
- [ ] Stage 1.7: the list guard, the request counter, one simulated day, LIVE_TEST.md

## Merges of main
- 30 Dec 2026: 1.57.1 (cash in/out of 0 or less refused; Light after Dark; card heights at the till; names for screen readers)
