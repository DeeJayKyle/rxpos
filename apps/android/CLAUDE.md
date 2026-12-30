# RxPOS Test: the new Android app (Flutter)

The owner's written exception (30 Dec 2026) to "one app: the React app" in the root CLAUDE.md and AGENTS.md: a new
Flutter app here, only on the branch `v2-android`. Every other rule there applies, above all the owner's law on cloud
data. `archive/` is read-only. Start each session with `docs/PROGRESS.md`.

**Only `apps/android/**` and `.github/workflows/android-v2.yml` may differ from main** (`tool/check-paths.mjs`).
Never: a tag, a pull request, a deploy; sign in to, call or write to rxposug.com or api.rxposug.com; keys, pharmacy
names or pharmacy data in code, logs, pictures or commits (the repository is public).

## Commands (from the root)
- `bash apps/android/tool/setup.sh`, then `source ~/rxpos-tools/env.sh`: the pinned tools
- `git add -A apps/android` then `bash apps/android/tool/before-push.sh`: paths, lint, generated files, analyze; before every push
- `cd apps/android && flutter analyze` · one test: `flutter test test/<file> --name "…"`
- `bash apps/android/tool/test.sh`: every test, side by side (about 5 minutes)
- `node apps/android/tool/cloud-tests.mjs`: sync against today's cloud code on this machine
- `dart run build_runner build` before every push (a rule a provider uses changes its generated hash too); commit what it writes
- `node apps/android/tool/make-features.mjs`: docs/FEATURES.md from today's code and `docs/features-state.json`
- `node apps/android/tool/make-cases.mjs`: the shared cases from today's TypeScript rules (`cases/`), then `flutter test test/cases`
- `node apps/android/tool/make-madeup.mjs`: the made-up pharmacy (`assets/madeup.json`)
- Pictures: `RXPOS_SHOTS=<folder> flutter test test/madeup/made_up_sale_test.dart`
- `BUILD_NUMBER` + 1 and push: a test build on GitHub, once per stage. Don't push again until that run has finished:
  a newer push cancels it

## Layout
- `lib/core`: database, sync, network, rules, theme, shared widgets · `lib/features/<area>/{domain,data,application,presentation}`
- `lib/core/network/cloud_guard.dart`: the one place that decides which cloud may be reached. Every request passes it
- `lib/core/theme/look.dart`: the one look (colours, text, corners, how a medicine is drawn); see docs/LOOK.md
- `lib/core/presentation/test_mark.dart`: TEST on screens, PDFs (`TestPdf`, never `pw.Document`) and text receipts
- `test/` mirrors `lib/`; `test/cloud` needs a local cloud; `integration_test/` runs on an emulator

## Rules
- Today's code on main is the truth, then root docs/RELEASE-NOTES.md. Port rules from `src/*.ts`; don't invent any.
- A change and its waiting-to-send entry are saved in one transaction. Stock movements are never edited.
- Import `package:material_ui/material_ui.dart`, not `package:flutter/material.dart`. Pin exact package versions.
- Never skip or loosen a test. States in `features-state.json` are honest: PROVED needs its command and result.
