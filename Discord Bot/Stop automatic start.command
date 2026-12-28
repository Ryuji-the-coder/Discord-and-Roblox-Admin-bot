#!/bin/bash
# Stops the bot and stops it starting by itself. Use "npm start" in Terminal again afterwards.
LABEL="com.robloxadminbot.bot"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$PLIST"
# Wait until it has really stopped (up to 20 seconds) before saying so.
for _ in $(seq 1 20); do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
echo "The bot has stopped, and won't start by itself any more."
echo "To run it again, use npm start in Terminal (START-HERE.md), or double-click \"Start bot automatically.command\"."
echo
read -n 1 -s -r -p "Press any key to close this window."
echo
