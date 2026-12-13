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

# Install the packages the first time, after an update, or if the folder came from a Mac.
WANT="$(cat package.json package-lock.json 2>/dev/null | sha1sum | cut -d' ' -f1)-$(node -v)-$(uname -m)"
HAVE="$(cat node_modules/.docker-ready 2>/dev/null || true)"
if [ "$WANT" != "$HAVE" ]; then
  echo "Installing the bot's packages (first start or after an update). This takes a minute..."
  rm -rf node_modules
  if [ -f package-lock.json ]; then
    npm ci --omit=dev --no-audit --no-fund
  else
    npm install --omit=dev --no-audit --no-fund
  fi
  echo "$WANT" > node_modules/.docker-ready
fi

exec node src/index.js
