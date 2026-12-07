'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record, requireGame } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { syncModerators, describeSync } = require('../../moderators');
const { COLORS, embed, robloxName } = require('../../util');

module.exports = {
  access: 'admin', // Discord server Administrators only
  data: new SlashCommandBuilder()
    .setName('removemoderator')
    .setDescription('Roblox games: remove a user as moderator from all of your group games')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const user = await findUser(ctx, interaction.options.getString('user', true));
    if (!ctx.moderators.has(user.id)) throw new UserError(`${robloxName(user)} isn't a moderator.`);

    ctx.moderators.remove(user.id);
    const results = await syncModerators(ctx);
    const allOk = results.length > 0 && results.every((r) => r.ok);

    const result = embed(allOk ? COLORS.ok : COLORS.warn, allOk ? 'Moderator removed' : 'Moderator removed, but some games were not updated', `${robloxName(user)}\nID ${user.id}\nTheir admin panel disappears within a few seconds if they are playing.`)
      .addFields({ name: 'Games', value: describeSync(results) })
      .setFooter({ text: `By ${interaction.user.tag}` });
    await interaction.editReply({ embeds: [result] });
    await record(ctx, interaction, user, { scope: 'Roblox game', action: 'Removed as moderator', details: `${results.filter((r) => r.ok).length}/${results.length} games updated`, color: COLORS.warn });
  },
};
