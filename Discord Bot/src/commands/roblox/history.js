'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { COLORS, NO_REASON, embed, robloxName, safeText, unixTime } = require('../../util');

const SHOWN = 15;

function line(entry) {
  let text = `<t:${unixTime(entry.at)}:d> **${escapeMarkdown(String(entry.action || 'Action'))}**`;
  if (entry.details) text += ` · ${entry.details}`;
  text += `\nby ${escapeMarkdown(String(entry.moderatorTag || 'unknown'))}`;
  if (entry.reason && entry.reason !== NO_REASON) text += ` · ${safeText(entry.reason, 200)}`;
  return text;
}

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('history')
    .setDescription('Roblox group: everything this bot has done to a user (ranks, kicks, bans, strikes)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const user = await findUser(ctx, interaction.options.getString('user', true));
    const list = ctx.history.list(user.id);

    const lines = list.slice(-SHOWN).reverse().map(line).join('\n\n');
    const body = list.length
      ? `${robloxName(user)}\n\n${lines}`.slice(0, 4000)
      : `${robloxName(user)}\n\nNothing recorded yet. History starts from when this bot was set up, and only covers actions done through the bot.`;
    const result = embed(COLORS.info, 'Moderation history', body);
    if (list.length > SHOWN) result.setFooter({ text: `Showing the latest ${SHOWN} of ${list.length} · newest first` });
    else if (list.length) result.setFooter({ text: 'Newest first' });
    await interaction.editReply({ embeds: [result] });
  },
};
