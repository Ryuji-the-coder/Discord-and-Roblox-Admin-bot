'use strict';

/** v32: buttons, Discord events and timers for the newest features. Each checks its own add-on. */

const { MessageFlags } = require('discord.js');
const { UserError } = require('../errors');
const { RobloxError } = require('../roblox');
const { errorEmbed } = require('../util');
const C = require('../staffplus/common');
const guard = require('./guard');
const chat = require('./chat');
const reports = require('./reports');
const live = require('./live');
const appeals = require('./appeals');
const { ms } = require('./store');

const ADDONS = new Set(['rolepanel', 'privacy', 'appeals']);

async function handleComponent(interaction, rootCtx) {
  const [, addon, action, id = ''] = String(interaction.customId).split('|');
  const { isOurServer, scopeCtx } = require('../servers');
  const ctx = interaction.guildId && isOurServer(rootCtx, interaction.guildId) ? scopeCtx(rootCtx, interaction.guildId) : rootCtx;
  const reply = (content) => (interaction.deferred || interaction.replied ? interaction.followUp({ content, flags: MessageFlags.Ephemeral }) : interaction.reply({ content, flags: MessageFlags.Ephemeral })).catch(() => {});
  try {
    if (addon === 'rolepanel' && action === 'toggle') {
      if (!interaction.guildId || !isOurServer(rootCtx, interaction.guildId)) return undefined;
      const [panelId, roleId] = id.split('.');
      const added = await guard.togglePanelRole(ctx, panelId, roleId, interaction.member);
      const role = interaction.guild && interaction.guild.roles.cache.get(roleId);
      return reply(`${added ? '✅ You now have' : '➖ Removed'} **${role ? role.name : 'the role'}**.`);
    }
    if (addon === 'appeals') return await appeals.handle(interaction, ctx, action, id, reply);
    if (addon === 'privacy' && action === 'forget') {
      if (id !== interaction.user.id) throw new UserError('This button is only for the person who asked.');
      const removed = reports.forgetMe(rootCtx, interaction.user.id);
      await interaction.update({ components: [] }).catch(() => {});
      return reply(removed.length ? `Deleted: ${removed.join(', ')}.` : 'There was nothing optional to delete.');
    }
  } catch (err) {
    const expected = err instanceof UserError || err instanceof RobloxError;
    const plain = expected ? null : require('../errors').plainDiscordError(err);
    if (plain) console.warn(`[${addon}] ${err.message}`);
    else if (!expected) console.error(`[${addon}]`, err);
    const payload = { embeds: [errorEmbed(expected ? err.message : err.code === 50013 ? "The bot isn't allowed to give that role. Move the bot's role higher in Server Settings > Roles." : plain || 'Something went wrong. The details are in the bot window.')], flags: MessageFlags.Ephemeral };
    return (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload)).catch(() => {});
  }
  return undefined;
}

function installEvents(ctx, client) {
  if (!client || typeof client.on !== 'function') return;
  const { isOurServer, scopeCtx } = require('../servers');
  const scoped = (guildId) => (guildId && isOurServer(ctx, guildId) ? scopeCtx(ctx, guildId) : null);
  client.on('messageCreate', (message) => {
    const sctx = scoped(message.guildId);
    if (!sctx) return;
    chat.bumpSticky(sctx, message);
    if (message.author && message.author.bot) return;
    chat.checkSpam(sctx, client, message).then((spam) => {
      if (spam) return;
      chat.addXp(sctx, client, message).catch((err) => console.warn('[chat levels]', err.message));
      chat.answerFaq(sctx, message).catch(() => {});
    }).catch((err) => console.warn('[spam guard]', err.message));
  });
  client.on('messageReactionAdd', (reaction) => {
    const sctx = scoped(reaction.message && reaction.message.guildId);
    if (sctx) chat.onReaction(sctx, client, reaction).catch((err) => console.warn('[starboard]', err.message));
  });
  chat.installLogEvents(ctx, client, scoped);
}

function startMore(ctx, client, everyRaw) {
  const { ourServerIds, scopeCtx } = require('../servers');
  const servers = () => ourServerIds(ctx).map((id) => scopeCtx(ctx, id));
  const guildOf = (sctx) => (client && client.guilds ? client.guilds.cache.get(String(sctx.guildId || sctx.config.serverId)) : null);
  const lastWarn = {};
  const every = (msTime, name, fn, first) => everyRaw(msTime, name, async () => {
    try {
      await fn();
    } catch (err) {
      if (Date.now() - (lastWarn[name] || 0) > 3600_000) {
        lastWarn[name] = Date.now();
        console.warn(`[${name}] ${err.message}`);
      }
    }
  }, first);
  guard.installPanicGuard(ctx);
  installEvents(ctx, client);
  every(60_000, 'temporary ranks', () => guard.endTempRanks(ctx, client), false);
  every(60_000, 'temporary roles', () => guard.endTempRoles(ctx, client), false);
  every(3 * 60_000, 'group wall guard', () => guard.checkWall(ctx, client));
  every(30_000, 'reminders', () => chat.sendReminders(ctx, client), false);
  every(60_000, 'channel hours', () => chat.applyHours(ctx, client));
  every(5 * 60_000, 'question of the day', async () => { for (const s of servers()) await chat.postQotd(s, client); }, false);
  every(5 * 60_000, 'weekly report', () => reports.weeklyReport(ctx, client), false);
  every(15 * 60_000, 'ticket reminders', () => reports.nudgeTickets(ctx, client), false);
  every(5 * 60_000, 'shifts board', async () => { for (const s of servers()) await reports.updateBoard(s, client); });
  every(10 * 60_000, 'stat channels', async () => { for (const s of servers()) await reports.updateStatChannels(s, client, guildOf(s)); });
  every(60_000, 'points boosts', () => reports.syncBoost(ctx, client));
  every(60_000, 'live cafe board', () => live.updateLive(ctx, client), false);
  every(5 * 60_000, 'ban appeals panel', () => appeals.ensurePanel(ctx, client));
}

module.exports = { ADDONS, handleComponent, installEvents, startMore, guard, chat, reports, live, appeals, ms, C };
