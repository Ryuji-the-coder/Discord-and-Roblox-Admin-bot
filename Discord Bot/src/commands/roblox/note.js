'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { findUser, record } = require('../../robloxActions');
const { COLORS, embed, robloxName, safeText } = require('../../util');

module.exports = {
  access: 'ranking',
  data: new SlashCommandBuilder()
    .setName('note')
    .setDescription('Roblox: add a private staff note to a user (shown in /history, never sent to them)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('user').setDescription('Roblox username (or user ID)').setRequired(true).setMaxLength(40))
    .addStringOption((o) => o.setName('note').setDescription('The note').setRequired(true).setMaxLength(500)),

  async execute(interaction, ctx) {
    await interaction.deferReply();
    const note = interaction.options.getString('note', true);
    const user = await findUser(ctx, interaction.options.getString('user', true));

    await record(ctx, interaction, user, { action: 'Staff note', reason: note, color: COLORS.neutral });

    const result = embed(COLORS.neutral, 'Note saved', robloxName(user))
      .addFields({ name: 'Note', value: safeText(note, 500) })
      .setFooter({ text: `By ${interaction.user.tag} · see all notes with /history` });
    await interaction.editReply({ embeds: [result] });
  },
};
