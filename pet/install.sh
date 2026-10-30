#!/bin/bash
# Install Workboard Pet for the current user:
#   - builds the app and copies it to ~/Applications
#   - writes ~/.config/workboard-pet/config.json (node binary, plugin CLI, DSH home)
#   - registers a LaunchAgent so the pet starts at login, then starts it
#
# Usage: pet/install.sh [--dsh-home <dir>] [--node <path>] [--open-app <path.app>] [--icon <image>]
# --icon: an image whose dark figure becomes the pet (recolored per state). Defaults to the DeepSeek Harness
#         app icon when that app is installed; the image is read at runtime and never copied into this repo.
# --mood-images <dir>: a directory with one full-color image per state (happy, alarm, watching, excited, confused;
#         any image extension), shown instead of the icon. pet/fetch-blue-fish-stickers.sh downloads such a set.
# The plugin must be built first (lib/cli.js), e.g. `pnpm run build`.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
DSH_HOME_ARG="${DSH_HOME:-$HOME/.dsh}"
NODE_BIN=""
OPEN_APP=""
ICON=""
MOOD_DIR=""
for candidate in "/Applications/DeepSeek Harness.app/Contents/Resources/icon.png" "$HOME/Applications/DeepSeek Harness.app/Contents/Resources/icon.png"; do
  [ -z "$ICON" ] && [ -f "$candidate" ] && ICON="$candidate"
done
while [ $# -gt 0 ]; do
  case "$1" in
    --dsh-home) DSH_HOME_ARG="$2"; shift 2 ;;
    --node) NODE_BIN="$2"; shift 2 ;;
    --open-app) OPEN_APP="$2"; shift 2 ;;
    --icon) ICON="$2"; shift 2 ;;
    --mood-images) MOOD_DIR="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done
if [ -z "$NODE_BIN" ]; then
  NODE_BIN="$("${SHELL:-/bin/zsh}" -lic 'command -v node' 2>/dev/null | tail -1 || true)"
fi
[ -x "$NODE_BIN" ] || { echo "node not found; pass --node <path>" >&2; exit 1; }
[ -f "$ROOT/lib/cli.js" ] || { echo "lib/cli.js missing; build the plugin first" >&2; exit 1; }

bash "$DIR/build.sh"
mkdir -p "$HOME/Applications"
rm -rf "$HOME/Applications/WorkboardPet.app"
cp -R "$DIR/build/WorkboardPet.app" "$HOME/Applications/WorkboardPet.app"

CONFIG_DIR="$HOME/.config/workboard-pet"
mkdir -p "$CONFIG_DIR"
NODE_BIN="$NODE_BIN" CLI="$ROOT/lib/cli.js" DSH_HOME_ARG="$DSH_HOME_ARG" OPEN_APP="$OPEN_APP" ICON="$ICON" MOOD_DIR="$MOOD_DIR" CONFIG="$CONFIG_DIR/config.json" \
  "$NODE_BIN" -e '
    const fs = require("fs")
    const config = { node: process.env.NODE_BIN, cli: process.env.CLI, dshHome: process.env.DSH_HOME_ARG, refreshMinutes: 5 }
    if (process.env.OPEN_APP) config.openAppPath = process.env.OPEN_APP
    if (process.env.ICON) config.iconPath = process.env.ICON
    if (process.env.MOOD_DIR) {
      const path = require("path")
      const images = {}
      for (const file of fs.readdirSync(process.env.MOOD_DIR)) {
        const mood = path.parse(file).name
        if (["happy", "alarm", "watching", "excited", "confused"].includes(mood)) images[mood] = path.join(process.env.MOOD_DIR, file)
      }
      if (Object.keys(images).length) config.moodImages = images
    }
    fs.writeFileSync(process.env.CONFIG, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 })
  '

LABEL="dev.workboard.pet"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$HOME/Applications/WorkboardPet.app/Contents/MacOS/WorkboardPet</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Interactive</string>
</dict>
</plist>
PLIST
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Workboard Pet installed and started (config: $CONFIG_DIR/config.json)"
