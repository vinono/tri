#!/usr/bin/env bash
set -euo pipefail

# Build, bundle standalone tri-vision OCR/QR helper, sign with the stable local
# "TRI Local Dev" certificate (preserving macOS TCC Screen Recording permission
# across rebuilds), and install to /Applications/TRI.app.
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CERT_NAME="${TRI_SIGN_IDENTITY:-TRI Local Dev}"
APP_OUT="$ROOT_DIR/.nsh/out/TRI.app"
APP_DST="/Applications/TRI.app"
HELPER_SRC="$ROOT_DIR/ext/vonono-native/src/vision_helper.m"
HELPER_CACHE="$ROOT_DIR/.nsh/out/tri-vision"

export PATH="$HOME/.cargo/bin:$HOME/.nsh/bin:$HOME/.local/bin:$PATH"

cd "$ROOT_DIR"
if [[ "${1:-}" != "--skip-build" ]]; then
  nsh package --target macos --arch arm64 --icon assets/app-icon.png --out .nsh/out
fi

# Build standalone ~55 KB Vision daemon helper only when source changes so macOS keeps its ANE cache warm
mkdir -p "$ROOT_DIR/.nsh/out"
if [[ ! -f "$HELPER_CACHE" || "$HELPER_SRC" -nt "$HELPER_CACHE" ]]; then
  clang -Os -fobjc-arc \
    -framework Foundation -framework CoreGraphics -framework ImageIO -framework Vision \
    "$HELPER_SRC" -o "$HELPER_CACHE"
  strip -x "$HELPER_CACHE" || true
fi

killall TRI tri-ui tri-vision 2>/dev/null || true
sleep 0.4

rm -rf "$APP_DST"
ditto "$APP_OUT" "$APP_DST"
cp "$HELPER_CACHE" "$APP_DST/Contents/MacOS/tri-vision"
chmod +x "$APP_DST/Contents/MacOS/tri-vision"
strip -x "$APP_DST/Contents/MacOS/TRI" 2>/dev/null || true

# Instruct macOS libmalloc to return freed large/small pages immediately instead of
# hoarding 140+ MB in Malloc Large (empty) after GIF recording & long scrolling captures.
PLIST="$APP_DST/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Delete :LSEnvironment" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :LSEnvironment dict" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :LSEnvironment:MallocSpaceEfficient string 1" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :LSEnvironment:MallocLargeCache string 0" "$PLIST"

if security find-identity -p codesigning 2>/dev/null | grep -q "$CERT_NAME"; then
  codesign --force --sign "$CERT_NAME" --identifier "com.tri.screenshot.vision" "$APP_DST/Contents/MacOS/tri-vision"
  codesign --force --sign "$CERT_NAME" \
    --requirements "=designated => identifier \"com.tri.screenshot\" and certificate leaf[subject.CN] = \"$CERT_NAME\"" \
    "$APP_DST"
  echo "Signed $APP_DST (including tri-vision helper) with '$CERT_NAME'."
else
  codesign --force --sign - --identifier "com.tri.screenshot.vision" "$APP_DST/Contents/MacOS/tri-vision"
  codesign --force --sign - "$APP_DST"
  echo "Warning: '$CERT_NAME' not found in Keychain; installed ad-hoc build."
fi

open "$APP_DST"
