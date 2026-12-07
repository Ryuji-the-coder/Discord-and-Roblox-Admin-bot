'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { requireGame } = require('../../robloxActions');
const { COLORS, embed, safeText } = require('../../util');

const SHOWN = 20;

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('gamebans')
    .setDescription('Roblox game: show who is banned from the game right now')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const { bans, more } = await ctx.cloud.listActiveBans();
    bans.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    const shown = bans.slice(0, SHOWN);
    const names = await ctx.roblox.getUsersByIds(shown.map((b) => b.userId)).catch(() => ({}));

    const lines = shown.map((ban) => {
      const known = names[ban.userId];
      const name = known ? `**${escapeMarkdown(String(known.name))}**` : '**Unknown user**';
      const length = ban.permanent ? 'permanent' : `lifts <t:${Math.floor(ban.expiresAt / 1000)}:R>`;
      const reason = ban.privateReason ? ` · ${safeText(ban.privateReason, 80)}` : '';
      return `• ${name} (ID ${ban.userId}) · ${length}${reason}`;
    });

    const body = lines.length ? lines.join('\n').slice(0, 4000) : 'Nobody is banned from the game right now.';
    const result = embed(COLORS.info, `Game bans: ${bans.length}${more ? '+' : ''}`, body);
    if (bans.length > SHOWN || more) result.setFooter({ text: `Showing the ${shown.length} most recent. Use /whois to check one player.` });
    await interaction.editReply({ embeds: [result] });
  },
};
