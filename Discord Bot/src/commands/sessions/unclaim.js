'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { COLORS, embed, sendLog } = require('../../util');
const { SESSION_TYPES } = require('../../hosting');
const { ROLES, shortWhen, teamLine } = require('../../sessions');
const { store, linkedPerson, respondWithSlots, pickSlot } = require('./_shared');

module.exports = {
  access: 'host',
  data: new SlashCommandBuilder()
    .setName('unclaim')
    .setDescription('Give up a spot you claimed on a booked shift or training')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('session').setDescription('Pick one of the slots you claimed').setRequired(true).setAutocomplete(true)),

  /** Only the slots this person has claimed. */
  async autocomplete(interaction, ctx) {
    const link = ctx.links ? ctx.links.get(interaction.user.id) : null;
    const s = store(ctx);
    const mine = link && link.robloxId ? s.upcoming().filter((slot) => s.roleOf(slot, { id: link.robloxId, name: link.name })) : [];
    await respondWithSlots(interaction, mine, { empty: link ? "You haven't claimed any booked sessions." : 'Link your Roblox account first with /verify.' });
  },

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const me = linkedPerson(ctx, interaction);
    const s = store(ctx);
    const all = s.upcoming();
    const typed = interaction.options.getString('session', true);
    const mine = all.filter((x) => s.roleOf(x, me));
    // Picked from the list: that slot (unclaim explains if it isn't theirs). Typed: search their own.
    const picked = all.find((x) => x.id === typed) || pickSlot(mine, typed, { empty: "You haven't claimed any booked sessions.", command: '/unclaim' });
    const { slot, role } = s.unclaim(picked.id, me);
    const label = SESSION_TYPES[slot.type].label;
    await interaction.editReply({ embeds: [embed(COLORS.warn, `${ROLES[role]} spot given up`, `**${me.name}** is no longer the ${ROLES[role].toLowerCase()} for the ${label.toLowerCase()} on <t:${Math.floor(slot.at / 1000)}:F>.${role === 'host' ? '\nThe host spot is open: someone can claim it with `/claim`.' : ''}\n${teamLine(slot)}`)] });
    await sendLog(ctx, interaction, { action: `Session: ${ROLES[role].toLowerCase()} spot unclaimed`, target: me.name, details: `${label}, ${shortWhen(slot.at)} · ${teamLine(slot)}`, color: COLORS.warn });
  },
};
