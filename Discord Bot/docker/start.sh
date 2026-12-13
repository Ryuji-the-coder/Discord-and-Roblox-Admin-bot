#!/bin/sh
# Starts the bot inside Docker. Docker restarts the container whenever the bot
# stops (for example after "Restart the bot" or an update on the dashboard).
set -e
cd "${BOT_DIR:-/bot}"

if [ ! -f settings.txt ] || [ ! -f src/index.js ]; then
  echo "The bot folder isn't mounted at /bot (settings.txt or src/index.js is missing)."
  echo "Check the folder you picked when you made the project. Waiting 10 minutes before trying again."
  sleep 600
  exit 1
fi

# Only one copy of the bot runs in this container, so an old process ID file is always stale.
rm -f data/bot.pid

# Install the packages the first time, when an update changes them, or if the folder came from a Mac.
# (Only the package list counts, not the version number, so most updates don't reinstall anything.)
DEPS="$(node -e "const p=require('./package.json');process.stdout.write(JSON.stringify(p.dependencies||{}))" 2>/dev/null)"
WANT="$( (echo "$DEPS"; cat package-lock.json 2>/dev/null) | sha1sum | cut -d' ' -f1)-$(node -v)-$(uname -m)"
HAVE="$(cat node_modules/.docker-ready 2>/dev/null || true)"
if [ "$WANT" != "$HAVE" ]; then
  echo "Installing the bot's packages (first start or after an update that needs new ones). This can take a few minutes..."
  OK=0
  if [ -f node_modules/.docker-ready ]; then
    # Installed here before: update in place, so the bot can still start if the internet is down
    npm install --omit=dev --no-audit --no-fund && OK=1
  else
    # First start (or packages from a Mac): start clean
    rm -rf node_modules
    if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund && OK=1; else npm install --omit=dev --no-audit --no-fund && OK=1; fi
  fi
  if [ "$OK" = "1" ]; then
    echo "$WANT" > node_modules/.docker-ready
  else
    echo "Installing packages didn't work (is the NAS online?). Trying to start anyway; it tries again next restart."
  fi
fi

exec node src/index.js
