'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 42;
const NOTES = [
  'Cafe page: orders, busiest hours, player numbers over time, star ratings, goals and an order mistakes log.',
  'Handbook & feedback: a staff handbook everyone can read, and private feedback about team members for admins.',
  'Game editors: change the Quiz Centre questions, Rank Shop prices and the menu without opening Studio. Give or take points, and run points seasons with a leaderboard.',
  'Moderation: ban templates, evidence pictures on player pages, repeat offenders and bans ending soon, the Discord word filter, and mass actions (owner).',
  'Discord page: an embed builder with a live preview.',
  'Log in on a computer with your phone: tap "Log in with my phone instead" on the login page.',
  'View-only staff accounts: they can open every page but change nothing.',
  'System page (owner): update the bot by uploading the zip, change settings, see what\'s broken, read the error log and free up space.',
];

module.exports = { VERSION, NOTES };
