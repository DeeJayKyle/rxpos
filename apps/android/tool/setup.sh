#!/usr/bin/env bash
# Installs the pinned tools for the RxPOS Android app (Linux). Safe to run again: what is there is kept.
#   bash apps/android/tool/setup.sh            Flutter, the Android SDK and the app's packages
#   bash apps/android/tool/setup.sh --no-sdk   Flutter and packages only (tests need no Android SDK)
# Then: source ~/rxpos-tools/env.sh
set -euo pipefail

FLUTTER_VERSION=3.50.4
FLUTTER_SHA256=42e2c5ae1fb14b1653570b17d5f7b30d11cc3fb412d03e695ef8150bb8abf468
SDK_PACKAGES=("platform-tools" "platforms;android-36" "build-tools;36.0.0")

TOOLS="${RXPOS_TOOLS:-$HOME/rxpos-tools}"
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$TOOLS"

if [ "$(cat "$TOOLS/flutter/.rxpos-version" 2>/dev/null)" != "$FLUTTER_VERSION" ]; then
  echo "Flutter $FLUTTER_VERSION"
  rm -rf "$TOOLS/flutter"
  curl -fsSL --retry 3 -o "$TOOLS/flutter.tar.xz" \
    "https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz"
  echo "$FLUTTER_SHA256  $TOOLS/flutter.tar.xz" | sha256sum -c -
  tar -xJf "$TOOLS/flutter.tar.xz" -C "$TOOLS"
  rm "$TOOLS/flutter.tar.xz"
  echo "$FLUTTER_VERSION" > "$TOOLS/flutter/.rxpos-version"
fi

cat > "$TOOLS/env.sh" <<ENV
export ANDROID_HOME="\${ANDROID_HOME:-$TOOLS/android-sdk}"
export PATH="$TOOLS/flutter/bin:\$ANDROID_HOME/cmdline-tools/latest/bin:\$ANDROID_HOME/platform-tools:\$PATH"
ENV
# shellcheck disable=SC1091
source "$TOOLS/env.sh"
git config --global --get-all safe.directory 2>/dev/null | grep -qxF "$TOOLS/flutter" || git config --global --add safe.directory "$TOOLS/flutter"
flutter config --no-analytics >/dev/null

if [ "${1:-}" != "--no-sdk" ]; then
  if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
    echo "Android command-line tools"
    LIST="$(curl -fsSL --retry 3 https://dl.google.com/android/repository/repository2-3.xml)"
    ZIP="$(grep -o 'commandlinetools-linux-[0-9]*_latest\.zip' <<<"$LIST" | sort -t- -k3 -V | tail -1)"
    mkdir -p "$ANDROID_HOME/cmdline-tools" "$TOOLS/unzip"
    curl -fsSL --retry 3 -o "$TOOLS/cmdline.zip" "https://dl.google.com/android/repository/$ZIP"
    unzip -q -o "$TOOLS/cmdline.zip" -d "$TOOLS/unzip"
    rm -rf "$ANDROID_HOME/cmdline-tools/latest"
    mv "$TOOLS/unzip/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
    rm -rf "$TOOLS/cmdline.zip" "$TOOLS/unzip"
  fi
  (yes || true) | sdkmanager --licenses >/dev/null 2>&1 || true
  sdkmanager --install "${SDK_PACKAGES[@]}" >/dev/null
fi

cd "$APP"
if [ -f pubspec.yaml ]; then flutter pub get; fi
echo "Ready. In this shell: source $TOOLS/env.sh"
