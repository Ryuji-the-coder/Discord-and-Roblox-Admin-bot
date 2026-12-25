'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 50;
const NOTES = [
  'A red warning if two copies of the bot run from the same folder (or iCloud syncs the folder). Every save now uses its own temporary file, which fixes the "ENOENT ... .tmp" messages.',
  'Players > Player lookup: a Full timeline with everything about a player (history, strikes, notes, Bot log, sessions hosted).',
  'Staff activity: staff scorecards for the last 30 days, with a "gone quiet" flag.',
  'Cafe game: book staff-only mode for later (once, daily or weekly).',
  'Two-person approval can cover Discord commands too (/groupban, /grouptempban, /gameban, /groupkick, /setrank).',
  'Bot log: an Undo button for rank changes, bans and strikes, for 7 days, including ones done with Discord commands.',
  'The weekly report now lists anything that needs fixing.',
  'Fix: restoring a backup (System) no longer fails.',
  'Fix (50.1): booked restarts and staff-only mode use UK time (even on a phone set to another time zone) and stay at that time when the clocks change.',
  'Fix (50.1): Undo won\'t undo a rank that has changed again since, and can be tried again if Roblox was down. Discord askers get a DM when their request is approved or turned down.',
  'Fix (50.1): clearer messages when Discord refuses something (like a missing permission), and a damaged data file is kept in data/damaged instead of being replaced.',
  'Fix (50.1.1): newer discord.js (14.29), with a security fix for its connection to Discord. The update installs it by itself.',
];

module.exports = { VERSION, NOTES };
