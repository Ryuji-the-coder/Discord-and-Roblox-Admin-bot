'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { auditReason } = require('../../discordActions');
const { COLORS, embed, sendLog } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Discord: set how long members must wait between messages in this channel')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption((o) =>
      o.setName('seconds').setDescription('Seconds between messages (0 turns slowmode off, max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600),
    ),

  async execute(interaction, ctx) {
    const seconds = interaction.options.getInteger('seconds', true);
    const channel = interaction.channel;
    if (!channel || typeof channel.setRateLimitPerUser !== 'function') {
      return interaction.reply({ content: "Slowmode can't be set in this kind of channel.", flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply();
    await channel.setRateLimitPerUser(seconds, auditReason(interaction, 'Slowmode changed'));
    const text = seconds === 0 ? 'Slowmode is off in this channel.' : `Members can now send one message every ${seconds} second${seconds === 1 ? '' : 's'} here.`;
    await interaction.editReply({ embeds: [embed(COLORS.info, 'Slowmode updated', text)] });
    await sendLog(ctx, interaction, {
      action: 'Discord: slowmode changed',
      target: `<#${channel.id}>`,
      details: seconds === 0 ? 'Off' : `${seconds} seconds`,
    });
  },
};
