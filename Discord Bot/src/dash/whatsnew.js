'use strict';

/** Shown once to each account after an update ("What's new"). Bump VERSION when adding notes. */

const VERSION = 48;
const NOTES = [
  'Welcome setup: new staff accounts get a short set-up the first time they log in (colours, light or dark, text size, side menu, start page). Skip it any time; change it later in Customise.',
  'Short menu (Staff accounts > Edit access): pick the pages someone sees in their menu. They can still tap "Show all pages".',
  'Discord link (Staff accounts > Edit access): link a staff account to a Discord account. The owner can make Discord commands follow each account\'s tick-boxes (off to start).',
  'Bot log: decisions made with buttons in Discord (leave, tickets, applications and more) are now logged too. In-game panel actions can be too (Add-ons > In-game panel actions in the Bot log).',
  'Daily backups can also go to Google Drive (Add-ons > Daily backups).',
  'The bot can now run on a NAS with Docker (48.2). See docker/DOCKER-NAS.md in the bot folder.',
  'Bug fixes (48.1): /temp role can no longer give a role above your own, /staff mynext skips ranks the bot can\'t give, mentor buttons only work for the person they were sent to, and some small wording fixes.',
  'Publish a game update (System, owner only): save the game in Studio with File > Save to File, then upload the .rbxl file here to publish it, and restart the servers so everyone gets it. Needs the API key to have the publish permission for that game.',
  'Bot log (Admin in the menu): everything the bot logs, from every Discord server and this dashboard, with filters, live updates and a spreadsheet download.',
  'Copy every log to your HR server: on Add-ons, switch to the HR server, pick its log channel and tick "Copy every log from all your servers into this log channel".',
  'Two Discord servers: EXTRA_SERVER_IDS (System > Settings), the ⇄ button at the top, and /servers in Discord.',
];

module.exports = { VERSION, NOTES };
