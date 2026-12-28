'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { game } = require('../../plus');

module.exports = {
  access: 'groupmod',
  addon: 'stafflock',
  data: new SlashCommandBuilder()
    .setName('gamelock')
    .setDescription('Let only staff join the game (or open it again)')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('on').setDescription('Only staff can join')
      .addStringOption((o) => o.setName('message').setDescription('What customers see (optional)').setMaxLength(150)))
    .addSubcommand((s) => s.setName('off').setDescription('Everyone can join again')),

  async execute(interaction, ctx) {
    const on = interaction.options.getSubcommand() === 'on';
    await interaction.deferReply();
    const lock = await game.setLock(ctx, interaction.client, { on, by: interaction.user.username, message: on ? interaction.options.getString('message') || '' : '' });
    return interaction.editReply({ embeds: [embed(on ? COLORS.warn : COLORS.ok, on ? '🔒 Staff-only mode is on' : '🔓 The game is open again', `${on ? `Only rank ${lock.minRank} and above can join until someone types \`/gamelock off\`.` : 'Everyone can join the game again.'}${lock.missed.length ? `\n\n⚠️ ${lock.missed.length === 1 ? "One game didn't" : `${lock.missed.length} games didn't`} get it because Roblox isn't answering. Run this again in a minute.` : ''}`)] });
  },
};
