'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record, requireGame } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { syncModerators, describeSync } = require('../../moderators');
const { COLORS, embed, robloxName } = require('../../util');

module.exports = {
  access: 'admin', // Discord server Administrators only
  data: new SlashCommandBuilder()
    .setName('addmoderator')
    .setDescription('Roblox games: make a user a moderator in all of your group games (in-game admin panel)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    requireGame(ctx);
    const user = await findUser(ctx, interaction.options.getString('user', true));
    if (ctx.moderators.has(user.id)) throw new UserError(`${robloxName(user)} is already a moderator. Use /moderators resync:True if a game is missing them.`);

    ctx.moderators.add(user.id, { name: user.name, addedBy: interaction.user.tag });
    const results = await syncModerators(ctx);
    const allOk = results.length > 0 && results.every((r) => r.ok);

    const result = embed(allOk ? COLORS.ok : COLORS.warn, allOk ? 'Moderator added' : 'Moderator added, but some games were not updated', `${robloxName(user)}\nID ${user.id}\nThey get the admin panel the next time they join, or within a few seconds if they are playing.`)
      .addFields({ name: 'Games', value: describeSync(results) })
      .setFooter({ text: `By ${interaction.user.tag} · remove with /removemoderator` });
    await interaction.editReply({ embeds: [result] });
    await record(ctx, interaction, user, { scope: 'Roblox game', action: 'Made a moderator', details: `${results.filter((r) => r.ok).length}/${results.length} games updated`, color: COLORS.ok });
  },
};
