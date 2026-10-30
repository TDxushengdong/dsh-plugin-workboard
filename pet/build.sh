#!/bin/bash
# Build WorkboardPet.app into pet/build/ (native AppKit, no dependencies besides the Xcode command line tools).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$DIR/build/WorkboardPet.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp "$DIR/Info.plist" "$APP/Contents/Info.plist"
swiftc -O -framework AppKit -o "$APP/Contents/MacOS/WorkboardPet" "$DIR/WorkboardPet.swift"
codesign --force --sign - "$APP" >/dev/null
echo "Built $APP"
