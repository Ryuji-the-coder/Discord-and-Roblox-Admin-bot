'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, assertManageable, record, requireGame } = require('../../robloxActions');
const { COLORS, NO_REASON, confirm, embed, robloxName, safeText } = require('../../util');
const { modName, notifyOption, addNotifyOption } = require('../../notify');

// value = hours (0 = permanent)
const DURATIONS = [
  { name: 'Permanent', value: 0 },
  { name: '1 hour', value: 1 },
  { name: '6 hours', value: 6 },
  { name: '1 day', value: 24 },
  { name: '3 days', value: 72 },
  { name: '1 week', value: 168 },
  { name: '2 weeks', value: 336 },
  { name: '30 days', value: 720 },
  { name: '90 days', value: 2160 },
];
const DEFAULT_MESSAGE = 'You have been banned from this experience by a moderator.';

module.exports = {
  access: 'groupmod',
  data: addNotifyOption(new SlashCommandBuilder()
    .setName('gameban')
    .setDescription('Roblox game: ban a player from the game (kicks them if they are playing)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addIntegerOption((o) => o.setName('duration').setDescription('How long the ban lasts').setRequired(true).addChoices(...DURATIONS))
    .addStringOption((o) => o.setName('reason').setDescription('Why (private: staff only, goes in the log)').setMaxLength(300))
    .addStringOption((o) => o.setName('message').setDescription('What the banned player sees (leave empty for a standard message)').setMaxLength(300))
    .addBooleanOption((o) => o.setName('ban_alts').setDescription("Also block alt accounts Roblox detects (default: yes)"))),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const reason = interaction.options.getString('reason') || NO_REASON;
    const shown = interaction.options.getString('message') || DEFAULT_MESSAGE;
    const hours = interaction.options.getInteger('duration', true);
    const banAlts = interaction.options.getBoolean('ban_alts') !== false;
    const label = (DURATIONS.find((d) => d.value === hours) || { name: `${hours} hours` }).name;

    const target = await loadTarget(ctx, interaction.options.getString('user', true));
    assertManageable(ctx, target);
    const { user, role } = target;

    const [headshot, current] = await Promise.all([
      ctx.roblox.getHeadshot(user.id).catch(() => null),
      ctx.cloud.getRestriction(user.id).catch(() => null),
    ]);

    const lines = [`${robloxName(user)}`, `ID ${user.id} · ${role ? `group rank **${safeText(role.name)}** (${role.rank})` : 'not in the group'}`];
    if (current && current.banned) {
      lines.push(`Already banned ${current.permanent ? 'permanently' : `until <t:${Math.floor(current.expiresAt / 1000)}:f>`}. This replaces that ban.`);
    }
    const title = hours === 0 ? 'Ban from the game permanently?' : `Ban from the game for ${label}?`;
    const prompt = embed(COLORS.danger, title, lines.join('\n')).addFields(
      { name: 'Reason (staff only)', value: safeText(reason, 300) },
      { name: 'What the player sees', value: safeText(shown, 300) },
      { name: 'Alt accounts', value: banAlts ? 'Also blocked' : 'Not blocked', inline: true },
    );
    if (headshot) prompt.setThumbnail(headshot);

    if (!(await confirm(interaction, { embed: prompt, confirmLabel: hours === 0 ? 'Ban permanently' : `Ban for ${label}` }))) return;

    const ban = await ctx.cloud.setRestriction(user.id, {
      active: true,
      durationSeconds: hours === 0 ? null : hours * 3600,
      privateReason: `${reason} (by ${interaction.user.tag} via Discord)`,
      displayReason: shown,
      excludeAltAccounts: !banAlts,
    });

    const until = ban.expiresAt ? `Ban lifts <t:${Math.floor(ban.expiresAt / 1000)}:f> (<t:${Math.floor(ban.expiresAt / 1000)}:R>).` : hours === 0 ? 'Permanent.' : `Lasts ${label}.`;
    const result = embed(COLORS.danger, 'Banned from the game', `${robloxName(user)}\nID ${user.id}\n${until}`)
      .addFields({ name: 'Reason (staff only)', value: safeText(reason, 300) }, { name: 'What the player sees', value: safeText(shown, 300) })
      .setFooter({ text: `By ${interaction.user.tag} · undo with /gameunban` });
    if (headshot) result.setThumbnail(headshot);
    // The DM carries the message the player sees, not the staff-only reason.
    const dm = await notifyOption(interaction, {
      title: 'You have been banned from the game',
      description: `**${modName(interaction)}** banned your Roblox account **@${safeText(user.name)}** from the game. ${until}`,
      fields: [{ name: 'Message', value: shown }],
      color: COLORS.danger,
    }, { ctx, robloxUserId: user.id });
    if (dm) result.addFields({ name: 'Direct message', value: dm });
    await interaction.editReply({ embeds: [result], components: [] });

    await record(ctx, interaction, user, {
      scope: 'Roblox game',
      action: 'Banned from the game',
      details: `${label}${banAlts ? ', alt accounts also blocked' : ''}`,
      reason,
      color: COLORS.danger,
    });
  },
};
