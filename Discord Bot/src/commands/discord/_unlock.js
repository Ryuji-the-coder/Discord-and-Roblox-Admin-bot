'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { auditReason } = require('../../discordActions');
const { COLORS, embed, sendLog } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Discord: let @everyone send messages in this channel again')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

  async execute(interaction, ctx) {
    const channel = interaction.channel;
    if (!channel || !channel.permissionOverwrites) {
      return interaction.reply({ content: "This kind of channel can't be locked or unlocked.", flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply();
    // null removes the block and goes back to the channel's normal setting.
    await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: null }, { reason: auditReason(interaction, 'Channel unlocked') });
    await interaction.editReply({ embeds: [embed(COLORS.ok, '🔓 Channel unlocked', 'Members can send messages here again.')] });
    await sendLog(ctx, interaction, { action: 'Discord: channel unlocked', target: `<#${channel.id}>`, color: COLORS.ok });
  },
};
