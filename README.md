# Discord and Roblox admin bot

This is a Discord bot for running a Roblox group. It covers ranking, group and game moderation, shifts and training sessions, and Discord moderation. It also includes an optional staff web dashboard and Roblox game scripts that work with it.

It runs on your own Mac. Nothing here contains anyone's IDs or passwords: you fill in your own.

## Start here

| Folder | What it is | Open this first |
| --- | --- | --- |
| `Discord Bot` | The bot itself (Node.js 18 or newer) | `Discord Bot/START-HERE.md` |
| `Game files` | Scripts to add to your Roblox games in Studio | `Game files/READ-ME-FIRST.md` |

## What you need to fill in

**In the bot**, rename `Discord Bot/settings-template.txt` to `settings.txt`, then fill in these 4 values:

| Setting | Where to get it |
| --- | --- |
| `DISCORD_TOKEN` | Discord Developer Portal > your app > **Bot** > **Reset Token** |
| `DISCORD_SERVER_ID` | Right-click your server's icon > **Copy Server ID** |
| `ROBLOX_COOKIE` | The bot account's `.ROBLOSECURITY` cookie (START-HERE.md, Step 3C) |
| `ROBLOX_GROUP_ID` | The number in your group's web address |

Everything else in `settings.txt` is optional.

**In the game scripts**, look for `<<< FILL IN`:

| Script | Fill in |
| --- | --- |
| `AdminPanel` | Your Roblox user ID in `OWNER_USER_IDS`, and your group ID in `GROUP_ID` |
| `PointsAndRanks` | Your group ID in `GROUP_ID` |
| `CafeExtras` | Your group ID in `GROUP_ID` |
| `ModCall` | Your Discord webhook link in `WEBHOOK_URL` |
| `GroupOnly` (optional) | Your group ID in `GROUP_ID` |

The game scripts and the bot share save names that start with `AdminBot_`. If you rename one, rename it in both places.

## Keep it safe

- **Never upload `settings.txt`.** It holds your bot token and your Roblox cookie. The `.gitignore` file keeps it out of Git.
- Anyone with the cookie can use your bot account. If it ever leaks, log that account out of Roblox and copy a fresh cookie.
