'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const appeals = require('../../more/appeals');

module.exports = {
  access: 'everyone',
  addon: 'appeals',
  data: new SlashCommandBuilder()
    .setName('appeal')
    .setDescription('Appeal a ban')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('ban').setDescription('Which ban?').setRequired(true).addChoices(
      { name: 'Game ban', value: 'game' },
      { name: 'Group ban', value: 'group' },
      { name: 'Discord server ban', value: 'discord' },
    )),

  async execute(interaction, ctx) {
    const type = interaction.options.getString('ban', true);
    await appeals.canAppeal(ctx, interaction.client, interaction.user, type);
    return interaction.showModal(appeals.modalFor(type));
  },
};
