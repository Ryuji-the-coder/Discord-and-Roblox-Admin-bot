'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, assertManageable, record, requireGame } = require('../../robloxActions');
const { COLORS, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('gamewarn')
    .setDescription('Roblox game: show a warning from the moderators on a player\'s screen')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('message').setDescription('The warning the player will read').setRequired(true).setMaxLength(200)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const message = interaction.options.getString('message', true);
    const target = await loadTarget(ctx, interaction.options.getString('user', true));
    assertManageable(ctx, target);
    const { user } = target;

    await ctx.cloud.publish({ action: 'warn', userId: Number(user.id), text: message });

    const result = embed(
      COLORS.warn,
      'Warning sent to the game',
      `${robloxName(user)}\nID ${user.id}\nIf they are in the game right now, the warning pops up on their screen. If they are not playing, nothing happens.`,
    )
      .addFields({ name: 'Warning', value: safeText(message, 200) })
      .setFooter({ text: `By ${interaction.user.tag} · needs the GameModeration script in the game` });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { scope: 'Roblox game', action: 'Warned in the game', reason: message, color: COLORS.warn });
  },
};
