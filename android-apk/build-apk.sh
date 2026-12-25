#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=== 1/4 Building PharmaBill Pro web app ==="
cd "$ROOT_DIR"
npm install
npm run build

echo "=== 2/4 Installing Capacitor Android wrapper dependencies ==="
cd "$SCRIPT_DIR"
npm install

echo "=== 3/4 Syncing Android project ==="
if [ ! -d "$SCRIPT_DIR/android" ]; then
  npx cap add android
else
  npx cap sync android
fi

echo "=== 4/4 Compiling Android APK (Debug) ==="
cd "$SCRIPT_DIR/android"
chmod +x ./gradlew
./gradlew assembleDebug

mkdir -p "$SCRIPT_DIR/output"
cp "$SCRIPT_DIR/android/app/build/outputs/apk/debug/app-debug.apk" "$SCRIPT_DIR/output/PharmaBill-Pro.apk"

echo ""
echo "DONE! Your APK is ready at:"
echo "  $SCRIPT_DIR/output/PharmaBill-Pro.apk"
