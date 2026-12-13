'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 49;
const NOTES = [
  'Rank changes and join requests can use the Roblox API key, which doesn\'t expire like the cookie (START-HERE Step 35). The Overview shows which one is used.',
  'Health alerts now DM the owner, send a phone notification and copy into the Bot log and HR log channel.',
  '/lock, /unlock, /slowmode and /purge are now /channel lock, unlock, slowmode and purge (same as before, frees room for new commands).',
  'Staff accounts: new switch to show Discord moderation commands to everyone, so the tick-boxes fully decide.',
  'settings.txt and the data folder are now kept private to the bot (shown on the Overview).',
  'Backups: a Check button for each backup, and an optional monthly check.',
  'New add-on: Game health check (data stores, bans and game scripts, every 3 hours).',
  'The message preview shows pictures from Discord and Imgur links.',
  'Fix (49.1): updating from the System page now always restarts the bot, even if it was started by hand. If a new version can\'t start, the bot goes back to the old one by itself and says why.',
];

module.exports = { VERSION, NOTES };
