'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, assertManageable, requireMember, record } = require('../../robloxActions');
const { COLORS, NO_REASON, confirm, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('groupkick')
    .setDescription('Roblox group: kick a member out of the group (they can rejoin)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason') || NO_REASON;
    const target = await loadTarget(ctx, interaction.options.getString('user', true));
    requireMember(target);
    assertManageable(ctx, target);

    const { user, role } = target;
    const headshot = await ctx.roblox.getHeadshot(user.id).catch(() => null);
    const prompt = embed(COLORS.warn, 'Kick from the Roblox group?', `${robloxName(user)}\nID ${user.id} · currently **${safeText(role.name)}** (rank ${role.rank})`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) });
    if (headshot) prompt.setThumbnail(headshot);

    if (!(await confirm(interaction, { embed: prompt, confirmLabel: 'Kick from group' }))) return;

    await ctx.roblox.exile(user.id);

    const result = embed(COLORS.warn, 'Kicked from the Roblox group', `${robloxName(user)}\nWas **${safeText(role.name)}** (rank ${role.rank})`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag}` });
    if (headshot) result.setThumbnail(headshot);
    await interaction.editReply({ embeds: [result], components: [] });

    await record(ctx, interaction, user, {
      action: 'Kicked',
      details: `Was ${safeText(role.name)} (rank ${role.rank})`,
      reason,
      color: COLORS.warn,
    });
  },
};
