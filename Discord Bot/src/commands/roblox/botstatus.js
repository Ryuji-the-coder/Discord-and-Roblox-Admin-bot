'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { COLORS, embed, profileUrl } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('botstatus')
    .setDescription('Check the bot is still logged in to Roblox and what rank it has')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const started = Date.now();
    const self = await ctx.roblox.getSelf({ fresh: true }); // throws a clear message if the cookie has expired
    const took = Date.now() - started;
    const standing = await ctx.roblox.getBotStanding({ fresh: true });
    const guarded = ctx.config.protectedRanks;

    const result = embed(COLORS.ok, 'Roblox login is working').addFields(
      { name: 'Bot account', value: `[@${escapeMarkdown(String(self.name))}](${profileUrl(self.id)}) (ID ${self.id})`, inline: true },
      { name: 'Group rank', value: `${escapeMarkdown(String(standing.roleName))} (rank ${standing.rank})`, inline: true },
      { name: 'Can manage', value: `Members below rank ${standing.rank}`, inline: true },
      { name: 'Protected ranks', value: guarded.length ? guarded.join(', ') : 'None set', inline: true },
      { name: 'Roblox response time', value: `${took} ms`, inline: true },
    );
    await interaction.editReply({ embeds: [result] });
  },
};
