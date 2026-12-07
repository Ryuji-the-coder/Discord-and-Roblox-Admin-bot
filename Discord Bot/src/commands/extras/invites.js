'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { community } = require('../../extras');

module.exports = {
  access: 'everyone',
  addon: 'invites',
  data: new SlashCommandBuilder()
    .setName('invites')
    .setDescription('How many people you (or someone) invited, and the top inviters')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('who').setDescription('Someone else (default: you)')),

  async execute(interaction, ctx) {
    const who = interaction.options.getUser('who') || interaction.user;
    const s = community.inviteStats(ctx, interaction.guildId, who.id);
    const board = community.inviteBoard(ctx, interaction.guildId);
    const e = embed(COLORS.info, `Invites: ${who.username}`, `**${s.real}** invite${s.real === 1 ? '' : 's'} (${s.joins} joined, ${s.left} left, ${s.fake} new account${s.fake === 1 ? '' : 's'})`)
      .addFields({ name: '🏆 Top inviters', value: board.length ? board.map((b, i) => `**${i + 1}.** <@${b.id}>: ${b.real}`).join('\n') : 'Nobody yet.' });
    return interaction.reply({ embeds: [e], allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
  },
};
