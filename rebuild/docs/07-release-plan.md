# 07 · Release plan: the new app arrives as an update to RxPOS

Herbert's decision (2 Dec 2026): the rebuild **replaces the existing RxPOS under the same name, or arrives as an update
to it**. It is not a second app. This plan describes how that release will work. None of it is done until Herbert gives
an explicit go-ahead after the checks below pass.

## While testing: the preview stays separate

Preview builds keep their own identity: app id `io.github.rxpos.next`, the name "RxPOS Next (preview)", the portable
.exe and the debug APK. They are never signed with the live keys and are never published. This way a preview installed
on a test device cannot overwrite RxPOS, touch its offline database or receive its updates. The identity switches to the
live one only in the release build.

## What the release build changes

| | Live RxPOS today | Release build of the new app |
|---|---|---|
| Android app id | `io.github.rxpos` | `io.github.rxpos` (same) |
| Android signing | release keystore (`ANDROID_KEYSTORE_B64`) | the same keystore, so Android accepts it as an update |
| Android versionCode | CI run number | higher than any published build |
| Windows app id | `io.github.rxpos`, NSIS `RxPOS-Setup.exe` | the same; the installer upgrades in place |
| Windows signing | eSigner (release runs only) | the same |
| Name and icon | RxPOS | RxPOS |
| Version | 1.35.x | 2.0.0 |

**It must ship as a full installer and APK, not as an over-the-air web update.** The live app's own updater (Windows
`electron/updater.cjs`, Android Capgo) only swaps web files for the same shell (`shell: 1`). The new app needs a new
shell (SQLite in WebAssembly, the key guard), so the release bumps `shell` to 2. Older apps are then told that a new
installer is needed and keep working until it is installed.

## Moving each device's own data (the step that must not lose anything)

The live app keeps its offline pharmacy in IndexedDB `pharmapos` (stores `kv`, `records`, `outbox`). Values that hold
patients' data are sealed with that device's key (`src/vault.js`, kept by DPAPI on Windows). On first start, the new
app does the following:

1. It opens the old database at the old address. On Windows that is a `file://` page in a hidden window, because
   IndexedDB is stored per address. It unseals the old values with the old device key, through the same code the
   live app uses.
2. It copies every record and every unsent change from `outbox`, in order. **Changes that have not reached the cloud
   yet are carried over and sent by the new app.** They are never dropped. As a second safeguard, the old app is told
   to sync first wherever it is online.
3. It checks the copy before it uses it: the same number of records in each table, the stock of each batch equal to the
   sum of its movements, and the same unsent changes. If anything differs, the new app does not start on the copy. It
   shows what differed and keeps the old data.
4. The old database is left as it is (read-only from then on) for at least 90 days. That allows a rollback to 1.35.x
   with nothing lost.

The format of this copy is the same as the backup format that `test/backup.test.ts` already rehearses on synthetic data
(50,306 records). The release adds a rehearsal on a synthetic old-app IndexedDB, including sealed values and unsent
changes, on both Windows and Android.

## The web version (rxposug.com in a browser)

The same React app is built for the browser and released with the Windows and Android apps, served where today's web
version is served. It behaves like today's web version (`src/webpolicy.js`): **online only, and nothing is kept on the
computer.** The pharmacy is held in memory for the visit and comes fresh from the cloud. The sign-in lasts for this tab
only. At start-up it clears what RxPOS itself left behind (the old `pharmapos` database, `rxpos` caches and the old
service worker), and appearance preferences are kept. The preview is different today: in the browser it keeps the demo
pharmacy on the computer (encrypted). That is fine for synthetic demo data, but the release build switches the web
version to memory only, and a browser check will prove that nothing is left after the tab closes.

## Same cloud, same accounts

The new app uses the same cloud (sync protocol 2), the same pharmacy sign-in and the same staff accounts. Nothing in
the cloud is migrated. Each device moves only its own local copy, so the owner's law (no change to cloud data without
approval) is not touched by the update itself.

## Checks that block the release

- Every page and behaviour matches the live app (parity matrix, `02-parity-matrix.md`). Work on this is in progress.
- The update has been rehearsed on real Windows and Android devices: install 1.35.x, make sales offline, then update.
  Nothing is lost, the unsent sales reach a test cloud, and a rollback works.
- The Android Keystore key guard is built.
- The full test suite and the browser checks pass on the release commit.
- Herbert gives an explicit go-ahead. Nothing is signed, published or released before that.
