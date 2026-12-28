'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, assertManageable, record } = require('../../robloxActions');
const { COLORS, NO_REASON, confirm, embed, robloxName, safeText } = require('../../util');
const { modName, notifyOption, addNotifyOption } = require('../../notify');
const banNotice = require('../../features/banNotice');

// value = hours
const DURATIONS = [
  { name: '1 hour', value: 1 },
  { name: '6 hours', value: 6 },
  { name: '12 hours', value: 12 },
  { name: '1 day', value: 24 },
  { name: '3 days', value: 72 },
  { name: '1 week', value: 168 },
  { name: '2 weeks', value: 336 },
  { name: '30 days', value: 720 },
];

module.exports = {
  access: 'groupmod',
  data: addNotifyOption(new SlashCommandBuilder()
    .setName('grouptempban')
    .setDescription('Roblox group: ban a user for a set time, then unban them automatically')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addIntegerOption((o) => o.setName('duration').setDescription('How long the ban lasts').setRequired(true).addChoices(...DURATIONS))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300))),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason') || NO_REASON;
    const hours = interaction.options.getInteger('duration', true);
    const label = (DURATIONS.find((d) => d.value === hours) || { name: `${hours} hours` }).name;
    const target = await loadTarget(ctx, interaction.options.getString('user', true));
    assertManageable(ctx, target);

    const { user, role } = target;
    const standing = role ? `currently **${safeText(role.name)}** (rank ${role.rank})` : 'not in the group right now';
    const headshot = await ctx.roblox.getHeadshot(user.id).catch(() => null);
    const prompt = embed(COLORS.danger, `Ban from the Roblox group for ${label}?`, `${robloxName(user)}\nID ${user.id} · ${standing}`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) });
    if (headshot) prompt.setThumbnail(headshot);

    if (!(await confirm(interaction, { embed: prompt, confirmLabel: `Ban for ${label}` }))) return;

    let alreadyBanned = false;
    banNotice.hold(user.id); // Ban sync waits until they've had their message
    try {
      await ctx.roblox.ban(user.id);
    } catch (err) {
      // If they are already banned, keep that ban and put a timer on it.
      const existing = err.status === 400 ? await ctx.roblox.getBan(user.id).catch(() => null) : null;
      if (!existing) throw err;
      alreadyBanned = true;
    }

    const until = Date.now() + hours * 3_600_000;
    ctx.tempBans.set(user.id, {
      until,
      name: user.name,
      displayName: user.displayName,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
    });

    const unix = Math.floor(until / 1000);
    const result = embed(
      COLORS.danger,
      'Temporarily banned from the Roblox group',
      `${robloxName(user)}\nID ${user.id}\nBan lifts <t:${unix}:f> (<t:${unix}:R>).${alreadyBanned ? '\nThey were already banned, so their existing ban now has this end time.' : ''}`,
    )
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag} · end it early with /groupunban` });
    if (headshot) result.setThumbnail(headshot);
    const dm = await notifyOption(interaction, {
      title: 'You have been temporarily banned from the Roblox group',
      description: `**${modName(interaction)}** banned your Roblox account **@${safeText(user.name)}** from the group for ${label}. The ban lifts <t:${unix}:f>.`,
      fields: [{ name: 'Reason', value: reason }],
      color: COLORS.danger,
    }, { ctx, robloxUserId: user.id });
    banNotice.release(user.id);
    if (dm) result.addFields({ name: 'Direct message', value: dm });
    await interaction.editReply({ embeds: [result], components: [] });

    await record(ctx, interaction, user, {
      action: 'Temporarily banned',
      details: `${label}, lifts <t:${unix}:f>${role ? ` · was ${safeText(role.name)} (rank ${role.rank})` : ''}`,
      reason,
      color: COLORS.danger,
    });
  },
};
