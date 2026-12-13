'use strict';

/**
 * v48 access rules (owner switches on Staff accounts, both off to start):
 *
 *  - discordFollowsTicks: staff whose dashboard account is linked to their Discord account use
 *    their dashboard tick-boxes for the matching Discord commands (e.g. /announce needs
 *    "Announcements", /gamekick needs "Kick and warn in game"). Staff who aren't linked keep
 *    using their Discord roles, exactly as before. Commands that aren't listed below always use roles.
 *
 * (Making powerful accounts use two-step login is the "Dashboard security" add-on.)
 */

const path = require('node:path');
const { DATA_DIR } = require('../listStore');
const { readJson, writeJson } = require('../jsonFile');

/** Discord command -> the dashboard tick-box it needs (when the switch is on). */
const COMMAND_PERMS = {
  // ranks and the group
  promote: 'ranks', demote: 'ranks', setrank: 'ranks', temp: 'ranks',
  acceptjoin: 'joinrequests', declinejoin: 'joinrequests',
  groupkick: 'groupkick',
  groupban: 'groupban', grouptempban: 'groupban', groupunban: 'groupban',
  // the game
  gamekick: 'gamekick', gamewarn: 'gamekick',
  gameban: 'gameban', gameunban: 'gameban',
  gameshutdown: 'shutdown', gamelock: 'shutdown',
  addmoderator: 'moderators', removemoderator: 'moderators',
  quizblacklist: 'quiz', quizunblacklist: 'quiz',
  // records
  strike: 'strikes', clearstrikes: 'strikes', note: 'strikes', removenote: 'strikes',
  history: 'lists', strikes: 'lists', case: 'lists', whois: 'lists', groupbans: 'lists', gamebans: 'lists', grouplog: 'lists', modstats: 'lists', quizblacklisted: 'lists', quizpending: 'lists',
  // messages
  dm: 'dm',
  announce: 'announce', gameannounce: 'announce', groupshout: 'announce', notice: 'announce', poll: 'announce', event: 'announce', sticky: 'announce', rolepanel: 'announce', giveaway: 'announce', doublepoints: 'announce',
  // shifts and training
  host: 'host', claim: 'host', unclaim: 'host', concludeshift: 'host', concludetraining: 'host',
  // Discord
  lock: 'discordtools', unlock: 'discordtools', slowmode: 'discordtools', purge: 'discordtools', channelhours: 'discordtools', raid: 'discordtools',
  ban: 'discordmod', unban: 'discordmod', kick: 'discordmod', timeout: 'discordmod', untimeout: 'discordmod', warn: 'discordmod', clearwarnings: 'discordmod',
};

const DEFAULTS = { discordFollowsTicks: false };

class AccessRules {
  constructor(file = path.join(DATA_DIR, 'access-rules.json')) {
    this.file = file;
    this.data = { ...DEFAULTS, ...(readJson(file, {}) || {}) };
  }

  get() {
    return { discordFollowsTicks: this.data.discordFollowsTicks === true };
  }

  set(patch) {
    for (const k of Object.keys(DEFAULTS)) if (k in patch) this.data[k] = patch[k] === true;
    writeJson(this.file, this.data);
    return this.get();
  }
}

let shared = null;
/** The one AccessRules for this bot (the dashboard and the Discord commands share it). */
function rules(root) {
  if (root && root.accessRules) return root.accessRules;
  if (!shared) shared = new AccessRules();
  if (root) root.accessRules = shared;
  return shared;
}

/** The dashboard account linked to a Discord user: set on the account, or through the user's linked Roblox account. */
function accountForDiscord(root, discordId) {
  const users = root && root.dashUsers;
  if (!users || !discordId) return null;
  let acc = users.findByDiscord(discordId);
  if (!acc && root.links && typeof root.links.get === 'function') {
    const link = root.links.get(String(discordId));
    const robloxId = link && (link.robloxId || link.id);
    if (robloxId) acc = users.list().find((a) => !a.owner && a.roblox && String(a.roblox.id) === String(robloxId)) || null;
  }
  return acc;
}

/**
 * For a Discord command: true (allowed by their tick-boxes), false (not allowed), or null
 * (the switch is off, the command isn't listed, or they aren't linked: their roles decide).
 */
function discordAccess(root, commandName, discordUserId) {
  const r = rules(root).get();
  if (!r.discordFollowsTicks) return null;
  const perm = COMMAND_PERMS[commandName];
  if (!perm) return null;
  const acc = accountForDiscord(root, discordUserId);
  if (!acc) return null;
  if (acc.owner) return { allowed: true, perm, account: acc.name };
  if (!acc.enabled || acc.viewOnly) return { allowed: false, perm, account: acc.name, why: acc.viewOnly ? 'view only' : 'switched off' };
  return { allowed: (acc.perms || []).includes(perm), perm, account: acc.name };
}

module.exports = { AccessRules, COMMAND_PERMS, rules, accountForDiscord, discordAccess };
