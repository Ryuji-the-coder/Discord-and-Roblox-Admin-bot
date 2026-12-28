'use strict';

/** v35: buttons, forms, Discord events and timers for the newest features. Each checks its own add-on. */

const { MessageFlags } = require('discord.js');
const { UserError } = require('../errors');
const { RobloxError } = require('../roblox');
const { errorEmbed, hasAccess } = require('../util');
const C = require('../staffplus/common');
const { ps } = require('./store');
const safety = require('./safety');
const staff = require('./staff');
const community = require('./community');
const support = require('./support');
const game = require('./game');

const ADDONS = new Set(['advent', 'gate', 'bugs', 'modmail', 'swaps']);

const isMod = (interaction, root) => hasAccess(interaction, [...(root.config.groupModRoleIds || []), ...(root.config.rankingRoleIds || [])]);
const isManager = (interaction, root) => hasAccess(interaction, [...(root.config.groupModRoleIds || []), ...(root.config.rankingRoleIds || [])]);

async function handleComponent(interaction, rootCtx) {
  const [, addon, action, id = ''] = String(interaction.customId).split('|');
  const { isOurServer, scopeCtx } = require('../servers');
  const ctx = interaction.guildId && isOurServer(rootCtx, interaction.guildId) ? scopeCtx(rootCtx, interaction.guildId) : rootCtx;
  const reply = (content) => (interaction.deferred || interaction.replied ? interaction.editReply({ content }) : interaction.reply({ content, flags: MessageFlags.Ephemeral })).catch(() => {});
  try {
    // ----- advent calendar
    if (addon === 'advent' && action === 'open') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const r = await community.openDoor(rootCtx, interaction.user.id);
      return reply(`🎄 **Door ${r.day}:** ${r.treat}!${r.points ? ` You got **${r.points} cafe points**${r.all ? ' (including the bonus for opening every door 🎉)' : ''}. They reach you next time you're in the cafe.` : ''}\nYou've opened ${r.opened} door${r.opened === 1 ? '' : 's'} so far.`);
    }

    // ----- new member check
    if (addon === 'gate') {
      if (!interaction.guildId || !interaction.member) return undefined;
      if (!ctx.addons.enabled('gate')) throw new UserError('The new member check is switched off.');
      const s = ctx.addons.settings('gate');
      if (s.roleId && interaction.member.roles && interaction.member.roles.cache.has(s.roleId)) throw new UserError("You've already passed. Welcome! 👋");
      if (action === 'start') return interaction.showModal(community.gateQuestion(ctx, interaction.member));
      if (action === 'answer') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await community.checkGateAnswer(ctx, interaction.member, interaction.fields.getTextInputValue('a'));
        return reply('✅ Thanks! You can now see the rest of the server. Welcome to the cafe! ☕');
      }
    }

    // ----- bug reports
    if (addon === 'bugs') {
      if (action === 'submit') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const f = (k) => { try { return interaction.fields.getTextInputValue(k); } catch { return ''; } };
        const file = support.pendingFiles.get(interaction.user.id) || '';
        support.pendingFiles.delete(interaction.user.id);
        const b = await support.submitBug(rootCtx, interaction.client, interaction.user, { what: f('what'), where: f('where'), steps: f('steps'), file });
        return reply(`🐞 Thanks! Bug #${b.id} was sent to the team.${rootCtx.addons.settings('bugs').dmFixed ? " We'll DM you when it's fixed." : ''}`);
      }
      if (action === 'fixed' || action === 'closed') {
        if (!interaction.guildId || !isMod(interaction, rootCtx)) throw new UserError('Only staff can update bug reports.');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const r = await support.decideBug(rootCtx, interaction.client, id, action, { by: interaction.user.username });
        return reply(`Bug #${r.bug.id} marked ${action}.${r.told ? ' The reporter was sent a DM.' : ''}`);
      }
    }

    // ----- modmail
    if (addon === 'modmail' && action === 'close') {
      if (!interaction.guildId || !isMod(interaction, rootCtx)) throw new UserError('Only staff can close modmail.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await support.closeModmail(rootCtx, interaction.client, id, interaction.user.username);
      return reply('Closed. They were told by DM.');
    }

    // ----- shift swap approval
    if (addon === 'swaps' && (action === 'ok' || action === 'no')) {
      if (!interaction.guildId || !isManager(interaction, rootCtx)) throw new UserError('Only managers can approve swaps.');
      const item = staff.getSwap(rootCtx, id);
      if (!item || item.status !== 'waiting') throw new UserError('That swap was already decided.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const shifts = require('../staffplus/shifts');
      if (action === 'ok') {
        const r = shifts.takeSwap(rootCtx, { slotId: item.slotId, role: item.role, fromId: item.fromId, taker: item.taker });
        item.status = 'approved';
        const unix = Math.floor(r.slot.at / 1000);
        await C.dm(interaction.client, item.takerDiscord, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle('🔁 Swap approved').setDescription(`You're now the **${shifts.ROLE_NAMES[r.role].toLowerCase()}** for <t:${unix}:F>.`)] });
        const fromDiscord = C.discordOf(rootCtx, r.from.id);
        await C.dm(interaction.client, fromDiscord, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.ok).setTitle('Your spot was taken').setDescription(`**${C.esc(item.taker.name)}** is covering your spot on <t:${unix}:F>.`)] });
      } else {
        item.status = 'denied';
        await C.dm(interaction.client, item.takerDiscord, { embeds: [new C.EmbedBuilder().setColor(C.COLORS.danger).setTitle('🔁 Swap not approved').setDescription('A manager said no to you taking that spot. The original person is still down for it.')] });
      }
      item.decidedBy = interaction.user.username;
      ps(rootCtx).save();
      await interaction.message.edit({ components: [], embeds: [new C.EmbedBuilder().setColor(action === 'ok' ? C.COLORS.ok : C.COLORS.danger).setTitle(`🔁 Swap ${item.status} by ${interaction.user.username}`).setDescription(`**${C.esc(item.taker.name)}** → ${item.role} spot`)] }).catch(() => {});
      return reply(`Swap ${item.status}.`);
    }
  } catch (err) {
    const expected = err instanceof UserError || err instanceof RobloxError;
    const plain = expected ? null : require('../errors').plainDiscordError(err);
    if (plain) console.warn(`[${addon}] ${err.message}`);
    else if (!expected) console.error(`[${addon}]`, err);
    const payload = { embeds: [errorEmbed(expected ? err.message : err.code === 50013 ? "The bot isn't allowed to do that. Move the bot's role higher in Server Settings > Roles." : plain || 'Something went wrong. The details are in the bot window.')], flags: MessageFlags.Ephemeral };
    return (interaction.deferred || interaction.replied ? interaction.editReply(payload) : interaction.reply(payload)).catch(() => {});
  }
  return undefined;
}

