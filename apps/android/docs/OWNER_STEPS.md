# Your steps

Nothing here blocks the work. Never send a password or key in chat.

## 1. One lasting test key (once, on your PC)
Until this is done, remove the old "RxPOS Test" app before installing each new build.

1. GitHub → the rxpos repository → Settings → Environments → New environment → `android-test`.
   Under *Deployment branches and tags* choose *Selected branches and tags* and add `v2-android`.
2. In PowerShell (needs Java; `keytool` comes with it). It asks for a password: choose a new one, at least 12 characters.

   ```powershell
   keytool -genkeypair -v -keystore rxpos-test.jks -alias rxpos-test -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=RxPOS Test"
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\rxpos-test.jks")) | Set-Clipboard
   ```
3. In `android-test` add two environment **secrets**:
   - `ANDROID_TEST_KEYSTORE_B64`: paste what was copied
   - `ANDROID_TEST_KEYSTORE_PASSWORD`: the password
4. Keep `rxpos-test.jks` and its password somewhere safe. Never use the live app's key here.

## 2. Two test pharmacies (needed from the build at the end of Stage 1)
1. Owner Console → create two pharmacies with invented names. No Mobile Money, SMS or EFRIS keys, no report emails, and
   staff emails that no real pharmacy uses.
2. In `android-test` add an environment **variable** `TEST_PHARMACIES`: their web addresses with a comma between them.
   For example `sample-one,sample-two`. Builds made before you
   add it can't sign in online; the next build can.
3. When testing ends, suspend or delete them in the Owner Console.

The repository is public, so someone could download a build and read these addresses in it. They can't sign in without
a password: give the test staff strong ones.

## 3. Ringing on a closed phone (needed from Stage 4)
1. Firebase console → the project the cloud already uses → Add app → Android → `com.rxpos.v2test`.
2. Download `google-services.json` and save its whole text in `android-test` as the secret `GOOGLE_SERVICES_JSON`.
   The next build has it. A closed phone rings only once the cloud change in [cloud/README.md](cloud/README.md) is live too.
3. For calls on mobile data, the relay keys on the cloud: root MAINTENANCE.md, section 1 (`TURN_KEY_ID`, `TURN_KEY_API_TOKEN`).

### Only if you use Nexgo terminals
Ask Nexgo or your terminal's reseller for the *SmartPos SDK* for Android (an `.aar` file), its manual, and whether an app may include it. Until then those terminals print through a Bluetooth, USB or network printer.

## 4. After each build
Follow [LIVE_TEST.md](LIVE_TEST.md). Real phones and printers: [DEVICE_TESTS.md](DEVICE_TESTS.md).

## 5. Before any store release
Google Play's declarations and Android developer verification. Details come in Stage 9.
