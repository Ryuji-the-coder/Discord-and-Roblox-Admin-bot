'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { COLORS, embed, unixTime } = require('../../util');

function line(ban, tempBans) {
  const user = ban.user || {};
  const name = escapeMarkdown(String(user.username || user.name || 'Unknown'));
  const id = user.userId || user.id || '?';
  const when = ban.created ? unixTime(ban.created) : null;
  const acting = ban.actingUser && ban.actingUser.user ? ban.actingUser.user.username || ban.actingUser.user.name : null;
  const temp = tempBans.get(id);
  let text = `• **${name}** (ID ${id})`;
  if (when) text += ` · <t:${when}:R>`;
  if (acting) text += ` · by ${escapeMarkdown(String(acting))}`;
  if (temp) text += ` · ⏳ lifts <t:${Math.floor(temp.until / 1000)}:R>`;
  return text;
}

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('groupbans')
    .setDescription('Roblox group: show the most recent group bans')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const { bans, more } = await ctx.roblox.listBans(25);
    const body = bans.length ? bans.map((ban) => line(ban, ctx.tempBans)).join('\n').slice(0, 4000) : 'Nobody is banned from the group.';
    const result = embed(COLORS.info, 'Roblox group bans', body);
    if (more) result.setFooter({ text: 'Showing the 25 most recent bans' });
    await interaction.editReply({ embeds: [result] });
  },
};
