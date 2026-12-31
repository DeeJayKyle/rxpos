#!/usr/bin/env bash
# On a running emulator (GitHub), one of two parts that run side by side on two machines:
#   bash tool/emulator.sh sale <release apk>    the release build opens, and opens again after it was stopped; then the real app makes a sale
#   bash tool/emulator.sh speed <profile apk>   how long things take on a large pharmacy, and a copied database can't be read
set -euo pipefail
PART="$1" APK="$2" OUT=build/emulator ID=com.rxpos.v2test
mkdir -p "$OUT"
trap 'timeout 30 adb logcat -d > "$OUT/logcat-$PART.txt" || true' EXIT

# What Android itself says about the app, when it doesn't open
why() {
  timeout 20 adb exec-out screencap -p > "$OUT/$PART-stopped.png" || true
  echo "--- processes"; timeout 20 adb shell "ps -A -o PID,PPID,STAT,WCHAN,ETIME,NAME | grep -E 'rxpos|zygote|system_server'" || true
  echo "--- what Android holds about it"; timeout 20 adb shell dumpsys activity processes "$ID" | head -60 || true
  echo "--- windows"; timeout 20 adb shell dumpsys window | grep -E "mCurrentFocus|mFocusedApp|mAwake|isKeyguardShowing|Application Error|ANR" | head || true
  echo "--- room"; timeout 20 adb shell "df -h /data; cat /proc/meminfo | head -3" || true
  echo "--- the log"; timeout 20 adb logcat -d -b main,system,crash,events | grep -E "rxpos|flutter|FATAL|DEBUG  |libc  |Zygote|lowmemory|lmkd|am_proc|am_kill|wm_|Watchdog" | grep -v "SPEED {" | tail -120 | cut -c1-260 || true
}

# Stops the app, waits until it has really gone, then opens it as the launcher does
reopen() {
  adb shell am force-stop "$ID"
  for _ in $(seq 1 20); do adb shell pidof "$ID" >/dev/null || break; sleep 1; done
  if adb shell pidof "$ID"; then echo "The app is still running 20 seconds after it was stopped"; why; exit 1; fi
  adb logcat -c
  timeout 90 adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$ID/.MainActivity" | tee "$OUT/opened.txt" || true
  if ! grep -q "Status: ok" "$OUT/opened.txt" || ! adb shell pidof "$ID" >/dev/null; then echo "The app did not open"; why; exit 1; fi
}

GRANT=()
# nobody is there to answer Android's questions ("Allow notifications?"), and an open question stays on top of the app
# even after the app was stopped: allowed beforehand where the app is opened again and again
[ "$PART" = speed ] && GRANT=(-g)
adb install -r "${GRANT[@]}" "$APK"
if [ "$PART" = sale ]; then
  reopen
  sleep 25
  adb exec-out screencap -p > "$OUT/release-opened.png"
  adb shell pidof "$ID" || { echo "The release build closed by itself"; why; exit 1; }
  reopen # a second time, with what the first left on the phone
  sleep 10
  adb shell pidof "$ID" || { echo "The release build closed by itself the second time"; why; exit 1; }
  if adb logcat -d | grep -E "FATAL EXCEPTION|Unhandled Exception"; then exit 1; fi
  adb uninstall "$ID" # the test below is signed with another key
  DEVICE="$(adb devices | awk 'NR==2{print $1}')"
  timeout 900 flutter test integration_test/build_test.dart -d "$DEVICE" --reporter expanded
  # nothing about people or sales in the phone's log
  adb logcat -d > "$OUT/logcat.txt"
  if grep -iE "Tia Sample|Calmex|R-MAI-|UGX [0-9]" "$OUT/logcat.txt"; then echo "The phone's log shows what was sold or who sold it"; exit 1; fi
  exit 0
fi

# how long things take on a large pharmacy: compiled as people get it (profile mode); the first opening fills the phone,
# then the app is opened from nothing three times, by Android itself
adb shell cat /proc/meminfo | head -1
# the screen of a phone with 2 GB of memory (720 x 1600), not the 1080 x 2400 of the emulated one
adb shell wm size 720x1600
adb shell wm density 320
for n in 0 1 2 3; do
  reopen
  SAID=""
  for _ in $(seq 1 120); do # at most 4 minutes each
    sleep 2
    SAID="$(timeout 20 adb logcat -d -s flutter:I | grep -aoE "SPEED(-DONE|-FAILED)?( .*)?$" || true)"
    if grep -qE "^SPEED-(DONE|FAILED)" <<<"$SAID"; then break; fi
    if ! adb shell pidof "$ID" >/dev/null; then echo "The app closed by itself"; break; fi
  done
  if ! grep -q "^SPEED-DONE" <<<"$SAID"; then
    echo "Opening $n did not finish:"
    grep -a "SPEED" <<<"$SAID" || true
    why
    exit 1
  fi
  echo "Opening $n finished"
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
