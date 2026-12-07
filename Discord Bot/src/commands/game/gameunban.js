'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record, requireGame } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { COLORS, NO_REASON, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('gameunban')
    .setDescription('Roblox game: lift a game ban so the player can join again')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const reason = interaction.options.getString('reason') || NO_REASON;
    const user = await findUser(ctx, interaction.options.getString('user', true));

    const current = await ctx.cloud.getRestriction(user.id);
    if (!current.banned) throw new UserError(`${robloxName(user)} isn't banned from the game.`);

    await ctx.cloud.setRestriction(user.id, { active: false });

    const result = embed(COLORS.ok, 'Game ban lifted', `${robloxName(user)}\nID ${user.id}\nThey can join the game again.`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag}` });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { scope: 'Roblox game', action: 'Unbanned from the game', reason, color: COLORS.ok });
  },
};
