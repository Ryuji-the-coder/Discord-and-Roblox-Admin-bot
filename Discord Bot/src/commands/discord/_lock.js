'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { auditReason } = require('../../discordActions');
const { COLORS, NO_REASON, embed, safeText, sendLog } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription('Discord: stop @everyone from sending messages in this channel')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption((o) => o.setName('reason').setDescription('Why (shown in the channel)').setMaxLength(300)),

  async execute(interaction, ctx) {
    const reason = interaction.options.getString('reason') || NO_REASON;
    const channel = interaction.channel;
    if (!channel || !channel.permissionOverwrites) {
      return interaction.reply({ content: "This kind of channel can't be locked (threads take their settings from the parent channel).", flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply();
    await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false }, { reason: auditReason(interaction, reason) });
    await interaction.editReply({
      embeds: [embed(COLORS.warn, '🔒 Channel locked', `Members can't send messages here until a moderator runs /channel unlock.\n**Reason:** ${safeText(reason, 300)}`)],
    });
    await sendLog(ctx, interaction, { action: 'Discord: channel locked', target: `<#${channel.id}>`, reason, color: COLORS.warn });
  },
};
