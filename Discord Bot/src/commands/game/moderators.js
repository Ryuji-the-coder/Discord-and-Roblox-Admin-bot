'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { requireGame } = require('../../robloxActions');
const { syncModerators, describeSync } = require('../../moderators');
const { COLORS, embed, profileUrl } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('moderators')
    .setDescription('Roblox games: list the in-game moderators, and which games get the list')
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption((o) => o.setName('resync').setDescription('Copy the list into every game again (use after adding a new game)')),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const list = ctx.moderators.list();
    const lines = list.map((m) => `• [@${escapeMarkdown(String(m.name))}](${profileUrl(m.userId)}) · added by ${escapeMarkdown(String(m.addedBy || 'unknown'))}`);
    const result = embed(COLORS.info, `In-game moderators: ${list.length}`, lines.length ? lines.join('\n').slice(0, 3500) : 'Nobody yet. Add one with /addmoderator.');

    if (interaction.options.getBoolean('resync')) {
      requireGame(ctx);
      result.addFields({ name: 'Resync', value: describeSync(await syncModerators(ctx)) });
    } else {
      const games = ctx.config.gameUniverseIds || [];
      result.addFields({ name: 'Games', value: games.length ? games.map((id) => `Universe ${id}`).join(', ') : 'None set up' });
    }
    await interaction.editReply({ embeds: [result] });
  },
};
