'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { requireGame } = require('../../robloxActions');
const { blacklistStore, syncBlacklist, describeResults } = require('../../quizcentre');
const { COLORS, embed, profileUrl } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('quizblacklisted')
    .setDescription('Quiz Centre: list everyone blacklisted from the Trainee quiz')
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption((o) => o.setName('resync').setDescription('Copy the list into every game again (use after adding a new game)')),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const list = blacklistStore(ctx).list();
    const lines = list.map((entry) => {
      const reason = entry.reason ? ` · ${escapeMarkdown(String(entry.reason)).slice(0, 80)}` : '';
      return `• [@${escapeMarkdown(String(entry.name))}](${profileUrl(entry.userId)}) · by ${escapeMarkdown(String(entry.by || 'unknown'))}${reason}`;
    });

    const reply = embed(
      COLORS.info,
      `Quiz blacklist: ${list.length}`,
      lines.length ? lines.join('\n').slice(0, 3500) : 'Nobody is blacklisted. Add someone with /quizblacklist.',
    );

    if (interaction.options.getBoolean('resync')) {
      requireGame(ctx);
      reply.addFields({ name: 'Resync', value: describeResults(await syncBlacklist(ctx)) });
    }
    await interaction.editReply({ embeds: [reply] });
  },
};
