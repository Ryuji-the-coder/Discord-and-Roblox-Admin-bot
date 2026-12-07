'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, requireGame } = require('../../robloxActions');
const { getPoints, DATA_STORE } = require('../../rankclaims');
const { COLORS, embed, robloxName } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('points')
    .setDescription('Roblox game: how many cafe points a player has, and any rank claim in progress')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const user = await findUser(ctx, interaction.options.getString('user', true));
    const universeId = ctx.config.universeId;
    const points = await getPoints(ctx, universeId, user.id);

    let claimText = 'None';
    try {
      const raw = await ctx.cloud.getDataStoreText(universeId, DATA_STORE, String(user.id));
      const claim = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (claim && claim.status === 'pending') claimText = `Waiting: rank ${claim.rank} for ${claim.cost} points`;
      else if (claim && claim.status === 'done') claimText = `Done: now ${claim.roleName || `rank ${claim.rank}`} (they'll be told when they next join)`;
      else if (claim && claim.status === 'failed') claimText = `Refused: ${claim.reason || 'unknown reason'} (points refunded when they next join)`;
    } catch (err) {
      if (err.status !== 404) claimText = "Couldn't check";
    }

    const result = embed(COLORS.info, 'Cafe points', robloxName(user)).addFields(
      { name: 'Points', value: points === null ? '0 (none saved yet)' : String(points), inline: true },
      { name: 'Rank claim', value: claimText, inline: false },
    );
    result.setFooter({ text: `From game ${universeId} · points update when they leave or every minute` });
    await interaction.editReply({ embeds: [result] });
  },
};
