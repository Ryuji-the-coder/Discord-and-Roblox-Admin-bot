'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { requireGame } = require('../../robloxActions');
const { COLORS, confirm, embed, safeText, sendLog } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('gameannounce')
    .setDescription('Roblox game: show an announcement to every player in every server')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('message').setDescription('The announcement').setRequired(true).setMaxLength(200)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const message = interaction.options.getString('message', true);

    const prompt = embed(COLORS.info, 'Send this to every player in the game?', safeText(message, 200));
    if (!(await confirm(interaction, { embed: prompt, confirmLabel: 'Send announcement' }))) return;

    await ctx.cloud.publish({ action: 'announce', text: message });

    const result = embed(COLORS.info, 'Announcement sent to the game', safeText(message, 200)).setFooter({
      text: `By ${interaction.user.tag} · needs the GameModeration script in the game`,
    });
    await interaction.editReply({ embeds: [result], components: [] });
    await sendLog(ctx, interaction, { action: 'Roblox game: announcement', target: 'Every server', details: safeText(message, 200) });
  },
};
