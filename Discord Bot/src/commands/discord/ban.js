'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { checkTarget, finish, auditReason } = require('../../discordActions');
const { COLORS, NO_REASON } = require('../../util');
const { modName, serverName, sendDm } = require('../../notify');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Discord: ban a user from this server (they are told by DM, with your name)')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName('user').setDescription('Who to ban (you can paste a user ID if they already left)').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why').setMaxLength(300))
    .addIntegerOption((o) =>
      o
        .setName('delete_messages')
        .setDescription('Also delete their recent messages')
        .addChoices(
          { name: "Don't delete any", value: 0 },
          { name: 'Last hour', value: 3600 },
          { name: 'Last 24 hours', value: 86400 },
          { name: 'Last 7 days', value: 604800 },
        ),
    ),

  async execute(interaction, ctx) {
    const user = interaction.options.getUser('user', true);
    const member = interaction.options.getMember('user'); // null when they are not in the server
    const reason = interaction.options.getString('reason') || NO_REASON;
    const deleteMessageSeconds = interaction.options.getInteger('delete_messages') || 0;

    let problem = null;
    if (member) problem = checkTarget(interaction, member, 'ban');
    else if (user.id === interaction.user.id) problem = "You can't ban yourself.";
    else if (user.id === interaction.client.user.id) problem = "I can't ban myself.";
    if (problem) return interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    // Tell them first: once they are banned the bot can no longer message them.
    const delivered = await sendDm(member || user, {
      title: 'You have been banned',
      description: `**${modName(interaction)}** banned you from **${serverName(interaction)}**.`,
      fields: [{ name: 'Reason', value: reason }],
      color: COLORS.danger,
    });
    await interaction.guild.members.ban(user.id, { reason: auditReason(interaction, reason), deleteMessageSeconds });
    await finish(interaction, ctx, {
      action: 'Banned from the server',
      user,
      reason,
      details: delivered ? 'They were told by DM' : "Couldn't DM them (their DMs are closed, or they already left)",
      color: COLORS.danger,
    });
  },
};
