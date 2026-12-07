'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record } = require('../../robloxActions');
const { COLORS, NO_REASON, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('groupunban')
    .setDescription('Roblox group: lift a group ban (permanent or temporary) so the user can join again')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason') || NO_REASON;
    const user = await findUser(ctx, interaction.options.getString('user', true));

    await ctx.roblox.unban(user.id);
    const wasTemporary = ctx.tempBans.remove(user.id);

    const result = embed(COLORS.ok, 'Group ban lifted', `${robloxName(user)}\nID ${user.id}\nThey can join the group again.`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag}` });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, {
      action: 'Unbanned',
      details: wasTemporary ? 'Temporary ban lifted early' : undefined,
      reason,
      color: COLORS.ok,
    });
  },
};
