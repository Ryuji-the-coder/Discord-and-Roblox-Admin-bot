'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { chat, ms } = require('../../more');

module.exports = {
  access: 'everyone',
  addon: 'levels',
  data: new SlashCommandBuilder()
    .setName('level')
    .setDescription('Chat levels')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('me').setDescription('Your level (or someone else\'s)').addUserOption((o) => o.setName('who').setDescription('Someone else')))
    .addSubcommand((s) => s.setName('top').setDescription('The top 10 chatters')),

  async execute(interaction, ctx) {
    if (interaction.options.getSubcommand() === 'top') {
      const board = chat.levelBoard(ctx, interaction.guildId);
      return interaction.reply({ embeds: [embed(COLORS.info, '🏆 Top chatters', board.length ? board.map((u, i) => `**${i + 1}.** <@${u.id}>: level ${u.level} (${u.xp} XP)`).join('\n') : 'Nobody yet!')], allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }
    const who = interaction.options.getUser('who') || interaction.user;
    const u = (ms(ctx).levels[interaction.guildId] || {})[who.id] || { xp: 0, level: 0 };
    const next = chat.xpFor(u.level + 1);
    const prev = chat.xpFor(u.level);
    const pct = Math.max(0, Math.min(100, Math.round(((u.xp - prev) / (next - prev)) * 100)));
    const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
    return interaction.reply({ embeds: [embed(COLORS.info, `${who.username}: level ${u.level}`, `\`${bar}\` ${pct}%\n${u.xp} XP · ${next - u.xp} XP to level ${u.level + 1}`)], flags: MessageFlags.Ephemeral });
  },
};
