'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { requireGame } = require('../../robloxActions');
const { readPending, removePending, currentRank } = require('../../quizcentre');
const { COLORS, embed, profileUrl } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('quizpending')
    .setDescription('Quiz Centre: people who passed the quiz but whose automatic promotion failed')
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption((o) => o.setName('clear').setDescription('Remove everyone on the list who now has the rank')),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const { people, problems } = await readPending(ctx);

    // Check each person's rank right now, so people already ranked by hand show as done
    const waiting = [];
    const done = [];
    for (const person of people) {
      const rank = await currentRank(ctx.config.groupId, person.userId);
      const target = Number(person.targetRank) || 0;
      if (rank !== null && target > 0 && rank >= target) done.push(person);
      else waiting.push({ ...person, rank });
    }

    let cleared = 0;
    if (interaction.options.getBoolean('clear') && done.length) {
      const byGame = new Map();
      for (const person of done) {
        if (!byGame.has(person.universeId)) byGame.set(person.universeId, []);
        byGame.get(person.universeId).push(person.userId);
      }
      for (const [universeId, ids] of byGame) {
        try {
          await removePending(ctx, universeId, ids);
          cleared += ids.length;
        } catch (err) {
          problems.push({ universeId, error: `Couldn't clear: ${err.message}` });
        }
      }
    }

    const line = (p) => {
      const when = Number(p.at) ? ` · passed <t:${Number(p.at)}:R>` : '';
      const score = p.score !== undefined ? ` · ${p.score}/${p.total || 10}` : '';
      return `• [@${escapeMarkdown(String(p.name || p.userId))}](${profileUrl(p.userId)})${score}${when}`;
    };

    const reply = embed(
      waiting.length ? COLORS.warn : COLORS.ok,
      waiting.length ? `Waiting for promotion: ${waiting.length}` : 'Nobody is waiting for a promotion',
      waiting.length
        ? `${waiting.map(line).join('\n').slice(0, 3000)}\n\nRank them with /setrank. The game also retries automatically when they rejoin the Quiz Centre.`
        : 'Everyone who passed the quiz has been promoted.',
    );
    if (done.length) {
      reply.addFields({
        name: interaction.options.getBoolean('clear') ? `Already ranked (cleared ${cleared})` : `Already ranked: ${done.length}`,
        value: (done.map(line).join('\n').slice(0, 900) || '-') + (interaction.options.getBoolean('clear') ? '' : '\nUse /quizpending clear:True to remove them from the list.'),
      });
    }
    if (problems.length) {
      reply.addFields({ name: 'Problems', value: problems.map((p) => `❌ Game ${p.universeId}: ${p.error}`).join('\n').slice(0, 1000) });
    }
    await interaction.editReply({ embeds: [reply] });
  },
};
