'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, assertManageable, record } = require('../../robloxActions');
const { COLORS, NO_REASON, confirm, embed, robloxName, safeText } = require('../../util');
const { modName, notifyOption, addNotifyOption } = require('../../notify');
const banNotice = require('../../features/banNotice');

module.exports = {
  access: 'groupmod',
  data: addNotifyOption(new SlashCommandBuilder()
    .setName('groupban')
    .setDescription('Roblox group: ban a user from the group (removes them and blocks rejoining)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300))),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason') || NO_REASON;
    const target = await loadTarget(ctx, interaction.options.getString('user', true));
    assertManageable(ctx, target);

    const { user, role } = target;
    const temp = ctx.tempBans.get(user.id);
    let standing = role ? `currently **${safeText(role.name)}** (rank ${role.rank})` : 'not in the group right now';
    if (temp) standing = `temporarily banned until <t:${Math.floor(temp.until / 1000)}:f>. This makes the ban permanent`;
    const headshot = await ctx.roblox.getHeadshot(user.id).catch(() => null);
    const prompt = embed(COLORS.danger, 'Ban from the Roblox group?', `${robloxName(user)}\nID ${user.id} · ${standing}`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) });
    if (headshot) prompt.setThumbnail(headshot);

    if (!(await confirm(interaction, { embed: prompt, confirmLabel: 'Ban from group' }))) return;

    let madePermanent = false;
    banNotice.hold(user.id); // Ban sync waits until they've had their message
    try {
      await ctx.roblox.ban(user.id);
    } catch (err) {
      // Already banned by a temporary ban: keep the Roblox ban and just cancel the timer.
      if (!(temp && err.status === 400)) throw err;
      madePermanent = true;
    }
    ctx.tempBans.remove(user.id);

    const result = embed(COLORS.danger, 'Banned from the Roblox group', `${robloxName(user)}\nID ${user.id}${madePermanent ? '\nTheir temporary ban is now permanent.' : ''}`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag} · undo with /groupunban` });
    if (headshot) result.setThumbnail(headshot);
    const dm = await notifyOption(interaction, {
      title: 'You have been banned from the Roblox group',
      description: `**${modName(interaction)}** banned your Roblox account **@${safeText(user.name)}** from the group.`,
      fields: [{ name: 'Reason', value: reason }],
      color: COLORS.danger,
    }, { ctx, robloxUserId: user.id });
    banNotice.release(user.id);
    if (dm) result.addFields({ name: 'Direct message', value: dm });
    await interaction.editReply({ embeds: [result], components: [] });

    await record(ctx, interaction, user, {
      action: 'Banned',
      details: madePermanent ? 'Temporary ban made permanent' : role ? `Was ${safeText(role.name)} (rank ${role.rank})` : 'Was not a member',
      reason,
      color: COLORS.danger,
    });
  },
};
