'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, assertManageable, record, requireGame } = require('../../robloxActions');
const { COLORS, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('gamekick')
    .setDescription('Roblox game: kick a player out of the game right now (they can rejoin)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (the player sees this, and it goes in the log)').setMaxLength(200)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const reason = interaction.options.getString('reason') || '';
    const target = await loadTarget(ctx, interaction.options.getString('user', true));
    assertManageable(ctx, target);
    const { user } = target;

    await ctx.cloud.publish({ action: 'kick', userId: Number(user.id), text: reason });

    const result = embed(
      COLORS.warn,
      'Kick sent to the game',
      `${robloxName(user)}\nID ${user.id}\nIf they are in the game right now, they are removed within a few seconds. If they are not playing, nothing happens.`,
    ).setFooter({ text: `By ${interaction.user.tag} · needs the GameModeration script in the game` });
    if (reason) result.addFields({ name: 'Reason (shown to the player)', value: safeText(reason, 200) });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { scope: 'Roblox game', action: 'Kicked from the game', reason: reason || undefined, color: COLORS.warn });
  },
};
