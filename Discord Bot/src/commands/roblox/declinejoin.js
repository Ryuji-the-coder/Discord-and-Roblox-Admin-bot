'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record } = require('../../robloxActions');
const { COLORS, NO_REASON, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('declinejoin')
    .setDescription("Roblox group: decline a user's request to join the group")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason') || NO_REASON;
    const user = await findUser(ctx, interaction.options.getString('user', true));

    await ctx.roblox.declineJoinRequest(user.id);

    const result = embed(COLORS.warn, 'Join request declined', `${robloxName(user)}\nID ${user.id}`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag}` });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { action: 'Join request declined', reason, color: COLORS.warn });
  },
};
