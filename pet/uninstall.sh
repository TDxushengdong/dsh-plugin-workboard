#!/bin/bash
# Remove Workboard Pet: stop it, unregister the LaunchAgent and delete the app and its config.
set -uo pipefail
LABEL="dev.workboard.pet"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/Applications/WorkboardPet.app" "$HOME/.config/workboard-pet"
defaults delete "$LABEL" 2>/dev/null
echo "Workboard Pet removed"
