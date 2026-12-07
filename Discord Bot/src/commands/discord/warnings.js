'use strict';

const { SlashCommandBuilder, InteractionContextType, PermissionFlagsBits, escapeMarkdown } = require('discord.js');
const { COLORS, embed, safeText } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription("Discord: show a member's saved warnings")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Whose warnings to show').setRequired(true)),

  async execute(interaction, ctx) {
    const user = interaction.options.getUser('member', true);
    const list = ctx.warnings.list(user.id);
    const lines = list
      .slice(-15)
      .map((w, i) => {
        const number = list.length - Math.min(list.length, 15) + i + 1;
        return `**${number}.** ${safeText(w.reason, 300)}\n<t:${Math.floor(w.at / 1000)}:d> · by ${escapeMarkdown(String(w.moderatorTag || 'unknown'))}`;
      })
      .join('\n\n');

    const result = embed(
      list.length ? COLORS.warn : COLORS.ok,
      `Warnings for ${user.tag}`.slice(0, 250),
      list.length ? lines.slice(0, 4000) : 'No warnings.',
    );
    if (list.length > 15) result.setFooter({ text: `Showing the latest 15 of ${list.length}` });
    await interaction.reply({ embeds: [result] });
  },
};
