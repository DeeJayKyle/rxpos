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
flutter test integration_test/build_test.dart -d "$(adb devices | awk 'NR==2{print $1}')" --reporter expanded
