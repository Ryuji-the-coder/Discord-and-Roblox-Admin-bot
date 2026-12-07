'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { COLORS, embed, unixTime } = require('../../util');

function line(request) {
  const when = request.created ? unixTime(request.created) : null;
  let text = `• **${escapeMarkdown(String(request.name))}** (ID ${request.id ?? '?'})`;
  if (when) text += ` · asked <t:${when}:R>`;
  return text;
}

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('joinrequests')
    .setDescription('Roblox group: show who is waiting to join the group')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const { requests, more } = await ctx.roblox.listJoinRequests(25);
    const body = requests.length
      ? requests.map(line).join('\n').slice(0, 4000)
      : 'Nobody is waiting to join. (If your group lets anyone join without approval, this list is always empty.)';
    const result = embed(COLORS.info, 'Pending join requests', body);
    if (requests.length) result.setFooter({ text: `${more ? 'Showing the 25 newest · ' : ''}Use /acceptjoin or /declinejoin with a username` });
    await interaction.editReply({ embeds: [result] });
  },
};
