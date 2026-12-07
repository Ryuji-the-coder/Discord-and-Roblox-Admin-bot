'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { finish, auditReason } = require('../../discordActions');
const { UserError } = require('../../errors');
const { COLORS, NO_REASON } = require('../../util');

const UNKNOWN_BAN = 10026;

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Discord: lift a server ban')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption((o) => o.setName('user_id').setDescription("The banned user's Discord ID (a long number)").setRequired(true).setMaxLength(25))
    .addStringOption((o) => o.setName('reason').setDescription('Why').setMaxLength(300)),

  async execute(interaction, ctx) {
    const userId = interaction.options.getString('user_id', true).trim();
    const reason = interaction.options.getString('reason') || NO_REASON;
    if (!/^\d{15,22}$/.test(userId)) {
      return interaction.reply({ content: 'That is not a Discord user ID. It should be a long number, e.g. 123456789012345678.', flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply();
    let user;
    try {
      user = await interaction.guild.bans.remove(userId, auditReason(interaction, reason));
    } catch (err) {
      if (err.code === UNKNOWN_BAN) throw new UserError("That user isn't banned from this server.");
      throw err;
    }
    user = user || (await interaction.client.users.fetch(userId));
    await finish(interaction, ctx, { action: 'Server ban lifted', user, reason, color: COLORS.ok });
  },
};
