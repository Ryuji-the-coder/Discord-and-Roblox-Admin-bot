'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { COLORS, embed, safeText, unixTime } = require('../../util');
const { UserError } = require('../../errors');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('groupinfo')
    .setDescription('Roblox group: member count, owner, current shout and the bot\'s rank')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const [info, bot] = await Promise.all([ctx.roblox.getGroupInfo(), ctx.roblox.getBotStanding()]);
    if (!info) throw new UserError("Roblox didn't send the group's details. Try again in a minute.");

    const result = embed(COLORS.info, String(info.name || 'Group').slice(0, 250))
      .setURL(`https://www.roblox.com/communities/${ctx.config.groupId}`)
      .addFields(
        { name: 'Members', value: typeof info.memberCount === 'number' ? info.memberCount.toLocaleString('en-GB') : 'Unknown', inline: true },
        { name: 'Owner', value: info.owner ? `@${escapeMarkdown(String(info.owner.username))}` : 'No owner', inline: true },
        { name: 'Group ID', value: String(ctx.config.groupId), inline: true },
        { name: 'Bot account', value: `@${escapeMarkdown(String(bot.name))} · ${escapeMarkdown(String(bot.roleName))} (rank ${bot.rank})`, inline: false },
      );

    const shout = info.shout;
    if (shout && shout.body) {
      const when = unixTime(shout.updated || shout.created);
      const by = shout.poster ? ` · by @${escapeMarkdown(String(shout.poster.username))}` : '';
      result.addFields({ name: 'Current shout', value: `${safeText(shout.body, 255)}${when ? `\n<t:${when}:R>` : ''}${by}` });
    } else {
      result.addFields({ name: 'Current shout', value: 'None' });
    }
    await interaction.editReply({ embeds: [result] });
  },
};
