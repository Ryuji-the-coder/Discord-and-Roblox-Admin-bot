'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 44;
const NOTES = [
  'Search (top of the menu): one box that finds pages, settings, buttons and help, players, cases, appeals, bug reports, tickets, Team space posts, the handbook, staff accounts and your notes. Press Ctrl+K on any page to search quickly.',
  'Account lock: a staff account is locked after 5 wrong passwords (or two-step codes) in a row. Only the owner can unlock it, on Staff accounts. The owner gets a notification.',
  'Sign-ins (owner only, at the bottom of the Admin log) show the IP address of each sign-in, failed attempt and sign-out again.',
  'Lots of small fixes from a full check of every page, command and game script.',
];

module.exports = { VERSION, NOTES };