function installEvents(ctx, client) {
  if (!client || typeof client.on !== 'function') return;
  const { isOurServer, scopeCtx } = require('../servers');
  client.on('messageCreate', (message) => {
    if (!message.guildId) {
      support.onDirectMessage(ctx, client, message).catch((err) => console.warn('[modmail]', err.message));
      return;
    }
    if (!isOurServer(ctx, message.guildId)) return;
    staff.noteChat(ctx, message);
    support.onStaffReply(ctx, client, message).catch((err) => console.warn('[modmail]', err.message));
  });
  client.on('guildMemberAdd', (member) => {
    if (!isOurServer(ctx, member.guild.id)) return;
    const sctx = scopeCtx(ctx, member.guild.id);
    community.onGateJoin(sctx, member);
  });
}

/** Runs once when the bot starts (before Discord connects). */
function prepare(ctx) {
  safety.installCases(ctx);
  safety.installLinkHistory(ctx);
}

function startPlus(ctx, client, everyRaw, { runAction } = {}) {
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
  prepare(ctx);
  const starts = safety.recordStart(ctx);
  safety.recoverApprovals(ctx);
  installEvents(ctx, client);
  const act = runAction || require('../dashboard').runAction;
  every(30_000, 'scheduled restarts', () => game.runRestarts(ctx, client, act), false);
  every(30_000, 'scheduled staff-only mode', () => game.runLocks(ctx, client), false);
  every(5 * 60_000, 'inactive staff', () => staff.inactiveReport(ctx, client), false);
  every(5 * 60_000, 'promotion suggestions', () => staff.promotionSuggestions(ctx, client), false);
  every(10 * 60_000, 'advent calendar', () => community.updateAdventPanel(ctx, client));
  every(60 * 60_000, 'partners', () => community.runPartners(ctx, client));
  every(10 * 60_000, 'new member check', async () => { for (const s of servers()) await community.gateSweep(s, client, guildOf(s)); });
  every(30 * 60_000, 'ticket auto-close', async () => { for (const s of servers()) await support.autoCloseTickets(s, client); }, false);
  every(30 * 60_000, 'computer health', () => safety.checkComputer(ctx, client, { startsNow: null }));
  every(60 * 60_000, 'approvals', () => safety.expireApprovals(ctx), false);
  return { starts };
}

module.exports = { ADDONS, handleComponent, installEvents, startPlus, prepare, safety, staff, community, support, game, ps, C };
