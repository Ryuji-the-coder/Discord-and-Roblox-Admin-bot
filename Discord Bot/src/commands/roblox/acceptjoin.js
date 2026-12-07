'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record } = require('../../robloxActions');
const { COLORS, embed, robloxName } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('acceptjoin')
    .setDescription("Roblox group: accept a user's request to join the group")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const user = await findUser(ctx, interaction.options.getString('user', true));

    await ctx.roblox.acceptJoinRequest(user.id);

    const headshot = await ctx.roblox.getHeadshot(user.id).catch(() => null);
    const result = embed(COLORS.ok, 'Join request accepted', `${robloxName(user)}\nID ${user.id}\nThey are now in the group.`).setFooter({
      text: `By ${interaction.user.tag}`,
    });
    if (headshot) result.setThumbnail(headshot);
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { action: 'Join request accepted', color: COLORS.ok });
  },
};
