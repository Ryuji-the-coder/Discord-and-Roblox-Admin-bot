#!/bin/bash
# Shows what the automatically started bot is saying (the same text you'd see in Terminal).
# Closing this window does NOT stop the bot.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
touch logs/bot.log
echo "Showing the bot's messages. Closing this window does NOT stop the bot."
echo "------------------------------------------------------------------------"
tail -n 60 -f logs/bot.log
