'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 47;
const NOTES = [
  'Publish a game update (System, owner only): save the game in Studio with File > Save to File, then upload the .rbxl file here to publish it, and restart the servers so everyone gets it. Needs the API key to have the publish permission for that game.',
  'Bot log (Admin in the menu): everything the bot logs, from every Discord server and this dashboard, with filters, live updates and a spreadsheet download.',
  'Copy every log to your HR server: on Add-ons, switch to the HR server, pick its log channel and tick "Copy every log from all your servers into this log channel".',
  'Two Discord servers: EXTRA_SERVER_IDS (System > Settings), the ⇄ button at the top, and /servers in Discord.',
];

module.exports = { VERSION, NOTES };
