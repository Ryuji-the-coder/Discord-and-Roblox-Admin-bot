#!/bin/bash
# Double-click this once. From then on the Dungeons Cafe bot starts by itself
# when this Mac turns on (or you log in), and starts again if it ever crashes.
# You don't need to keep a Terminal window open any more.
# To undo it, double-click "Stop automatic start.command".

cd "$(dirname "$0")" || exit 1
BOT_DIR="$(pwd)"
LABEL="com.dungeonscafe.bot"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

finish() { echo; read -n 1 -s -r -p "Press any key to close this window."; echo; exit "$1"; }

NODE="$(command -v node)"
if [ -z "$NODE" ]; then
  for p in /opt/homebrew/bin/node /usr/local/bin/node; do [ -x "$p" ] && NODE="$p" && break; done
fi
if [ -z "$NODE" ]; then
  echo "Couldn't find Node.js. Install the LTS version from https://nodejs.org, then try again."
  finish 1
fi
if [ ! -f "$BOT_DIR/settings.txt" ] || [ ! -f "$BOT_DIR/src/index.js" ]; then
  echo "This file must stay inside the dungeons-cafe-bot folder (next to settings.txt)."
  finish 1
fi
if [ ! -d "$BOT_DIR/node_modules" ]; then
  echo "Run npm install in this folder first (see START-HERE.md, step 5), then double-click this again."
  finish 1
fi

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
mkdir -p "$HOME/Library/LaunchAgents" "$BOT_DIR/logs"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$NODE")</string>
    <string>$(xml "$BOT_DIR/src/index.js")</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$BOT_DIR")</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$(xml "$BOT_DIR/logs/bot.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$BOT_DIR/logs/bot.log")</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
if launchctl bootstrap "gui/$(id -u)" "$PLIST"; then
  echo "Done! The bot now starts by itself, and restarts if it crashes."
  echo
  echo "  - Close any other Terminal window that is running the bot (Control + C there)."
  echo "    If one is still open, the automatic copy waits and takes over when you close it."
  echo "  - To see what the bot is saying, double-click \"Show bot messages.command\"."
  echo "  - After changing settings.txt, double-click this file again to restart the bot."
  finish 0
else
  echo "macOS didn't accept it. Take a screenshot of this window and send it to Claude."
  finish 1
fi
