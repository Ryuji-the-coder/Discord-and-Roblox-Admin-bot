'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { COLORS, embed } = require('../../util');

const PERIODS = [
  { name: 'Last 7 days', value: 7 },
  { name: 'Last 30 days', value: 30 },
  { name: 'Last 90 days', value: 90 },
  { name: 'All time', value: 0 },
];

/** Adds up the actions each moderator did through the bot. */
function tally(ctx, since) {
  const byMod = new Map();
  const add = (entry, kind) => {
    if (!entry || !entry.moderatorId || entry.at < since) return; // skip automatic entries
    const mod = byMod.get(entry.moderatorId) || { tag: entry.moderatorTag || 'unknown', total: 0, kinds: new Map() };
    mod.total += 1;
    mod.kinds.set(kind, (mod.kinds.get(kind) || 0) + 1);
    byMod.set(entry.moderatorId, mod);
  };
  for (const list of Object.values(ctx.history.data)) for (const entry of list) add(entry, entry.action);
  for (const list of Object.values(ctx.warnings.data)) for (const entry of list) add(entry, 'Discord warning');
  return [...byMod.entries()].sort((a, b) => b[1].total - a[1].total);
}

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('modstats')
    .setDescription('How many actions each moderator has done through the bot')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('period').setDescription('Time period (default: last 30 days)').addChoices(...PERIODS))
    .addUserOption((o) => o.setName('moderator').setDescription('Only show this moderator, with a breakdown')),

  async execute(interaction, ctx) {
    const days = interaction.options.getInteger('period') ?? 30;
    const only = interaction.options.getUser('moderator');
    const since = days ? Date.now() - days * 86_400_000 : 0;
    const label = (PERIODS.find((p) => p.value === days) || PERIODS[1]).name;

    const rows = tally(ctx, since).filter(([id]) => !only || id === only.id);
    let body;
    if (!rows.length) {
      body = only ? `<@${only.id}> has no actions recorded in this period.` : 'No actions recorded in this period.';
    } else if (only) {
      const [, mod] = rows[0];
      const kinds = [...mod.kinds.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `• ${escapeMarkdown(String(k))}: **${n}**`);
      body = `<@${only.id}>: **${mod.total}** action${mod.total === 1 ? '' : 's'}\n\n${kinds.join('\n')}`;
    } else {
      body = rows
        .slice(0, 20)
        .map(([id, mod], i) => `**${i + 1}.** <@${id}> · **${mod.total}** action${mod.total === 1 ? '' : 's'}`)
        .join('\n');
    }

    const result = embed(COLORS.info, `Moderator activity: ${label.toLowerCase()}`, body.slice(0, 4000)).setFooter({
      text: 'Counts Roblox actions, staff notes and Discord warnings done through the bot',
    });
    await interaction.reply({ embeds: [result], allowedMentions: { parse: [] } });
  },
};
