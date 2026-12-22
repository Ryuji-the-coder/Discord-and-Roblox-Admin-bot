'use strict';

/**
 * Staff plus (v25): the buttons and forms for kudos, suggestions, mentors, swaps, polls,
 * events, notices, knowledge checks, ticket ratings and exit feedback, plus their timers.
 */

const { MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const { UserError } = require('../errors');
const { RobloxError } = require('../roblox');
const { errorEmbed, embed, COLORS, hasAccess } = require('../util');
const C = require('./common');
const people = require('./people');
const shifts = require('./shifts');
const community = require('./community');
const mod = require('./mod');

const ADDONS = new Set(['staffcare', 'kudos', 'suggestions', 'mentors', 'shifttools', 'community', 'knowledge', 'modtools', 'directory']);

const isStaff = (interaction, config) => hasAccess(interaction, config.hostRoleIds && config.hostRoleIds.length ? config.hostRoleIds : [...config.rankingRoleIds, ...config.groupModRoleIds]);

/** Every staff plus button and form ("ao|<addon>|<action>|<id>"), in servers and in DMs. */
async function handleComponent(interaction, rootCtx) {
  const [, addon, action, id = ''] = String(interaction.customId).split('|');
  const { isOurServer, scopeCtx } = require('../servers');
  const inServer = Boolean(interaction.guildId);
  if (inServer && !isOurServer(rootCtx, interaction.guildId)) return;
  const ctx = inServer ? scopeCtx(rootCtx, interaction.guildId) : rootCtx;
  const config = ctx.config;
  const ephemeral = async (payload) => {
    const p = typeof payload === 'string' ? { embeds: [embed(COLORS.ok, 'Done', payload)] } : payload;
    if (interaction.deferred || interaction.replied) return interaction.editReply(p).catch(() => {});
    return interaction.reply({ ...p, flags: MessageFlags.Ephemeral }).catch(() => {});
  };
  const mustBeOn = (name, what) => {
    if (!C.on(ctx, name)) throw new UserError(`${what} ${what.endsWith('s') ? 'are' : 'is'} turned off right now.`);
  };
  try {
    // ----- suggestion box
    if (addon === 'suggestions' && action === 'up') {
      mustBeOn('suggestions', 'The suggestion box');
      const { suggestion, added } = mod.upvote(ctx, id, interaction.user.id);
      await interaction.update(mod.suggestionMessage(suggestion)).catch(() => {});
      return interaction.followUp({ content: added ? '👍 Upvoted.' : 'Upvote removed.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    // ----- mentors and onboarding (DM buttons)
    if (addon === 'mentors' && (action === 'rules' || action === 'met')) {
      // Only the new staff member the message was for can tick their own steps
      const owner = C.discordOf(rootCtx, id);
      if (owner && String(owner) !== String(interaction.user.id)) throw new UserError('This button is only for the person it was sent to.');
      const store = C.sp(ctx);
      const m = store.mentors[id] || (store.mentors[id] = { checks: {} });
      m.checks = m.checks || {};
      m.checks[action === 'rules' ? 'rules' : 'mentor'] = Date.now();
      store.save();
      const left = people.onboardingStatus(rootCtx, id).items.filter((i) => !i.ok);
      return ephemeral(action === 'rules' ? `Thanks for reading the rules! ${left.length ? `Still to do: ${left.map((i) => i.label.toLowerCase()).join(', ')}.` : "That's everything. 🎉"}` : `Lovely! ${left.length ? `Still to do: ${left.map((i) => i.label.toLowerCase()).join(', ')}.` : "That's everything. 🎉"}`);
    }

    // ----- swaps
    if (addon === 'shifttools' && action === 'take') {
      mustBeOn('shifttools', 'Shift tools');
      if (!isStaff(interaction, config)) throw new UserError('Only staff who can host or help can take a spot.');
      const link = C.mustLink(rootCtx, interaction.user.id);
      const [slotId, role, fromId] = id.split('.');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const plusStaff = require('../plus/staff');
      if (plusStaff.swapNeedsApproval(rootCtx)) { // a manager has to approve it first (v35)
        shifts.checkSwap(ctx, { slotId, role, fromId, taker: { id: link.robloxId, name: link.name } });
        await plusStaff.askSwapApproval(ctx, interaction.client, { slotId, role, fromId, taker: { id: link.robloxId, name: link.name }, takerDiscord: interaction.user.id });
        return ephemeral("Thanks! A manager needs to approve the swap. You'll get a DM when they decide.");
      }
      const r = shifts.takeSwap(ctx, { slotId, role, fromId, taker: { id: link.robloxId, name: link.name } });
      const unix = Math.floor(r.slot.at / 1000);
      await interaction.message.edit({ embeds: [embed(COLORS.ok, `🔁 Spot taken: ${shifts.ROLE_NAMES[r.role].toLowerCase()}`, `**${C.esc(link.name)}** took **${C.esc(r.from.name)}**'s spot for <t:${unix}:F>. Thank you!`)], components: [] }).catch(() => {});
      const fromDiscord = C.discordOf(rootCtx, r.from.id);
      await C.dm(interaction.client, fromDiscord, { embeds: [embed(COLORS.ok, 'Your spot was taken', `**${C.esc(link.name)}** is covering your ${shifts.ROLE_NAMES[r.role].toLowerCase()} spot on <t:${unix}:F>. Enjoy your time off!`)] });
      return ephemeral(`You're now the **${shifts.ROLE_NAMES[r.role].toLowerCase()}** for <t:${unix}:F>. You'll get a reminder before it starts.`);
    }

    // ----- polls, events and notices
    if (addon === 'community') {
      mustBeOn('community', 'Polls, events and notices');
      if (action === 'vote') {
        const [pollId, n] = id.split('.');
        const poll = C.sp(ctx).polls.find((p) => p.id === pollId);
        if (poll && poll.staffOnly && !isStaff(interaction, config)) throw new UserError('Only staff can vote in this poll.');
        const link = C.linkOf(rootCtx, interaction.user.id);
        const r = community.vote(ctx, pollId, Number(n), interaction.user.id, link ? link.robloxId : null);
        await interaction.update(community.pollMessage(r.poll)).catch(() => {});
        return interaction.followUp({ content: r.same ? 'You already picked that one.' : `${r.changed ? 'Vote changed to' : 'You voted for'} **${C.esc(r.poll.options[Number(n)])}**.`, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      if (action === 'rsvp') {
        const [eventId, choice] = id.split('.');
        const ev = community.rsvp(ctx, eventId, choice, interaction.user.id, interaction.member ? interaction.member.displayName : interaction.user.username);
        await interaction.update(community.eventMessage(ev)).catch(() => {});
        return interaction.followUp({ content: choice === 'no' ? "Thanks for letting us know." : `See you there! You'll get a DM an hour before.`, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      if (action === 'read') {
        const { notice, first } = community.markRead(ctx, id, interaction.user.id);
        await interaction.update(community.noticeMessage(notice)).catch(() => {});
        return interaction.followUp({ content: first ? '👍 Thanks for reading.' : 'You already marked this as read.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }

    // ----- knowledge checks
    if (addon === 'knowledge' && action === 'ans') {
      mustBeOn('knowledge', 'Knowledge checks');
      const [qid, n, stamp] = id.split('.');
      const r = community.answer(ctx, qid, Number(n), stamp, interaction.user.id);
      return ephemeral({ embeds: [embed(r.right ? COLORS.ok : COLORS.warn, r.right ? '✅ Correct!' : '❌ Not quite', `${r.right ? '' : `The answer is **${C.esc(r.correct)}**.`}${r.why ? `\n${C.esc(r.why)}` : ''}`.trim() || 'Nice one.')] });
    }

    // ----- ticket ratings and exit feedback (DM buttons)
    if (addon === 'modtools' && action === 'rate') {
      const [ticketId, stars] = id.split('.');
      const n = mod.rate(rootCtx, ticketId, stars, interaction.user.id);
      await interaction.update({ components: [] }).catch(() => {});
      return interaction.followUp({ content: `Thanks for rating us ${'★'.repeat(n)}!`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    if (addon === 'modtools' && action === 'exit') {
      const modal = new ModalBuilder().setCustomId(`ao|modtools|exitform|${id}`).setTitle('Your feedback');
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('text').setLabel('How was your time on the team?').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1500).setPlaceholder('What was good? What could be better? Why did you leave?')));
      return interaction.showModal(modal);
    }
    if (addon === 'modtools' && action === 'exitform') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await mod.saveExit(rootCtx, interaction.client, { robloxId: id, text: interaction.fields.getTextInputValue('text') });
      return ephemeral('Thank you. Your feedback has been passed on to management. 💙');
    }
  } catch (err) {
    const expected = err instanceof UserError || err instanceof RobloxError;
    const plain = expected ? null : require('../errors').plainDiscordError(err);
    if (plain) console.warn(`[add-on ${addon}] ${err.message}`);
    else if (!expected) console.error(`[add-on ${addon}]`, err);
    return ephemeral({ embeds: [errorEmbed(expected ? err.message : plain || 'Something went wrong. The details are in the bot window.')] });
  }
  return undefined;
}

/** Background jobs (started with the add-ons). */
function startStaffPlus(ctx, client, every) {
  const { ourServerIds, scopeCtx } = require('../servers');
  const each = async (fn) => {
    for (const id of ourServerIds(ctx)) await fn(scopeCtx(ctx, id));
  };
  every(60 * 60_000, 'staff roster', () => people.updateRoster(ctx, client));
  every(30 * 60_000, 'burnout guard', () => people.checkBurnout(ctx, client), false);
  every(15 * 60_000, 'anniversaries', () => people.checkAnniversaries(ctx, client), false);
  every(10 * 60_000, 'no-shows', () => shifts.checkNoShows(ctx, client), false);
  every(10 * 60_000, 'day-before reminders', () => shifts.remindDayBefore(ctx, client), false);
  every(60_000, 'polls', () => community.closeDuePolls(ctx, client), false);
  every(5 * 60_000, 'events', () => community.remindEvents(ctx, client), false);
  every(15 * 60_000, 'staff of the month', () => each((sctx) => community.startSotm(sctx, client)), false);
  every(5 * 60_000, 'knowledge checks', () => community.askQuestion(ctx, client), false);
  every(5 * 60_000, 'daily digest', () => mod.sendDigest(ctx, client), false);
  every(6 * 60 * 60_000, 'strike expiry', () => mod.expireStrikes(ctx, client));
}

module.exports = { ADDONS, handleComponent, startStaffPlus, isStaff, people, shifts, community, mod, C };
