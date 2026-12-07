'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { UserError } = require('../../errors');
const { TYPES, buildModal } = require('../../addons/tickets');

module.exports = {
  access: 'everyone',
  addon: 'tickets',
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Open a private ticket with the staff team')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('type').setDescription('What is it about?').setRequired(true).addChoices(...Object.entries(TYPES).map(([value, t]) => ({ name: t.label, value })))),

  async execute(interaction, ctx) {
    const existing = ctx.tickets.openFor(interaction.user.id);
    if (existing) throw new UserError(`You already have an open ticket: <#${existing.channelId}>.`);
    await interaction.showModal(buildModal(interaction.options.getString('type', true)));
  },
};
