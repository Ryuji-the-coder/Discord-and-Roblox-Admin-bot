'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { checkTarget, finish, auditReason } = require('../../discordActions');
const { COLORS, NO_REASON } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('Discord: end a member\'s timeout early')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Whose timeout to end').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why').setMaxLength(300)),

  async execute(interaction, ctx) {
    const member = interaction.options.getMember('member');
    const reason = interaction.options.getString('reason') || NO_REASON;
    let problem = checkTarget(interaction, member, 'time out');
    if (!problem && !member.isCommunicationDisabled()) problem = "That member isn't timed out.";
    if (problem) return interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    await member.timeout(null, auditReason(interaction, reason));
    await finish(interaction, ctx, { action: 'Timeout ended', user: member.user, reason, color: COLORS.ok });
  },
};
