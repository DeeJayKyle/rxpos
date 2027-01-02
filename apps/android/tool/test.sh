#!/usr/bin/env bash
# Every test of the app, side by side: the widget tests in parts, the pages (test/features) and the others. Logs: build/test-logs/ (.json: every test by name).
#   bash apps/android/tool/test.sh [parts of the widget tests, default 3]
# Not here: test/cloud (needs a local cloud: tool/cloud-tests.mjs) and integration_test (needs an Android device).
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
PARTS="${1:-3}"
[ -f "$HOME/rxpos-tools/env.sh" ] && source "$HOME/rxpos-tools/env.sh"
rm -rf build/test-logs && mkdir -p build/test-logs # never an earlier run's results
flutter pub get >/dev/null || exit 1
# one quick test first, on its own: it builds the shared test assets, which runs starting together would spoil for each other
flutter test --no-pub test/rules/money_test.dart >/dev/null 2>&1 || { flutter test --no-pub test/rules/money_test.dart; exit 1; }
NAMES=()
run() { local n="build/test-logs/$1" log="build/test-logs/$1.log"; shift; timeout -k 10 1200 flutter test --no-pub --reporter expanded --file-reporter "json:$n.json" "$@" >"$log" 2>&1; echo "exit $?" >>"$log"; }
mapfile -t OTHERS < <(find test -mindepth 1 -maxdepth 1 -type d ! -name widgets ! -name cloud ! -name features ! -name walk | sort; find test -maxdepth 1 -name '*_test.dart')
run others "${OTHERS[@]}" & NAMES+=(others)
run features test/features & NAMES+=(features) # the largest folder, beside the rest
run walk test/walk & NAMES+=(walk) # every button of every page: long, so it has its own time limit
for ((i = 0; i < PARTS; i++)); do run "widgets-$i" test/widgets --total-shards "$PARTS" --shard-index "$i" & NAMES+=("widgets-$i"); done
wait
bad=0
for n in "${NAMES[@]}"; do
  f="build/test-logs/$n.log"
  echo "$n: $(grep -E '^[0-9:]+ \+' "$f" | tail -1 | grep -oE '^[0-9:]+ \+[0-9]+( ~[0-9]+)?( -[0-9]+)?'), $(tail -1 "$f")"
  if [ "$(tail -1 "$f")" != "exit 0" ]; then bad=1; grep -E -A12 '\[E\]' "$f" | head -150; # the test and what it said
    grep -E -A25 'EXCEPTION CAUGHT|^  (Expected|Error)' "$f" | head -120; fi
done
exit $bad
