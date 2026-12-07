'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { findUser } = require('../../robloxActions');
const { COLORS, embed, robloxName, safeText, unixTime } = require('../../util');

const SHOWN = 15;

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('strikes')
    .setDescription("Roblox group: show a user's saved strikes")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const user = await findUser(ctx, interaction.options.getString('user', true));
    const list = ctx.strikes.list(user.id);
    const firstShown = Math.max(0, list.length - SHOWN);

    const lines = list
      .slice(firstShown)
      .map((s, i) => `**${firstShown + i + 1}.** ${safeText(s.reason, 300)}\n<t:${unixTime(s.at)}:d> · by ${escapeMarkdown(String(s.moderatorTag || 'unknown'))}`)
      .join('\n\n');

    const body = list.length ? `${robloxName(user)}\n\n${lines}`.slice(0, 4000) : `${robloxName(user)} has no strikes.`;
    const result = embed(list.length ? COLORS.warn : COLORS.ok, `Strikes: ${list.length}`, body);
    if (list.length > SHOWN) result.setFooter({ text: `Showing the latest ${SHOWN} of ${list.length}` });
    await interaction.editReply({ embeds: [result] });
  },
};
