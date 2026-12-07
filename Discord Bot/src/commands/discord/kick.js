'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { checkTarget, finish, auditReason } = require('../../discordActions');
const { COLORS, NO_REASON } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Discord: kick a member from this server')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption((o) => o.setName('member').setDescription('Who to kick').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why').setMaxLength(300)),

  async execute(interaction, ctx) {
    const member = interaction.options.getMember('member');
    const reason = interaction.options.getString('reason') || NO_REASON;
    const problem = checkTarget(interaction, member, 'kick');
    if (problem) return interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    await member.kick(auditReason(interaction, reason));
    await finish(interaction, ctx, { action: 'Kicked from the server', user: member.user, reason, color: COLORS.warn });
  },
};
