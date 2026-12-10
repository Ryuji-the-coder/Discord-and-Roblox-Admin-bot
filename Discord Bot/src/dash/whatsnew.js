'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 46;
const NOTES = [
  'Bot log (Admin in the menu): everything the bot logs, from every Discord server and this dashboard: bans, kicks, warnings, strikes, ranks, shift and training claims, game actions, lockdowns and more. Filter by server, kind, name or date, download it as a spreadsheet, and new entries appear by themselves.',
  'Copy every log to your HR server: on Add-ons, switch to the HR server, pick its log channel and tick "Copy every log from all your servers into this log channel".',
  'Commands that change something but never logged before (like /raid, /gamelock, /doublepoints, /panic, /temp, /channelhours and /giveaway) now always leave a log entry.',
  'Two Discord servers: put your second server in EXTRA_SERVER_IDS (System > Settings), and use the ⇄ button at the top to swap between them. /servers in Discord shows both.',
];

module.exports = { VERSION, NOTES };
