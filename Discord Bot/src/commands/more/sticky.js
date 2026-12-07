'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { chat } = require('../../more');

module.exports = {
  access: 'groupmod',
  addon: 'sticky',
  data: new SlashCommandBuilder()
    .setName('sticky')
    .setDescription('Keep a message at the bottom of this channel')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('set').setDescription('Set the sticky message for this channel')
      .addStringOption((o) => o.setName('text').setDescription('The message (use \\n for a new line)').setRequired(true).setMaxLength(1500)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove this channel\'s sticky message')),

  async execute(interaction, ctx) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (interaction.options.getSubcommand() === 'set') {
      await chat.setSticky(ctx, interaction.channel, interaction.options.getString('text', true), interaction.user.tag);
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Sticky message set', 'It will move back to the bottom after people chat.')] });
    }
    await chat.removeSticky(ctx, interaction.channel);
    return interaction.editReply({ embeds: [embed(COLORS.ok, 'Sticky message removed', 'Done.')] });
  },
};
