'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { changeRank } = require('../../robloxActions');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('demote')
    .setDescription('Roblox group: move a member down one rank')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    await changeRank(interaction, ctx, { mode: 'demote' });
  },
};
