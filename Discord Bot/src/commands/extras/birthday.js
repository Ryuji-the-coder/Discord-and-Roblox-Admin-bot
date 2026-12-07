'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const { COLORS, embed } = require('../../util');
const { community } = require('../../extras');
const { xs } = require('../../extras/store');

module.exports = {
  access: 'everyone',
  addon: 'birthdays',
  data: new SlashCommandBuilder()
    .setName('birthday')
    .setDescription('Save your birthday so the server can celebrate it')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('set').setDescription('Save your birthday (day and month only)')
      .addIntegerOption((o) => o.setName('day').setDescription('Day, e.g. 14').setRequired(true).setMinValue(1).setMaxValue(31))
      .addIntegerOption((o) => o.setName('month').setDescription('Month').setRequired(true).addChoices(...community.MONTHS.map((m, i) => ({ name: m, value: i + 1 })))))
    .addSubcommand((s) => s.setName('remove').setDescription('Forget your birthday'))
    .addSubcommand((s) => s.setName('upcoming').setDescription('Birthdays in the next 30 days')),

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'set') {
      const text = community.setBirthday(ctx, interaction.user.id, interaction.options.getInteger('day', true), interaction.options.getInteger('month', true));
      return interaction.reply({ embeds: [embed(COLORS.ok, 'Birthday saved 🎂', `We'll celebrate on **${text}**. Only the day and month are saved.`)], flags: MessageFlags.Ephemeral });
    }
    if (sub === 'remove') {
      delete xs(ctx).birthdays[interaction.user.id];
      xs(ctx).save();
      return interaction.reply({ embeds: [embed(COLORS.ok, 'Birthday removed', 'Your birthday has been forgotten.')], flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const members = await interaction.guild.members.fetch().catch(() => null);
    const ids = members ? new Set(members.keys()) : null;
    const list = community.upcomingBirthdays(ctx, ids).slice(0, 25);
    return interaction.editReply({ embeds: [embed(COLORS.info, '🎂 Coming up', list.length ? list.map((b) => `<@${b.id}>: ${b.d} ${community.MONTHS[b.m - 1]}${b.inDays === 0 ? ' (today!)' : b.inDays === 1 ? ' (tomorrow)' : ''}`).join('\n') : 'No birthdays in the next 30 days.')], allowedMentions: { parse: [] } });
  },
};
