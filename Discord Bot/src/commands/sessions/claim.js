'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { COLORS, embed, sendLog } = require('../../util');
const { SESSION_TYPES } = require('../../hosting');
const { ROLES, shortWhen, teamLine, REMINDER_MINUTES } = require('../../sessions');
const { store, linkedPerson, respondWithSlots, pickSlot } = require('./_shared');

module.exports = {
  access: 'host',
  data: new SlashCommandBuilder()
    .setName('claim')
    .setDescription('Claim a booked shift or training slot: host, co-host or helper')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('session').setDescription('Pick from the list. Type today, tomorrow, shift, training or a day to narrow it down').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('spot').setDescription('Which spot (default: Host)').addChoices(...Object.entries(ROLES).map(([value, name]) => ({ name, value })))),

  async autocomplete(interaction, ctx) {
    await respondWithSlots(interaction, store(ctx).upcoming());
  },

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const me = linkedPerson(ctx, interaction);
    const role = interaction.options.getString('spot') || 'host';
    if (role === 'host') require('../../features/staff').checkCanHost(ctx.rootCtx || ctx, me);
    const picked = pickSlot(store(ctx).upcoming(), interaction.options.getString('session', true), { empty: 'Nothing is booked yet. Ask a manager to book shifts and training.' });
    const slot = store(ctx).claim(picked.id, role, me);
    const label = SESSION_TYPES[slot.type].label;
    const t = Math.floor(slot.at / 1000);
    await interaction.editReply({ embeds: [embed(COLORS.ok, `${ROLES[role]} spot claimed`, `**${me.name}** is the ${ROLES[role].toLowerCase()} for the ${label.toLowerCase()} on <t:${t}:F> (<t:${t}:R>).\n${teamLine(slot)}\n⏰ You'll get a reminder ${REMINDER_MINUTES} minutes before it starts. Can't make it? Use \`/unclaim\`.`)] });
    await sendLog(ctx, interaction, { action: `Session: ${ROLES[role].toLowerCase()} spot claimed`, target: me.name, details: `${label}, ${shortWhen(slot.at)} · ${teamLine(slot)}`, color: COLORS.ok });
  },
};
