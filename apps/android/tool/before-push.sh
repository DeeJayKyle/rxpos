#!/usr/bin/env bash
# The quick checks GitHub makes on every push, run before one (the tests are tool/test.sh). Add the files to git first:
#   git add -A apps/android .github/workflows/android-v2.yml && bash apps/android/tool/before-push.sh
set -euo pipefail
[ -f "$HOME/rxpos-tools/env.sh" ] && source "$HOME/rxpos-tools/env.sh"
cd "$(dirname "$0")/../../.."
fresh() { git diff --name-only -- apps/android; }
before="$(fresh)"
[ -z "$before" ] || { echo "Add these to git first:"; echo "$before"; exit 1; }
(cd apps/android && dart run build_runner build > /dev/null)
node apps/android/tool/make-madeup.mjs > /dev/null
node apps/android/tool/make-cases.mjs > /dev/null 2>&1
node apps/android/tool/make-features.mjs > /dev/null
left="$(fresh)"
[ -z "$left" ] || { echo "Made again, so out of date in git:"; echo "$left"; exit 1; }
node apps/android/tool/check-paths.mjs
npx eslint apps/android/tool --max-warnings 0
(cd apps/android && flutter analyze)
echo "Ready to push"
