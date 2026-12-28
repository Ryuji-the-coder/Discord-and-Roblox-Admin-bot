'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 52;
const NOTES = [
  'People are told on Discord when they\'re banned from the group or the game on the dashboard (if they\'ve used /verify). Change what it says, or switch it off, in Add-ons > Ban messages.',
  'Group & ranks: a Bulk bans box. Ban, temp ban or unban up to 50 players from the group, the game or both, with a message they see. It\'s for the owner only until "Bulk bans for staff" is switched on in Add-ons.',
  'Game check no longer says a game is broken when it\'s Roblox that isn\'t answering.',
  'Backups now include ban evidence pictures, saved ticket chats and profile pictures.',
  'One temp ban that can\'t be lifted no longer holds up the others.',
  'Fix (52.1): temporary ranks and roles always end, even if Roblox or Discord was down at that minute. The Rank Shop never gives a rank and the points back.',
  'Fix (52.1): Bulk bans never shorten a longer or permanent ban. Giveaways, tickets, ban appeals and booked shifts cope when Discord doesn\'t answer.',
  'Fix (52.2): posts, DMs, log entries and cafe points that can\'t be sent because Discord or Roblox is down are kept and sent when it\'s back.',
  'Fix (52.2): booked restarts, staff-only mode and announcements try again if Roblox or Discord doesn\'t answer. A new season never loses the last winners. Double points can run past midnight (fri 22:00-02:00 x2).',
  'New (52.3): messages sent through the bot say who sent them: "Message from" and the person\'s Roblox username once they\'ve used /verify. The owner\'s messages have no title, just the message.',
];

module.exports = { VERSION, NOTES };
