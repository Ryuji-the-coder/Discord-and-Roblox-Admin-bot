'use strict';

/** v31 add-ons: buttons, Discord events and timers. Every feature checks its own add-on switch. */

const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { UserError } = require('../errors');
const { RobloxError } = require('../roblox');
const { errorEmbed, hasAccess } = require('../util');
const C = require('../staffplus/common');
const community = require('./community');
const safety = require('./safety');
const owner = require('./owner');
const { xs } = require('./store');

const ADDONS = new Set(['giveaways', 'reviews']);
const isMod = (interaction, config) => hasAccess(interaction, [...config.groupModRoleIds, ...config.rankingRoleIds]) || Boolean(interaction.memberPermissions && interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages));

async function handleComponent(interaction, rootCtx) {
  const [, addon, action, id = ''] = String(interaction.customId).split('|');
  const { isOurServer, scopeCtx } = require('../servers');
  if (!interaction.guildId || !isOurServer(rootCtx, interaction.guildId)) return undefined;
  const ctx = scopeCtx(rootCtx, interaction.guildId);
  const ephemeral = (content) => (interaction.deferred || interaction.replied ? interaction.followUp({ content, flags: MessageFlags.Ephemeral }) : interaction.reply({ content, flags: MessageFlags.Ephemeral })).catch(() => {});
  try {
    if (addon === 'giveaways' && action === 'enter') {
      if (!ctx.addons.enabled('giveaways')) throw new UserError('Giveaways are turned off right now.');
      const { giveaway, entered } = await community.enterGiveaway(ctx, id, interaction.member);
      await interaction.update(community.giveawayMessage(giveaway)).catch(() => {});
      return ephemeral(entered ? "🎉 You're in! Good luck. (Press Enter again to leave.)" : "You've left the giveaway.");
    }
    if (addon === 'reviews' && action === 'remove') {
      if (!isMod(interaction, ctx.config)) throw new UserError('Only mods can remove reviews.');
      const r = xs(ctx).reviews.find((x) => x.id === id);
      if (!r) throw new UserError('That review no longer exists.');
      r.removed = true;
      r.removedBy = interaction.user.tag;
      xs(ctx).save();
      await interaction.message.delete().catch(() => {});
      return ephemeral(`Review #${r.n} removed.`);
    }
  } catch (err) {
    const expected = err instanceof UserError || err instanceof RobloxError;
    const plain = expected ? null : require('../errors').plainDiscordError(err);
    if (plain) console.warn(`[add-on ${addon}] ${err.message}`);
    else if (!expected) console.error(`[add-on ${addon}]`, err);
    const payload = { embeds: [errorEmbed(expected ? err.message : plain || 'Something went wrong. The details are in the bot window.')], flags: MessageFlags.Ephemeral };
    return (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload)).catch(() => {});
  }
  return undefined;
}

/** Discord events (messages, joins, leaves, boosts, invites). */
function installEvents(ctx, client) {
  if (!client || typeof client.on !== 'function') return;
  const { isOurServer, scopeCtx } = require('../servers');
  const scoped = (guildId) => (isOurServer(ctx, guildId) ? scopeCtx(ctx, guildId) : null);
  client.on('messageCreate', (message) => {
    const sctx = message.guildId && scoped(message.guildId);
    if (sctx) safety.onMessage(sctx, client, message).catch((err) => console.warn('[scam link blocker]', err.message));
  });
  client.on('guildMemberAdd', (member) => {
    const sctx = scoped(member.guild.id);
    if (!sctx) return;
    safety.onJoinRaid(sctx, client, member).catch((err) => console.warn('[raid protection]', err.message));
    community.onJoinInvite(sctx, client, member).catch((err) => console.warn('[invite tracker]', err.message));
  });
  client.on('guildMemberRemove', (member) => {
    const sctx = scoped(member.guild.id);
    if (sctx) community.onLeaveInvite(sctx, member);
  });
  client.on('guildMemberUpdate', (before, after) => {
    const sctx = scoped(after.guild.id);
    if (sctx) community.onMemberUpdate(sctx, client, before, after).catch((err) => console.warn('[booster perks]', err.message));
  });
  const recache = (invite) => {
    const sctx = invite.guild && scoped(invite.guild.id);
    if (sctx && sctx.addons.enabled('invites')) community.cacheInvites(sctx, invite.guild).catch(() => {});
  };
  client.on('inviteCreate', recache);
  client.on('inviteDelete', recache);
}

/** Timers. */
function startExtras(ctx, client, everyRaw) {
  const { ourServerIds, scopeCtx } = require('../servers');
  // The same problem (e.g. no permission to read the audit log) is printed at most once an hour
  const lastWarn = {};
  const every = (ms, name, fn, first) => everyRaw(ms, name, async () => {
    try {
      await fn();
    } catch (err) {
      if (Date.now() - (lastWarn[name] || 0) > 3600_000) {
        lastWarn[name] = Date.now();
        console.warn(`[${name}] ${err.message}`);
      }
    }
  }, first);
  const servers = () => ourServerIds(ctx).map((id) => scopeCtx(ctx, id));
  const guildOf = (sctx) => (client && client.guilds ? client.guilds.cache.get(String(sctx.guildId || sctx.config.serverId)) : null);
  installEvents(ctx, client);
  // When the bot starts: remember the invite links so the first join can be worked out
  setTimeout(() => {
    for (const s of servers()) if (s.addons.enabled('invites')) community.cacheInvites(s, guildOf(s)).catch(() => {});
    for (const s of servers()) if (s.addons.enabled('boosters')) community.syncBoosters(s, client, guildOf(s)).catch(() => {});
  }, 5000);
  every(10 * 60_000, 'player count', async () => { for (const s of servers()) await community.updatePlayerCount(s, client); });
  every(5 * 60_000, 'game updates', () => (servers().some((s) => s.addons.enabled('gameupdates')) ? community.checkGameUpdates(ctx, client, servers()) : null));
  every(30_000, 'giveaways', () => community.endDueGiveaways(ctx, client), false);
  every(5 * 60_000, 'birthdays', async () => { for (const s of servers()) await community.postBirthdays(s, client); }, false);
  every(60 * 60_000, 'milestones', async () => { for (const s of servers()) await community.checkMilestones(s, client, guildOf(s)); });
  every(60 * 60_000, 'booster perks', async () => { for (const s of servers()) await community.syncBoosters(s, client, guildOf(s)); }, false);
  every(60_000, 'raid lockdowns', () => safety.endDueLockdowns(ctx, client), false);
  every(5 * 60_000, 'rank watch', () => safety.checkRankWatch(ctx, client));
  every(5 * 60_000, 'staff needed', () => safety.checkStaffNeeded(ctx, client), false);
  every(60 * 60_000, 'sales', () => owner.updateSales(ctx));
  every(15 * 60_000, 'daily sales post', () => owner.postDailySales(ctx, client), false);
}

module.exports = { ADDONS, handleComponent, installEvents, startExtras, community, safety, owner };
