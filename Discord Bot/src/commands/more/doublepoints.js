'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { UserError } = require('../../errors');
const { COLORS, embed } = require('../../util');
const { reports, guard, ms } = require('../../more');

module.exports = {
  access: 'ranking',
  addon: 'doublepoints',
  data: new SlashCommandBuilder()
    .setName('doublepoints')
    .setDescription('Start or stop a points boost in the game')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('start').setDescription('Start a boost now')
      .addStringOption((o) => o.setName('for').setDescription('How long: 1h, 3h, 1d…').setRequired(true).setMaxLength(12))
      .addNumberOption((o) => o.setName('times').setDescription('How much (default 2 = double)').setMinValue(1.1).setMaxValue(5)))
    .addSubcommand((s) => s.setName('stop').setDescription('Stop the one-off boost'))
    .addSubcommand((s) => s.setName('status').setDescription('Is a boost on?')),

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'status') {
      const b = reports.currentBoost(ctx);
      return interaction.reply({ embeds: [embed(COLORS.info, 'Points boost', b ? `🎉 ${b.label} until <t:${Math.floor(b.until / 1000)}:t>.` : 'No boost right now.')], flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (sub === 'stop') {
      if (!ms(ctx).points.oneOff) throw new UserError('There is no one-off boost running.');
      ms(ctx).points.oneOff = null;
      ms(ctx).save();
      await reports.syncBoost(ctx, interaction.client);
      return interaction.editReply({ embeds: [embed(COLORS.ok, 'Boost stopped', 'Points are back to normal (unless a scheduled boost is on).')] });
    }
    const x = interaction.options.getNumber('times') || 2;
    const until = Date.now() + guard.parseLength(interaction.options.getString('for', true), 7 * 86_400_000);
    ms(ctx).points.oneOff = { x: Math.round(x * 10) / 10, until, label: `${x === 2 ? 'Double' : `x${Math.round(x * 10) / 10}`} points`, by: interaction.user.tag };
    ms(ctx).save();
    await reports.syncBoost(ctx, interaction.client);
    return interaction.editReply({ embeds: [embed(COLORS.ok, '🎉 Boost on', `x${ms(ctx).points.oneOff.x} points until <t:${Math.floor(until / 1000)}:f>. The game picks it up within a minute (needs the latest PointsAndRanks).`)] });
  },
};
