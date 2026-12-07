'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { finish } = require('../../discordActions');
const { COLORS } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('clearwarnings')
    .setDescription("Discord: delete all of a member's saved warnings")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Whose warnings to delete').setRequired(true)),

  async execute(interaction, ctx) {
    const user = interaction.options.getUser('member', true);
    const removed = ctx.warnings.clear(user.id);
    if (!removed) return interaction.reply({ content: `${user.tag} has no warnings to clear.`, flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    await finish(interaction, ctx, {
      action: 'Warnings cleared',
      user,
      details: `${removed} warning${removed === 1 ? '' : 's'} removed`,
      color: COLORS.ok,
    });
  },
};
