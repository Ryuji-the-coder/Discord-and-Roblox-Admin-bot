'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { ladder } = require('../../ranks');
const { COLORS, embed, safeText } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('ranks')
    .setDescription('Roblox group: list every rank, lowest first')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const [roles, bot] = await Promise.all([ctx.roblox.getRoles({ fresh: true }), ctx.roblox.getBotStanding()]);
    const guarded = ctx.config.protectedRanks;

    const lines = ladder(roles).map((r) => {
      const members = typeof r.memberCount === 'number' ? ` · ${r.memberCount} members` : '';
      const givable = r.rank < bot.rank && !guarded.includes(r.rank);
      return `\`${String(r.rank).padStart(3)}\` **${safeText(r.name)}**${members}${givable ? '' : ' 🔒'}`;
    });

    const body = lines.length ? lines.join('\n').slice(0, 4000) : 'No ranks found.';
    const result = embed(COLORS.info, 'Group ranks', body).setFooter({
      text: `🔒 = the bot can't give or change this rank (bot account is rank ${bot.rank}${guarded.length ? `; protected ranks: ${guarded.join(', ')}` : ''})`,
    });
    await interaction.editReply({ embeds: [result] });
  },
};
