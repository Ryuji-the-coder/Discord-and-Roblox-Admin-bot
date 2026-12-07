#!/bin/bash
# Stops the bot and stops it starting by itself. Use "npm start" in Terminal again afterwards.
LABEL="com.robloxadminbot.bot"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$PLIST"
echo "The bot has stopped, and won't start by itself any more."
echo "To run it again, use npm start in Terminal (START-HERE.md), or double-click \"Start bot automatically.command\"."
echo
read -n 1 -s -r -p "Press any key to close this window."
echo
