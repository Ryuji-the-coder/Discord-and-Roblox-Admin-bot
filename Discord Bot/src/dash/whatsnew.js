'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 43;
const NOTES = [
  'Customise (in the menu): change colours, fonts, corners, spacing, the side menu, the top bar, page names and icons, arrange or hide cards on any page, and share your layout with a code. Only you see your changes.',
  'Team space: noticeboard with read receipts, countdowns, staff polls, an ideas board, awards, incident reports, requests to admins, shift handover, meeting and interview notes, a library, a post and event planner, staff availability, a Robux ledger and prize payouts.',
  'Toolbox: Discord time stamps and message preview, random picker and teams, coin and dice, time zones, QR codes, points and Robux calculators, username to ID, giveaway codes, a stopwatch and a timer.',
  'Analytics (admins): dashboard activity, logins, busiest times, most active staff, and group and Discord member growth.',
  'Fixed: on iPhone, new accounts can now scroll down to set up two-step login.',
];

module.exports = { VERSION, NOTES };
