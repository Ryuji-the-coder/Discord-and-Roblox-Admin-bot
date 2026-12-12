# Docker image for the bot (for a NAS such as Synology).
# The image only holds Node.js. The bot's own folder (code, settings.txt, data)
# is mounted at /bot, so dashboard updates and your data stay on the NAS.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends tini procps ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY start.sh /usr/local/bin/start-bot
RUN chmod 755 /usr/local/bin/start-bot

ENV NODE_ENV=production BOT_IN_DOCKER=1
WORKDIR /bot
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/start-bot"]
