'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 45;
const NOTES = [
  'Two Discord servers: put your second server (e.g. HR) in EXTRA_SERVER_IDS (System > Settings) and the bot works in both, with all its slash commands.',
  'The server button at the top of the dashboard (⇄) swaps between your servers in one tap. The top bar turns purple while you are looking at the second server.',
  'New /servers command in Discord: shows which servers the bot works in, which one you are in, and which roles can use it there.',
];

module.exports = { VERSION, NOTES };
