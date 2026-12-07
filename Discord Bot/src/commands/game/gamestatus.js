'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed, unixTime } = require('../../util');

const n = (value) => (typeof value === 'number' ? value.toLocaleString('en-GB') : 'Unknown');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('gamestatus')
    .setDescription('Roblox game: how many people are playing right now, visits and favourites')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const universeId = ctx.config.universeId;
    if (!universeId) {
      throw new UserError('Add your experience\'s Universe ID after ROBLOX_UNIVERSE_ID= in settings.txt (START-HERE.md, Step 6A), then restart the bot. The API key is not needed for this command.');
    }
    const game = await ctx.roblox.getGame(universeId);
    if (!game) throw new UserError(`Roblox has no experience with Universe ID ${universeId}. Check ROBLOX_UNIVERSE_ID in settings.txt.`);

    const result = embed(COLORS.info, String(game.name || 'Your game').slice(0, 250)).addFields(
      { name: 'Playing now', value: n(game.playing), inline: true },
      { name: 'Visits', value: n(game.visits), inline: true },
      { name: 'Favourites', value: n(game.favoritedCount), inline: true },
      { name: 'Server size', value: `${n(game.maxPlayers)} players`, inline: true },
    );
    const updated = game.updated ? unixTime(game.updated) : null;
    if (updated) result.addFields({ name: 'Last updated', value: `<t:${updated}:R>`, inline: true });
    if (game.rootPlaceId) result.setURL(`https://www.roblox.com/games/${game.rootPlaceId}`);
    await interaction.editReply({ embeds: [result] });
  },
};
