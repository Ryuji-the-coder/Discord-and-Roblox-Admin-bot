'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record } = require('../../robloxActions');
const { UserError } = require('../../errors');
const { COLORS, NO_REASON, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'groupmod',
  data: new SlashCommandBuilder()
    .setName('clearstrikes')
    .setDescription("Roblox group: delete all of a user's saved strikes")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('reason').setDescription('Why (goes in the log)').setMaxLength(300)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const reason = interaction.options.getString('reason') || NO_REASON;
    const user = await findUser(ctx, interaction.options.getString('user', true));

    const removed = ctx.strikes.clear(user.id);
    if (!removed) throw new UserError(`${robloxName(user)} has no strikes to clear.`);

    const plural = removed === 1 ? '' : 's';
    const result = embed(COLORS.ok, 'Strikes cleared', `${robloxName(user)}\n${removed} strike${plural} removed.`)
      .addFields({ name: 'Reason', value: safeText(reason, 300) })
      .setFooter({ text: `By ${interaction.user.tag}` });
    await interaction.editReply({ embeds: [result] });

    await record(ctx, interaction, user, { action: 'Strikes cleared', details: `${removed} strike${plural} removed`, reason, color: COLORS.ok });
  },
};
