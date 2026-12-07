'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { COLORS, embed, profileUrl, safeText } = require('../../util');

module.exports = {
  access: 'discord',
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Discord: a member\'s join date, warnings, timeout and linked Roblox account')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('member').setDescription('Who to look up').setRequired(true)),

  async execute(interaction, ctx) {
    const user = interaction.options.getUser('member', true);
    const member = interaction.options.getMember('member');
    await interaction.deferReply();

    const fields = [{ name: 'Account created', value: `<t:${Math.floor(Number(user.createdTimestamp || 0) / 1000)}:D>`, inline: true }];
    if (member && member.joinedTimestamp) fields.push({ name: 'Joined server', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>`, inline: true });
    if (!member) fields.push({ name: 'In this server', value: 'No', inline: true });
    if (member && member.isCommunicationDisabled && member.isCommunicationDisabled()) {
      fields.push({ name: 'Timed out until', value: `<t:${Math.floor(member.communicationDisabledUntilTimestamp / 1000)}:f>`, inline: true });
    }

    const warnings = ctx.warnings.list(user.id).length;
    fields.push({ name: 'Warnings', value: warnings ? `${warnings} (see /warnings)` : 'None', inline: true });

    const link = ctx.links.get(user.id);
    if (link) {
      const role = await ctx.roblox.getMembership(link.robloxId).catch(() => undefined);
      let rank = '';
      if (role) rank = ` · ${safeText(role.name)} (rank ${role.rank})`;
      else if (role === null) rank = ' · not in the group';
      fields.push({ name: 'Roblox account', value: `[@${safeText(link.name)}](${profileUrl(link.robloxId)})${rank}`, inline: false });
    } else {
      fields.push({ name: 'Roblox account', value: 'Not linked (they can use /verify)', inline: false });
    }

    const result = embed(COLORS.info, String(member ? member.displayName : user.tag).slice(0, 250), `<@${user.id}> · ID ${user.id}`).addFields(fields);
    await interaction.editReply({ embeds: [result], allowedMentions: { parse: [] } });
  },
};
