'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { safety } = require('../../extras');
const { xs } = require('../../extras/store');

module.exports = {
  access: 'groupmod',
  addon: 'raidguard',
  data: new SlashCommandBuilder()
    .setName('raid')
    .setDescription('Lock the server down during a raid, or end a lockdown')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('lock').setDescription('Lock the server down now')
      .addIntegerOption((o) => o.setName('minutes').setDescription('How long (default: the add-on setting)').setMinValue(5).setMaxValue(1440)))
    .addSubcommand((s) => s.setName('unlock').setDescription('End the lockdown now'))
    .addSubcommand((s) => s.setName('status').setDescription('Is the server locked down?')),

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const r = xs(ctx).raid[interaction.guildId];
    if (sub === 'status') return interaction.reply({ embeds: [embed(COLORS.info, 'Raid protection', r && r.lockedUntil > Date.now() ? `🔒 Locked down until <t:${Math.floor(r.lockedUntil / 1000)}:t> (<t:${Math.floor(r.lockedUntil / 1000)}:R>).` : '🔓 Not locked down.')], flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (sub === 'lock') {
      const minutes = interaction.options.getInteger('minutes') || ctx.addons.settings('raidguard').lockMinutes;
      await safety.lockdown(ctx, interaction.client, interaction.guild, { minutes, by: interaction.user.tag, why: `Started by ${interaction.user.tag}.` });
      return interaction.editReply({ embeds: [embed(COLORS.warn, 'Locked down', `Until <t:${Math.floor((Date.now() + minutes * 60_000) / 1000)}:t>.`)] });
    }
    if (!r) throw new UserError("The server isn't locked down.");
    const done = await safety.unlock(ctx, interaction.client, interaction.guild, `ended by ${interaction.user.tag}`);
    if (!done) return interaction.editReply({ embeds: [embed(COLORS.warn, 'Not yet', "Discord isn't answering, so the verification level couldn't be put back. The bot tries again every minute.")] });
    return interaction.editReply({ embeds: [embed(COLORS.ok, 'Lockdown ended', 'The server is back to normal.')] });
  },
};
