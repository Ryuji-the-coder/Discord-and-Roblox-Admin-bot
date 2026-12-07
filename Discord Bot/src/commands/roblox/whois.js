'use strict';

const { SlashCommandBuilder, InteractionContextType, escapeMarkdown } = require('discord.js');
const { loadTarget } = require('../../robloxActions');
const { COLORS, embed, profileUrl, safeText, unixTime } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('whois')
    .setDescription('Roblox: look up a user, their group rank, group and game ban status, and strikes')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const { user, role } = await loadTarget(ctx, interaction.options.getString('user', true));

    const gameOn = Boolean(ctx.cloud && ctx.cloud.configured);
    const [profile, headshot, ban, gameBan] = await Promise.all([
      ctx.roblox.getUserById(user.id).catch(() => null),
      ctx.roblox.getHeadshot(user.id).catch(() => null),
      ctx.roblox.getBan(user.id).catch(() => undefined), // undefined = couldn't check
      gameOn ? ctx.cloud.getRestriction(user.id).catch(() => undefined) : undefined,
    ]);

    const result = embed(COLORS.info, String(user.displayName || user.name).slice(0, 250))
      .setURL(profileUrl(user.id))
      .addFields(
        { name: 'Username', value: `@${escapeMarkdown(String(user.name))}`, inline: true },
        { name: 'User ID', value: String(user.id), inline: true },
        { name: 'Group rank', value: role ? `${safeText(role.name)} (rank ${role.rank})` : 'Not in the group', inline: true },
      );

    const created = profile && profile.created ? unixTime(profile.created) : null;
    if (created) result.addFields({ name: 'Account created', value: `<t:${created}:D> (<t:${created}:R>)`, inline: true });

    if (ban !== undefined) {
      const temp = ctx.tempBans.get(user.id);
      let status = 'Not banned';
      if (ban) status = temp ? `Banned (temporary, lifts <t:${Math.floor(temp.until / 1000)}:R>)` : 'Banned from the group';
      result.addFields({ name: 'Group ban', value: status, inline: true });
    }

    if (gameBan !== undefined) {
      let status = 'Not banned';
      if (gameBan.banned) status = gameBan.permanent ? 'Banned permanently' : `Banned, lifts <t:${Math.floor(gameBan.expiresAt / 1000)}:R>`;
      result.addFields({ name: 'Game ban', value: status, inline: true });
    }

    const linked = ctx.links ? ctx.links.findByRoblox(user.id) : null;
    if (linked) result.addFields({ name: 'Discord', value: `<@${linked}>`, inline: true });

    const strikes = ctx.strikes.list(user.id).length;
    if (strikes) result.addFields({ name: 'Strikes', value: `${strikes} (see /strikes)`, inline: true });
    if (profile && profile.isBanned) result.addFields({ name: 'Roblox account', value: 'This account is banned on Roblox', inline: true });
    if (headshot) result.setThumbnail(headshot);

    await interaction.editReply({ embeds: [result], allowedMentions: { parse: [] } });
  },
};
