# Decisions

Ordinary choices made without asking, newest first.

## Stage 1
- **Rounding follows today's `src/money.ts`:** halves go away from zero (-2.5 becomes -3), so a refund rounds like its sale.
  Split payments use JavaScript's own rounding there (-2.5 becomes -2), and so here.

## Stage 0 (30 Dec 2026)
- **The exception also covers AGENTS.md**, which repeats "one app: the React app".
- **Material from `material_ui`.** Flutter 3.50 deprecates its built-in Material library; the official package replaces it.
- **Every package version is exact.** Licences are MIT, BSD or Apache.
- **Flutter's own Android versions:** Gradle 9.5.0, Android Gradle plugin 9.3.1, Kotlin 2.4.20.
- **The live cloud is refused completely in the Stage 0 build**, in one place (`cloud_guard.dart`). Local network addresses work.
- **Made-up data** opens only on a phone with no real pharmacy, never syncs, and is wiped at sign-out. Its brand names
  are invented; the substances are ordinary ones. Its dates move so that it always ends yesterday.
- **No self-update**, and no permission to install apps.
- **Signing in and out switches at once** (no page animation), so an old screen never meets the new one.
- **Not copied:** the web and Windows parts of the archived app, and its test of the website's addresses.
- **The widget tests' screen is 18 higher** than the size a test names, the height of the TEST strip, so the app itself is
  tested at the size named. The made-up sale is tested at the real 360 x 740.
- **The repository is public:** build files and logs on GitHub can be seen by others. Your test pharmacies' addresses
  are hidden in logs, but they will be readable inside a build made with them.
- **The android-test environment is only named once it exists**; naming it earlier would create it.
- **Notifications package kept at 22.3.3** (30 Dec 2026). Version 23 and later need compileSdk 37; the prompt sets 36. Take 23 when compileSdk moves up.
