#!/usr/bin/env bash
# On a running emulator (GitHub): the release build opens and stays open; then the real app makes a sale.
#   bash tool/emulator.sh <release apk for the emulator>
set -euo pipefail
APK="$1" OUT=build/emulator ID=com.rxpos.v2test
mkdir -p "$OUT"
trap 'adb logcat -d > "$OUT/logcat.txt" || true' EXIT
adb install -r "$APK"
adb logcat -c
adb shell monkey -p "$ID" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 25
adb exec-out screencap -p > "$OUT/release-opened.png"
adb shell pidof "$ID" || { echo "The release build closed by itself"; adb logcat -d | grep -E "FATAL|AndroidRuntime|flutter" | tail -40; exit 1; }
if adb logcat -d | grep -E "FATAL EXCEPTION|Unhandled Exception"; then exit 1; fi
adb uninstall "$ID" # the test below is signed with another key
DEVICE="$(adb devices | awk 'NR==2{print $1}')"
timeout 900 flutter test integration_test/build_test.dart -d "$DEVICE" --reporter expanded
# nothing about people or sales in the phone's log
adb logcat -d > "$OUT/logcat.txt"
if grep -iE "Tia Sample|Calmex|R-MAI-|UGX [0-9]" "$OUT/logcat.txt"; then echo "The phone's log shows what was sold or who sold it"; exit 1; fi
adb uninstall "$ID" || true
# how long things take on a large pharmacy: compiled as people get it (profile mode); the first opening fills the phone,
# then the app is opened from nothing three times, by Android's launcher
adb shell cat /proc/meminfo | head -1
flutter build apk --profile --target-platform android-x64 --target integration_test/speed_test.dart
adb install -r build/app/outputs/flutter-apk/app-profile.apk
for n in 0 1 2 3; do
  adb shell am force-stop "$ID"
  adb logcat -c
  adb shell monkey -p "$ID" -c android.intent.category.LAUNCHER 1 >/dev/null
  SAID=""
  for _ in $(seq 1 180); do # at most 6 minutes each
    sleep 2
    SAID="$(timeout 20 adb logcat -d -s flutter:I | grep -aoE "SPEED(-DONE|-FAILED)?( .*)?$" || true)"
    if grep -qE "^SPEED-(DONE|FAILED)" <<<"$SAID"; then break; fi
  done
  if ! grep -q "^SPEED-DONE" <<<"$SAID"; then
    echo "Opening $n did not finish:"
    grep -a "SPEED" <<<"$SAID" || true
    timeout 20 adb exec-out screencap -p > "$OUT/speed-stopped.png" || true
    timeout 20 adb logcat -d | grep -E "flutter|AndroidRuntime|FATAL|lowmemory|ActivityManager.*$ID" | tail -60
    exit 1
  fi
  sed -n 's/^SPEED {/{/p' <<<"$SAID" | jq -s add > "$OUT/speed-$n.json"
done
# a copied database can't be read: taken off the phone with full rights, it holds no words of the pharmacy
timeout 60 adb root && timeout 60 adb wait-for-device
FILE="$(adb shell "find /data/data/$ID /data/user/0/$ID -name 'rxpos.sqlite' 2>/dev/null" | head -1 | tr -d '\r')"
[ -n "$FILE" ] || { echo "The database file was not found"; exit 1; }
adb exec-out cat "$FILE" > "$RUNNER_TEMP/copied.sqlite"
[ "$(stat -c %s "$RUNNER_TEMP/copied.sqlite")" -gt 5000000 ] || { echo "The copied database is too small to be the large pharmacy"; exit 1; }
if grep -aqE "SQLite format 3|Sample Medicine|productId" "$RUNNER_TEMP/copied.sqlite"; then echo "The copied database can be read"; exit 1; fi
if command -v sqlite3 >/dev/null && sqlite3 "$RUNNER_TEMP/copied.sqlite" "select count(*) from records" 2>/dev/null; then echo "The copied database opens without its key"; exit 1; fi
echo "The copied database can't be read"
node tool/speed-check.mjs "$OUT"
