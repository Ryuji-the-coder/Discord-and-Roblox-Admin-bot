'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { loadTarget, record } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { COLORS, embed, robloxName, safeText } = require('../../util');
const { modName, serverName, notifyOption, addNotifyOption } = require('../../notify');

module.exports = {
  access: 'ranking',
  data: addNotifyOption(new SlashCommandBuilder()
    .setName('strike')
    .setDescription('Roblox group: give a member a strike (a saved warning against their Roblox account)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('What the strike is for').setRequired(true).setMaxLength(300))),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason', true);
    const { user, role, bot } = await loadTarget(ctx, interaction.options.getString('user', true));
    if (String(user.id) === String(bot.id)) throw new UserError("That's the bot account itself.");

    const total = ctx.strikes.add(user.id, {
      reason,
      name: user.name,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
    });

    const standing = role ? `**${safeText(role.name)}** (rank ${role.rank})` : 'Not in the group';
    const headshot = await ctx.roblox.getHeadshot(user.id).catch(() => null);
    const result = embed(COLORS.warn, 'Strike given', `${robloxName(user)}\n${standing}\nThis is strike **#${total}** for them.`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag} · see them all with /strikes` });
    if (headshot) result.setThumbnail(headshot);
    const dm = await notifyOption(interaction, {
      title: 'You have been given a strike',
      description: `**${modName(interaction)}** gave your Roblox account **@${safeText(user.name)}** a strike in **${serverName(interaction)}**. This is strike #${total}.`,
      fields: [{ name: 'Reason', value: reason }],
      color: COLORS.warn,
    }, { ctx, robloxUserId: user.id });
    if (dm) result.addFields({ name: 'Direct message', value: dm });
    const step = require('../../staffplus/mod').nextStep(ctx, total); // moderation helpers add-on
    if (step) result.addFields({ name: '👉 Suggested next step', value: safeText(step, 200) });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { action: 'Strike given', details: `Strike #${total}`, reason, color: COLORS.warn });
  },
};
