'use strict';

/**
 * v50: the "Two-person approval" add-on can also cover Discord commands. With "Discord commands
 * need approval too" on, /groupban, /grouptempban, /gameban, /groupkick and /setrank (to a high
 * enough rank) don't run straight away: they wait on the Approvals page for a second person with
 * the same permission. The bot says "A manager needs to approve this" in Discord (never mentions
 * the dashboard). Approving runs the same action as the dashboard would.
 */

const { MessageFlags } = require('discord.js');
const S = require('./safety');

/** The dashboard action that matches each command, and how to read its options. */
const MAP = {
  groupban: (o) => ({ action: 'groupban', user: o.getString('user'), reason: o.getString('reason') || '' }),
  grouptempban: (o) => ({ action: 'grouptempban', user: o.getString('user'), tempHours: o.getInteger('duration'), reason: o.getString('reason') || '' }),
  gameban: (o) => ({ action: 'gameban', user: o.getString('user'), hours: o.getInteger('duration'), reason: o.getString('reason') || '', message: o.getString('message') || '', banAlts: o.getBoolean('ban_alts') !== false }),
  groupkick: (o) => ({ action: 'groupkick', user: o.getString('user'), reason: o.getString('reason') || '' }),
  setrank: (o) => ({ action: 'setrank', user: o.getString('user'), rankQuery: o.getString('rank'), reason: o.getString('reason') || '' }),
};
const PERM = { groupban: 'groupban', grouptempban: 'groupban', gameban: 'gameban', groupkick: 'groupkick', setrank: 'ranks' };
const WHAT = { groupban: 'Group ban', grouptempban: 'Temporary group ban', gameban: 'Game ban', groupkick: 'Group kick', setrank: 'Rank change' };

/**
 * Returns true if the command was turned into an approval request (and answered), false to run it now.
 */
async function maybeWait(command, interaction, ctx) {
  const name = command && command.data && command.data.name;
  const root = ctx && (ctx.rootCtx || ctx);
  if (!MAP[name] || !root || !root.addons || !root.addons.enabled('twoperson')) return false;
  const s = root.addons.settings('twoperson') || {};
  if (!s.discordToo) return false;
  const ownerId = typeof root.ownerDiscordId === 'function' ? root.ownerDiscordId() : null;
  // Who is asking: their staff account if they're linked, otherwise their Discord name
  let account = null;
  try { account = require('../features/accessRules').accountForDiscord(root, interaction.user.id); } catch { account = null; }
  const asking = account ? { ...account } : { name: `${interaction.user.tag || interaction.user.username} (Discord)`, perms: [] };
  asking.owner = Boolean(ownerId && String(ownerId) === String(interaction.user.id)) || Boolean(account && account.owner);
  const body = MAP[name](interaction.options);
  let rankOf = null;
  if (name === 'setrank') {
    if (!(Number(s.minRank) > 0)) return false;
    const roles = await root.roblox.getRoles().catch(() => []);
    const { findRole } = require('../ranks');
    const role = findRole(roles, body.rankQuery);
    if (!role) return false; // let the command explain
    rankOf = role.rank;
    body.roleId = String(role.id);
    delete body.rankQuery;
  }
  if (!S.needsSecond(root, asking, body, rankOf)) return false;
  const summary = `${WHAT[name]}: ${body.user}${body.reason ? ` · Reason: ${body.reason}` : ''} (asked in Discord)`.slice(0, 200);
  const item = S.requestApproval(root, asking, body, summary, PERM[name]);
  // v50.1: so they can be told when it's approved or turned down
  item.askerDiscordId = String(interaction.user.id);
  require('./store').ps(root).save();
  await interaction.reply({ content: `⏳ A second person needs to approve this first: **${summary.replace(/ \(asked in Discord\)$/, '')}**. They've been told, and you'll get a message when it's decided. It runs out in 24 hours if nobody approves it.`, flags: MessageFlags.Ephemeral }).catch(() => {});
  return true;
}

module.exports = { maybeWait, MAP, PERM };
